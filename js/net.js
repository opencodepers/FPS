// Multiplayer: joins a WebSocket room, shows the other operators as real
// skinned characters cloned from the same GLB the player loads, and relays hits
// between them.
//
// Offline, or over file://, it returns a stub and the game behaves exactly as
// before. Rooms are joined on demand (lobby server list or ?mp=<room>); the
// relay is ~15 Hz snapshots and the avatars are eased toward them.
(() => {
  "use strict";
  const S = window.Shards;
  const TEAM_HEX = ["#4fc3ff", "#ff6a5a"];
  const CHARACTER = "game-ready/character_rifle.glb?v=11";
  const SEND_EVERY = 0.066;    // 15 Hz, matches the server tick
  const SMOOTH = 14;           // easing toward the last snapshot
  const RETRY = 2.5;
  const MOVING = 0.035;        // metres per frame before the run clip is used
  const STUB = {
    update() {},
    remoteOf: () => null,
    sendHit() {},
    join() {},
    leave() {},
    state: () => ({ connected: false, room: null, online: 0 }),
  };

  function param(key) {
    const m = new RegExp("[?&]" + key + "=([^&]*)").exec(location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : null;
  }

  const clean = (room) => String(room || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 12);

  function create(scene, opts) {
    const player = opts.player;
    const battle = opts.battle;
    // file:// has no server to talk to and the game must keep working there.
    if (location.protocol === "file:" || typeof WebSocket === "undefined") return STUB;

    const el = document.getElementById("mp-status");
    const remotes = new Map();
    let sock = null;
    let room = clean(param("mp")) || null;   // ?mp= auto-joins on load
    let myId = null;
    let myTeam = 0;
    let retryIn = 0;
    let sendIn = 0;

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

    // Team ring at the feet: the only coloured marker left, now that the body is
    // a real operator. One unlit disc, no lights involved.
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

    function addAvatar(p) {
      const team = p.team === myTeam ? 0 : 1;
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
        // Exact clip names: the GLB also ships Crouch_Idle_Loop and a T-pose,
        // and a loose /Idle_Loop/ match put every remote on his knees.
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

    function paint() {
      if (!el) return;
      const n = remotes.size + (myId ? 1 : 0);
      const text = myId ? "ROOM " + room.toUpperCase() + " · " + n + " ONLINE" : "CONNECTING · " + (room || "").toUpperCase();
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle("on", true);
    }

    // ---- protocol ----------------------------------------------------------
    function sendState() {
      if (!sock || sock.readyState !== 1 || !room) return;
      const pos = player.state.pos;
      const own = battle.local ? battle.local() : { shield: 0, hp: 0, core: "aegis", down: 0 };
      sock.send(JSON.stringify({
        t: "s",
        p: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)],
        y: +player.state.facing.toFixed(3),
        s: own.shield,
        h: own.hp,
        d: own.down,
        k: own.core,
      }));
    }

    function sendHit(id, dmg, bypass) {
      if (!sock || sock.readyState !== 1) return;
      sock.send(JSON.stringify({ t: "hit", to: id, dmg: Math.round(dmg), by: bypass ? 1 : 0 }));
    }

    function sync(list) {
      const playing = !!window.__spGameStarted;
      const seen = new Set();
      let mates = 0;
      let enemies = 0;
      for (const p of list || []) {
        if (!p || !Array.isArray(p.p)) continue;
        if (p.id === myId) continue;
        seen.add(p.id);
        const remote = remotes.get(p.id) || addAvatar(p);
        const team = p.team === myTeam ? 0 : 1;
        remote.team = team;
        if (team === 0) mates++;
        else enemies++;

        remote.want.set(p.p[0], p.p[1], p.p[2]);
        remote.wantYaw = p.y || 0;
        if (remote.fighter) {
          // The owner is authoritative: adopt its numbers, then the next shot of
          // ours is judged against the real shield.
          remote.fighter.shield = p.s;
          remote.fighter.hp = p.h;
        }
        const show = playing && !p.d;
        if (remote.root.isEnabled() !== show) remote.root.setEnabled(show);
      }
      for (const remote of [...remotes.values()]) if (!seen.has(remote.id)) kill(remote);

      // Bots only fill the seats humans are not using.
      if (battle.setHumans) battle.setHumans(mates, enemies);
      paint();
    }

    function onMessage(ev) {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!m) return;
      if (m.t === "you") {
        myId = m.id;
        myTeam = m.team;
        paint();
      } else if (m.t === "snap") {
        sync(m.p);
      } else if (m.t === "hit" && battle.hurtFromNet) {
        if (window.__spGameStarted) battle.hurtFromNet(m.dmg, !!m.by);
      }
    }

    function connect() {
      if (!room || (sock && sock.readyState <= 1)) return;
      try {
        sock = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host +
          "/ws?room=" + encodeURIComponent(room) + "&name=" + encodeURIComponent((param("name") || "OPERATOR").slice(0, 14)));
      } catch {
        sock = null;
        return;
      }
      sock.onmessage = onMessage;
      sock.onerror = () => {};
      sock.onclose = () => {
        sock = null;
        myId = null;
        for (const remote of [...remotes.values()]) kill(remote);
        if (battle.setHumans) battle.setHumans(0, 0);
        paint();
      };
    }

    function join(next) {
      const code = clean(next);
      if (!code) return;
      if (code === room && sock) return;
      room = code;
      if (sock) {
        const old = sock;
        sock = null;
        old.onclose = null;
        old.close();
      }
      myId = null;
      retryIn = 0;
      connect();
    }

    function leave() {
      room = null;
      if (sock) {
        const old = sock;
        sock = null;
        old.onclose = null;
        old.close();
      }
      myId = null;
      for (const remote of [...remotes.values()]) kill(remote);
      if (battle.setHumans) battle.setHumans(0, 0);
      if (el) el.classList.remove("on");
    }

    function remoteOf(mesh) {
      for (let n = mesh; n; n = n.parent) if (n.metadata && n.metadata.net) return n.metadata.net;
      return null;
    }

    function update(dt) {
      if (!sock && room) {
        retryIn -= dt;
        if (retryIn <= 0) {
          retryIn = RETRY;
          connect();
        }
      }
      if (sock && sock.readyState === 1 && window.__spGameStarted) {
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

    return {
      update,
      join,
      leave,
      remoteOf,
      sendHit,
      state: () => ({ connected: !!myId, room, online: remotes.size + (myId ? 1 : 0), team: myTeam }),
    };
  }

  window.createNet = create;
})();
