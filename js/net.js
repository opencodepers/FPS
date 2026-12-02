// Multiplayer over Supabase Realtime: no game server, no tables.
//
// Each room is a Realtime channel. Presence carries who is in which room (that is
// the lobby's server list), broadcast carries positions at ~15 Hz and the hits
// between players. Avatars are real operators cloned from the same GLB the player
// loads, and stay exactly as they were when this ran on a WebSocket relay.
//
// Offline, over file://, or without js/config.js it returns a stub and the game
// behaves as a single-player range.
(() => {
  "use strict";
  const S = window.Shards;
  const TEAM_HEX = ["#4fc3ff", "#ff6a5a"];
  const CHARACTER = "game-ready/character_rifle.glb?v=11";
  const SEND_EVERY = 0.066;    // 15 Hz
  const SMOOTH = 14;           // easing toward the last broadcast
  const MOVING = 0.035;        // metres per frame before the run clip is used
  const MAX_PLAYERS = 8;
  const LOBBY = "shatter-lobby";
  const STUB = {
    update() {},
    remoteOf: () => null,
    sendHit() {},
    join() {},
    leave() {},
    list: () => [],
    state: () => ({ connected: false, room: null, online: 0, transport: null }),
  };

  function param(key) {
    const m = new RegExp("[?&]" + key + "=([^&]*)").exec(location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : null;
  }

  const clean = (room) => String(room || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 12);

  // Stable per session: teams must not flip when somebody else joins.
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    return (Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 16);
  }

  function teamOf(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
    return h % 2;
  }

  function create(scene, opts) {
    const player = opts.player;
    const battle = opts.battle;
    const cfg = window.SHATTER_NET;
    const lib = window.supabase;
    if (!cfg || !cfg.url || !cfg.anonKey || !lib || !lib.createClient || location.protocol === "file:") {
      return STUB;
    }

    const client = lib.createClient(cfg.url, cfg.anonKey, { realtime: { params: { eventsPerSecond: 30 } } });
    const myId = newId();
    const myName = (param("name") || "OPERATOR").slice(0, 14);
    let myTeam = teamOf(myId);
    const el = document.getElementById("mp-status");
    const remotes = new Map();
    let room = clean(param("mp")) || null;
    let mode = "arena";          // "duel": no bots, one opponent, 3-2-1 start
    let lobby = null;
    let channel = null;
    let online = 0;
    let sendIn = 0;
    let duelStart = 0;           // epoch ms both clients derive from presence
    let rounds = 0;              // room's target score; 0 = default 15
    const duelEl = document.getElementById("duel-status");

    // ---- shared character asset -------------------------------------------
    // One container, cloned per operator: materials and textures stay shared, so
    // five remotes cost geometry and bones, not five copies of the 4.7 MB asset.
    let container = null;
    let loading = null;
    const pending = [];

    function ensureContainer(cb) {
      if (container) {
        cb(container);
        return;
      }
      pending.push(cb);
      if (loading) return;
      loading = (BABYLON.SceneLoader.LoadAssetContainerAsync
        ? BABYLON.SceneLoader.LoadAssetContainerAsync("", CHARACTER, scene)
        : new Promise((res, rej) => BABYLON.SceneLoader.LoadAssetContainer("", CHARACTER, scene, res, null, rej)))
        .then((loaded) => {
          container = loaded;
          loading = null;
          for (const fn of pending.splice(0)) fn(loaded);
        })
        .catch((err) => {
          loading = null;
          pending.length = 0;
          console.warn("remote operator could not load:", err && err.message);
        });
    }

    // ---- nameplate ---------------------------------------------------------
    function nameplate(p, team) {
      const tex = new BABYLON.DynamicTexture("mpName" + p.id, { width: 256, height: 64 }, scene, false);
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, 256, 64);
      ctx.textAlign = "center";
      ctx.font = "bold 27px Barlow Condensed, Arial, sans-serif";
      ctx.fillStyle = TEAM_HEX[team] || TEAM_HEX[0];
      ctx.fillText(String(p.n || "OPERATOR").toUpperCase(), 128, 32);
      ctx.font = "bold 16px Arial, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.fillText(String(p.k || "").toUpperCase(), 128, 54);
      tex.update();
      tex.hasAlpha = true;
      const mat = new BABYLON.StandardMaterial("mpNameMat" + p.id, scene);
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.diffuseColor = BABYLON.Color3.Black();
      mat.specularColor = BABYLON.Color3.Black();
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.freeze();
      const plane = BABYLON.MeshBuilder.CreatePlane("mpName" + p.id, { width: 1.15, height: 0.29 }, scene);
      plane.material = mat;
      plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      plane.isPickable = false;
      return plane;
    }

    // Team ring at the feet: one unlit disc, no lights involved.
    function teamRing(p, team) {
      const mat = new BABYLON.StandardMaterial("mpRing" + p.id, scene);
      mat.emissiveColor = BABYLON.Color3.FromHexString(TEAM_HEX[team] || TEAM_HEX[0]);
      mat.diffuseColor = BABYLON.Color3.Black();
      mat.specularColor = BABYLON.Color3.Black();
      mat.disableLighting = true;
      mat.alpha = 0.42;
      mat.freeze();
      const disc = BABYLON.MeshBuilder.CreateDisc("mp" + p.id + "ring", { radius: 0.6, tessellation: 24 }, scene);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 0.02;
      disc.material = mat;
      disc.isPickable = false;
      return disc;
    }

    function playMode(remote, moving) {
      const mode = moving ? "run" : "idle";
      if (remote.mode === mode) return;
      const want = moving ? remote.run : remote.idle;
      if (!want) return;
      remote.mode = mode;
      for (const g of remote.groups) if (g !== want && g.isPlaying) g.stop();
      if (!want.isPlaying) want.start(true);
    }

    function addAvatar(p, team) {
      const root = new BABYLON.TransformNode("mp" + p.id, scene);
      root.rotationQuaternion = BABYLON.Quaternion.Identity();
      root.position.set(p.p[0], p.p[1], p.p[2]);

      const ring = teamRing(p, team);
      ring.parent = root;

      const plate = nameplate(p, team);
      plate.parent = root;
      plate.position.y = 2.06;

      const coreKey = S && S.CORES && S.CORES[p.k] ? p.k : "aegis";
      const remote = {
        id: p.id,
        name: p.n,
        team,
        root,
        ring,
        plate,
        fighter: S ? S.fighter(coreKey) : null,
        want: new BABYLON.Vector3(p.p[0], p.p[1], p.p[2]),
        wantYaw: p.y || 0,
        yaw: p.y || 0,
        q: BABYLON.Quaternion.Identity(),
        groups: [],
        idle: null,
        run: null,
        mode: "",
      };
      root.rotationQuaternion = remote.q;
      root.metadata = { net: remote };
      ring.metadata = { net: remote };
      plate.metadata = { net: remote };
      root.setEnabled(!!window.__spGameStarted);
      remotes.set(p.id, remote);
      buildModel(remote);
      paint();
      return remote;
    }

    function buildModel(remote) {
      ensureContainer((asset) => {
        if (remotes.get(remote.id) !== remote) return;   // left while loading
        const inst = asset.instantiateModelsToScene((n) => "mp" + remote.id + "_" + n, false, { doNotInstantiate: true });
        for (const node of inst.rootNodes) node.parent = remote.root;
        for (const mesh of remote.root.getChildMeshes()) {
          if (mesh === remote.ring || mesh === remote.plate) continue;
          mesh.isPickable = true;
          mesh.receiveShadows = false;
          mesh.metadata = { net: remote };
        }
        remote.groups = inst.animationGroups || [];
        for (const g of remote.groups) g.stop();
        // Exact clip names: the GLB also ships Crouch_Idle_Loop and a T-pose, and
        // a loose /Idle_Loop/ match put every remote on his knees.
        const prefix = "mp" + remote.id + "_";
        const clip = (name) => remote.groups.find((g) => g.name === prefix + name) || null;
        remote.idle = clip("Idle_Loop") || remote.groups.find((g) => /_Idle_Loop$/i.test(g.name) && !/Crouch/i.test(g.name)) || null;
        remote.run = clip("Aim_Run_Loop") || remote.groups.find((g) => /_Aim_Run_Loop$/i.test(g.name)) || null;
        remote.mode = "";
        playMode(remote, false);
      });
    }

    function kill(remote) {
      for (const g of remote.groups) g.dispose();
      if (remote.plate && remote.plate.material) {
        const tex = remote.plate.material.emissiveTexture;
        remote.plate.material.dispose(true, false);
        if (tex) tex.dispose();
      }
      remote.root.dispose(false, false);
      remotes.delete(remote.id);
    }

    function refreshSeats() {
      if (!battle.setHumans) return;
      // Duel has no bots at all: the seats are for humans only.
      if (mode === "duel") {
        battle.setHumans(99, 99);
        return;
      }
      let mates = 0;
      let enemies = 0;
      for (const remote of remotes.values()) {
        if (remote.team === 0) mates++;
        else enemies++;
      }
      battle.setHumans(mates, enemies);
    }

    // Duel start: every client derives the same deadline from the presence
    // entries, so nobody sees a different countdown.
    function updateDuel() {
      if (!duelEl) return;
      if (mode !== "duel" || !channel) {
        duelEl.classList.remove("on");
        return;
      }
      duelEl.classList.add("on");
      const now = Date.now();
      if (online < 2) {
        duelStart = 0;
        duelEl.textContent = "WAITING FOR OPPONENT…";
        duelEl.classList.remove("go");
        return;
      }
      if (!duelStart) {
        // Count from the LATEST arrival: that is when the room became a duel, and
        // both clients read the same presence entries, so both see 3-2-1.
        const state = channel.presenceState() || {};
        let latest = 0;
        for (const key of Object.keys(state)) {
          for (const meta of state[key] || []) {
            const at = Number(meta && meta.joinedAt);
            if (Number.isFinite(at)) latest = Math.max(latest, at);
          }
        }
        duelStart = (latest || now) + 3000;
      }
      const left = duelStart - now;
      if (left <= 0) {
        duelEl.textContent = "FIGHT";
        duelEl.classList.add("go");
        return;
      }
      duelEl.textContent = String(Math.ceil(left / 1000));
      duelEl.classList.remove("go");
    }

    function paint() {
      if (!el) return;
      const text = channel
        ? "ROOM " + room.toUpperCase() + " · " + Math.max(online, remotes.size + 1) + " ONLINE"
        : room
          ? "CONNECTING · " + room.toUpperCase()
          : "ONLINE · LOOKING FOR A ROOM";
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle("on", true);
    }

    // ---- presence: who is where (this is the room list) --------------------
    function connectLobby() {
      if (lobby) return;
      lobby = client.channel(LOBBY, { config: { presence: { key: myId } } });
      lobby.subscribe((status) => {
        if (status === "SUBSCRIBED") lobby.track({ room: room || "", name: myName });
      });
    }

    function list() {
      if (!lobby) return [];
      const state = lobby.presenceState() || {};
      const counts = new Map();
      for (const key of Object.keys(state)) {
        for (const meta of state[key] || []) {
          const code = clean(meta && meta.room);
          if (!code) continue;
          counts.set(code, (counts.get(code) || 0) + 1);
        }
      }
      // Rounds per room come from the same presence entries, so the list can say
      // how long a match runs before anyone joins it.
      const target = new Map();
      for (const key of Object.keys(state)) {
        for (const meta of state[key] || []) {
          const code = clean(meta && meta.room);
          if (!code) continue;
          const n = Math.round(Number(meta && meta.rounds)) || 0;
          if (n > 0) target.set(code, n);
        }
      }
      const rooms = [];
      for (const [code, players] of counts) {
        if (players >= MAX_PLAYERS) continue;   // full rooms are not offered
        rooms.push({ code, players, max: MAX_PLAYERS, rounds: target.get(code) || 0 });
      }
      rooms.sort((a, b) => b.players - a.players || a.code.localeCompare(b.code));
      return rooms;
    }

    // ---- room channel ------------------------------------------------------
    function leaveRoom() {
      if (channel) {
        const old = channel;
        channel = null;
        old.unsubscribe();
      }
      for (const remote of [...remotes.values()]) kill(remote);
      online = 0;
      duelStart = 0;
      refreshSeats();
      if (duelEl) duelEl.classList.remove("on", "go");
      paint();
    }

    function onState(p) {
      if (!p || p.id === myId || !Array.isArray(p.p)) return;
      // 0 = my side (friendly), 1 = opponent. Battle treats the local player as
      // side A. In a duel everyone else is an opponent: any scheme that split
      // sides by join order put the two players on the same team and blocked
      // every hit as friendly fire.
      const team = mode === "duel" ? 1 : (p.team === myTeam ? 0 : 1);
      const remote = remotes.get(p.id) || addAvatar(p, team);
      remote.team = team;
      remote.want.set(p.p[0], p.p[1], p.p[2]);
      remote.wantYaw = p.y || 0;
      if (remote.fighter) {
        // The owner is authoritative: adopt its numbers, then our next shot is
        // judged against the real shield.
        remote.fighter.shield = p.s;
        remote.fighter.hp = p.h;
      }
      const show = !!window.__spGameStarted && !p.d;
      if (remote.root.isEnabled() !== show) remote.root.setEnabled(show);
    }

    function join(next, nextMode, opts) {
      const code = clean(next);
      if (!code) return;
      connectLobby();
      mode = nextMode === "duel" ? "duel" : "arena";
      const wantRounds = Math.round(Number((opts && opts.rounds) || 0));
      if (wantRounds > 0) rounds = Math.max(1, Math.min(99, wantRounds));
      if (code === room && channel) {
        refreshSeats();
        return;
      }
      leaveRoom();
      room = code;
      duelStart = 0;
      channel = client.channel("sh-" + room, {
        config: { broadcast: { self: false }, presence: { key: myId } },
      });
      channel.on("broadcast", { event: "state" }, ({ payload }) => onState(payload));
      channel.on("broadcast", { event: "hit" }, ({ payload }) => {
        if (!payload || payload.to !== myId || !battle.hurtFromNet) return;
        if (window.__spGameStarted) battle.hurtFromNet(payload.dmg, !!payload.by);
      });
      channel.on("presence", { event: "sync" }, () => {
        const state = channel ? channel.presenceState() || {} : {};
        const keys = Object.keys(state);
        online = keys.length;
        if (online > MAX_PLAYERS) {
          leave();
          return;
        }
        for (const remote of [...remotes.values()]) {
          if (!keys.includes(String(remote.id))) kill(remote);
        }
        // Whoever set rounds owns them: every client adopts the same target.
        let roomRounds = 0;
        for (const key of keys) {
          for (const meta of state[key] || []) roomRounds = Math.max(roomRounds, Math.round(Number(meta && meta.rounds)) || 0);
        }
        if (roomRounds > 0 && roomRounds !== rounds) {
          rounds = roomRounds;
          channel.track({ name: myName, joinedAt: Date.now(), rounds });
        }
        if (battle.setTargetScore) battle.setTargetScore(rounds || 15);
        if (mode === "duel") {
          myTeam = 0;
          for (const remote of remotes.values()) remote.team = 1;
        }
        refreshSeats();
        updateDuel();
        paint();
      });
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          channel.track({ name: myName, joinedAt: Date.now(), rounds });
          refreshSeats();
          paint();
        }
      });
      if (lobby) lobby.track({ room, rounds, name: myName });
      if (battle.setTargetScore) battle.setTargetScore(rounds || 15);
      paint();
    }

    function leave() {
      leaveRoom();
      room = null;
      if (lobby) lobby.track({ room: "", name: myName });
      if (el) el.classList.remove("on");
    }

    function sendState() {
      if (!channel) return;
      const pos = player.state.pos;
      const own = battle.local ? battle.local() : { shield: 0, hp: 0, core: "aegis", down: 0 };
      channel.send({
        type: "broadcast",
        event: "state",
        payload: {
          id: myId,
          team: myTeam,
          n: myName,
          k: own.core,
          p: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)],
          y: +player.state.facing.toFixed(3),
          s: own.shield,
          h: own.hp,
          d: own.down,
        },
      });
    }

    function sendHit(id, dmg, bypass) {
      if (!channel) return;
      channel.send({
        type: "broadcast",
        event: "hit",
        payload: { to: id, dmg: Math.round(dmg), by: bypass ? 1 : 0 },
      });
    }

    function remoteOf(mesh) {
      for (let n = mesh; n; n = n.parent) if (n.metadata && n.metadata.net) return n.metadata.net;
      return null;
    }

    function update(dt) {
      updateDuel();
      if (channel && window.__spGameStarted) {
        sendIn -= dt;
        if (sendIn <= 0) {
          sendIn = SEND_EVERY;
          sendState();
        }
      }
      if (!remotes.size) return;
      const k = 1 - Math.exp(-SMOOTH * dt);
      for (const remote of remotes.values()) {
        if (!remote.root.isEnabled()) continue;
        const pos = remote.root.position;
        const dx = (remote.want.x - pos.x) * k;
        const dy = (remote.want.y - pos.y) * k;
        const dz = (remote.want.z - pos.z) * k;
        pos.set(pos.x + dx, pos.y + dy, pos.z + dz);
        let diff = remote.wantYaw - remote.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        remote.yaw += diff * k;
        BABYLON.Quaternion.RotationYawPitchRollToRef(remote.yaw, 0, 0, remote.q);
        playMode(remote, Math.abs(dx) + Math.abs(dz) > MOVING);
      }
    }

    connectLobby();
    if (room) join(room);

    return {
      update,
      join,
      leave,
      list,
      remoteOf,
      sendHit,
      state: () => ({
        id: myId,
        connected: !!channel,
        room: room || null,
        mode,
        rounds,
        online,
        team: myTeam,
        transport: "supabase",
        players: remotes.size,
        teams: [...remotes.values()].map((r) => ({ id: r.id, team: r.team })),
        duel: {
          waiting: mode === "duel" && online < 2,
          fighting: mode === "duel" && duelStart > 0 && Date.now() >= duelStart,
          count: duelStart ? Math.max(0, Math.ceil((duelStart - Date.now()) / 1000)) : 0,
        },
      }),
    };
  }

  window.createNet = create;
})();
