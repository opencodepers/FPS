// 3v3 skirmish over the blockout arena: bots with real shield cores, the Shard
// economy running on both sides, and the HUD.
//
// There is no netcode here and there cannot be one in a static file:// build,
// so "team based" means two squads of bots plus the player, all on one machine.
// Bots are simple silhouettes rather than skinned characters: the point of this
// pass is whether the shield/Shard loop is readable and fun, not the art.
(() => {
  "use strict";

  const S = window.Shards;
  const TEAM_A = 0;
  const TEAM_B = 1;
  const TEAM_SIZE = 3;          // including the player on team A
  const BOT_RANGE = 26;
  const BOT_DAMAGE = 9;
  const BOT_SPEED = 3.4;
  const RESPAWN = 4;
  const ROUND_POINTS = 10;      // shatters that take a single round
  // The selected mode overrides respawn and score target. Unknown ids fall back
  // to team deathmatch, so a stale save can never lock the match up.
  const MODE = window.createModeSession ? window.createModeSession(window.__spModeId || "tdm") : null;
  window.__spModeSession = MODE;
  const modeRespawn = () => {
    const r = MODE && MODE.rules.respawn;
    return r === Infinity ? 1e9 : (r || RESPAWN);
  };
  const modeTarget = () => {
    if (!MODE) return ROUND_POINTS;
    const t = MODE.rules.target;
    return t == null ? ROUND_POINTS : t;
  };
  const DEATH_TIME = 0.8;       // fall-over before the body lies still
  const LIE_TIME = 1.6;         // time on the floor before the pixel burst
  const KNOCK_TIME = 1.35;      // blast knockdown: off the feet, then back up
  const SPEED_FLOOR = 0.84;     // keeps the Bastion penalty from feeling broken

  const TEAM_HEX = window.TEAM_HEX || ["#4fc3ff", "#ff6a5a"];

  function material(scene, name, hex, emissiveHex, alpha) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(hex);
    m.specularColor = new BABYLON.Color3(0.12, 0.12, 0.14);
    if (emissiveHex) {
      m.emissiveColor = BABYLON.Color3.FromHexString(emissiveHex);
      m.disableLighting = true;
      m.diffuseColor = BABYLON.Color3.Black();
    }
    if (alpha != null) {
      m.alpha = alpha;
      m.backFaceCulling = false;
    }
    m.freeze();
    return m;
  }

  function create(scene, camera, opts) {
    const player = opts.player;
    const arena = opts.arena;
    const pickups = opts.pickups || null;
    // Match flow (warmup, countdown, series presentation). Optional, so the
    // headless controller tests can build a battle without one.
    const flow = opts.flow || null;
    const colliders = arena.colliders;
    const el = {
      core: document.getElementById("bh-core-name"),
      tier: document.getElementById("bh-core-tier"),
      hp: document.getElementById("bh-hp-fill"),
      shield: document.getElementById("bh-shield-fill"),
      shards: document.getElementById("bh-shard-count"),
      scoreA: document.getElementById("bh-team-a"),
      scoreB: document.getElementById("bh-team-b"),
      round: document.getElementById("bh-round"),
      scoreBox: document.querySelector("#battle-hud .bh-score"),
      toast: document.getElementById("toast"),
      state: document.getElementById("bh-state"),
      chain: document.getElementById("bh-chain"),
      root: document.getElementById("battle-hud"),
      drag: document.getElementById("draghint"),
    };

    const bodyMat = [material(scene, "bhBodyA", TEAM_HEX[0], null), material(scene, "bhBodyB", TEAM_HEX[1], null)];
    const limbMat = material(scene, "bhLimb", "#2b2f3a", null);
    const headMat = material(scene, "bhHead", "#d9dde6", null);

    const bots = [];
    // A map can hand in its own spawn pairs; the blockout arena falls back to
    // the layout it was balanced around. Keeping it in the map contract means
    // the island's team B can start inside the building without battle.js
    // knowing anything about buildings.
    const spawns = arena.spawns || {
      [TEAM_A]: [[-4, 0, 17], [4, 0, 17]],
      [TEAM_B]: [[-4, 0, -17], [0, 0, -19], [4, 0, -17]],
    };
    // Bots have no path finding and no gravity: they walk a flat plane, so the
    // map tells them how far that plane reaches. The island is 80 m wide, the
    // arena and the office 46.
    const PLAY_LIMIT = Math.max(10, ((arena.bounds && arena.bounds.size) || 46) / 2 - 1.5);

    // ---- player side ------------------------------------------------------
    let playerFighter = S.fighter("aegis");
    let playerCoreKey = "aegis";
    let downTimer = 0;
    let shatterChain = 0;
    let shatterChainT = 0;
    let hudExpose = -1;
    const CHAIN_WINDOW = S.CHAIN_WINDOW || 5;

    // ---- bot avatars: the player/remote operator character ----------------
    // Same GLB as the player and the remote operators: one container, cloned
    // per bot so each gets its own skeleton and animation groups while the
    // materials and textures stay shared.
    const BOT_CHARACTER = "game-ready/character_rifle.glb?v=14";
    let botContainer = null;
    let botLoading = null;
    const botWaiters = [];
    function ensureBotCharacter(cb) {
      if (botContainer) { cb(botContainer); return; }
      botWaiters.push(cb);
      if (botLoading) return;
      botLoading = (BABYLON.SceneLoader.LoadAssetContainerAsync
        ? BABYLON.SceneLoader.LoadAssetContainerAsync("", BOT_CHARACTER, scene)
        : new Promise((res, rej) => BABYLON.SceneLoader.LoadAssetContainer("", BOT_CHARACTER, scene, res, null, rej)))
        .then((loaded) => {
          botContainer = loaded;
          botLoading = null;
          for (const fn of botWaiters.splice(0)) fn(loaded);
        })
        .catch((err) => {
          botLoading = null;
          botWaiters.length = 0;
          console.warn("bot character could not load:", err && err.message);
        });
    }

    // One clip at a time, exactly like the remote operators: idle standing,
    // aim-run while moving. Both are rifle clips, so the bot never drops its gun.
    function playBotMode(bot, moving) {
      const mode = moving ? "run" : "idle";
      if (bot.mode === mode) return;
      const want = moving ? bot.run : bot.idle;
      if (!want) return;
      bot.mode = mode;
      for (const g of bot.groups) if (g !== want && g.isPlaying) g.stop();
      if (!want.isPlaying) want.start(true);
    }

    const setBotActive = (bot, on) => {
      bot.root.setEnabled(on);
      if (on) return;
      for (const g of bot.groups) if (g.isPlaying) g.stop();
      bot.mode = "";
    };

    // ---- build bots -------------------------------------------------------
    function buildBot(id, team, coreKey) {
      const core = S.coreOf(coreKey);
      const root = new BABYLON.TransformNode("bot" + id, scene);
      const shieldMat = material(scene, "bhShield" + id, "#000000", core.color, 0.1);
      const crystalMat = material(scene, "bhCrystal" + id, "#000000", core.color, null);

      // Team colour has to survive on a shared character texture, so it rides a
      // thin ring on the floor, the same read as the remote operators' rings.
      const ring = BABYLON.MeshBuilder.CreateTorus("bot" + id + "_ring", { diameter: 1.3, thickness: 0.07, tessellation: 28 }, scene);
      ring.parent = root;
      ring.position.y = 0.03;
      ring.material = bodyMat[team];
      ring.isPickable = false;

      // Placeholder body: only ever seen if the character asset fails to load.
      const stub = new BABYLON.TransformNode("bot" + id + "_stub", scene);
      stub.parent = root;

      const torso = BABYLON.MeshBuilder.CreateCylinder("bot" + id + "_torso", { diameter: 0.62, height: 1.05, tessellation: 10 }, scene);
      torso.parent = stub;
      torso.position.y = 1.12;
      torso.material = bodyMat[team];

      const head = BABYLON.MeshBuilder.CreateSphere("bot" + id + "_head", { diameter: 0.36, segments: 8 }, scene);
      head.parent = stub;
      head.position.y = 1.82;
      head.material = headMat;

      const gun = BABYLON.MeshBuilder.CreateBox("bot" + id + "_rifle", { width: 0.12, height: 0.12, depth: 0.9 }, scene);
      gun.parent = stub;
      gun.position.set(0.3, 1.4, 0.42);
      gun.material = limbMat;

      for (let i = 0; i < 2; i++) {
        const leg = BABYLON.MeshBuilder.CreateCylinder("bot" + id + "_leg" + i, { diameter: 0.22, height: 0.9, tessellation: 8 }, scene);
        leg.parent = stub;
        leg.position.set(i === 0 ? -0.16 : 0.16, 0.45, 0);
        leg.material = limbMat;
      }

      // A low-segment ellipsoid hugs the silhouette instead of reading as a
      // beach ball: narrower than the shoulders, taller than the hips.
      const shield = BABYLON.MeshBuilder.CreateSphere("bot" + id + "_shield", { diameter: 1.08, segments: 7 }, scene);
      shield.parent = root;
      shield.position.y = 1.0;
      shield.scaling.set(0.78, 1.32, 0.78);
      shield.material = shieldMat;
      shield.isPickable = false;

      // Same nameplate the remote operators wear: squad label on top, core
      // underneath, both readable at range because the plate billboards.
      const label = (team === TEAM_A ? "A" : "B") + (id >= 10 ? id - 9 : id + 1);
      const plate = window.makeNameplate
        ? window.makeNameplate(scene, { id: "bot" + id, name: "BOT " + label, sub: core.name, team })
        : null;
      if (plate) {
        plate.parent = root;
        plate.position.y = 2.3;
      }

      const crystal = BABYLON.MeshBuilder.CreatePolyhedron("bot" + id + "_crystal", { type: 1, size: 0.15 }, scene);
      crystal.parent = root;
      crystal.position.y = 2.16;
      crystal.material = crystalMat;
      crystal.isPickable = false;
      crystal.setEnabled(false);

      const bot = {
        id,
        label,
        team,
        fighter: S.fighter(coreKey),
        root,
        stub,
        shieldMesh: shield,
        crystal,
        groups: [],
        idle: null,
        run: null,
        mode: "",
        pos: root.position,
        alive: true,
        respawn: 0,
        fireTimer: 0.6 + Math.random(),
        strafe: id % 2 === 0 ? 1 : -1,
        strafeTimer: 1 + Math.random(),
        yaw: 0,
        shove: new BABYLON.Vector3(),
        fall: null,
        poof: 0,
        stumble: 0,
        kneel: 0,
        kneelAmt: 0,
        knock: 0,
        vy: 0,
        dragged: false,
        // Personality: shapes cadence, accuracy and how often it repositions.
        role: ["rusher", "flanker", "anchor", "support"][id % 4],
      };
      for (const mesh of stub.getChildMeshes()) mesh.metadata = { bot };
      bots.push(bot);

      ensureBotCharacter((asset) => {
        if (!bots.includes(bot)) return;
        const prefix = "bot" + id + "_";
        const inst = asset.instantiateModelsToScene((n) => prefix + n, false, { doNotInstantiate: true });
        for (const node of inst.rootNodes) node.parent = root;
        if (window.paintMannequinTeam) window.paintMannequinTeam(root.getChildMeshes(), team);
        bot.groups = inst.animationGroups || [];
        for (const g of bot.groups) g.stop();
        const clip = (name) => bot.groups.find((g) => g.name === prefix + name)
          || bot.groups.find((g) => new RegExp("_" + name + "$", "i").test(g.name) && !/Crouch/i.test(g.name)) || null;
        bot.idle = clip("Idle_Loop");
        bot.run = clip("Aim_Run_Loop");
        bot.mode = "";
        for (const mesh of root.getChildMeshes()) {
          if (mesh === ring || mesh === shield || mesh === crystal || mesh === plate) continue;
          mesh.metadata = { bot };
          mesh.isPickable = true;
          mesh.receiveShadows = false;
        }
        if (bot.stub) { bot.stub.dispose(false, false); bot.stub = null; }
        playBotMode(bot, false);
      });
      return bot;
    }

    // Solo test range: no AI squadmates and no AI opponents. The bot machinery
    // stays in place (every loop over an empty list is inert), so flipping BOTS
    // back to true restores the 3v3 skirmish.
    const BOTS = false;
    const coreKeys = ["fracture", "aegis", "bastion", "siphon"];
    for (let i = 0; BOTS && i < TEAM_SIZE - 1; i++) buildBot(i, TEAM_A, coreKeys[(i + 1) % coreKeys.length]);
    for (let i = 0; BOTS && i < TEAM_SIZE; i++) buildBot(10 + i, TEAM_B, coreKeys[(i + 2) % coreKeys.length]);

    // Fillers: in a networked room the bots step aside for real operators, so
    // each team keeps TEAM_SIZE seats whether they are human or not. The local
    // player always occupies one on team A, hence the +1 there.
    const humanFill = [0, 0];
    function setHumans(mates, enemies) {
      humanFill[TEAM_A] = Math.max(0, mates | 0);
      humanFill[TEAM_B] = Math.max(0, enemies | 0);
      const squad = [[], []];
      for (const bot of bots) squad[bot.team].push(bot);
      for (const bot of bots) {
        const slot = squad[bot.team].indexOf(bot);
        const seats = TEAM_SIZE - humanFill[bot.team] - (bot.team === TEAM_A ? 1 : 0);
        const keep = slot < Math.max(0, seats);
        if (keep === !bot.benched) continue;
        bot.benched = !keep;
        bot.alive = keep;
        bot.respawn = 0;
        setBotActive(bot, keep);
        if (keep) bot.pos.copyFrom(spawnPoint(bot.team, slot));
      }
    }

    // ---- shard halo on the player ----------------------------------------
    const haloMat = material(scene, "bhHaloMat", "#000000", "#b58aff", null);
    const halo = BABYLON.MeshBuilder.CreatePolyhedron("bhHalo", { type: 1, size: 0.18 }, scene);
    halo.material = haloMat;
    halo.isPickable = false;
    halo.setEnabled(false);

    // ---- match state ------------------------------------------------------
    let started = false;
    // Rooms pick a best-of series length (lobby: CREATE ROOM + rounds).
    let bestOf = 1;
    let round = 1;
    let roundsWon = [0, 0];
    let pending = 1;              // seconds until the first round / the next one
    let seriesOver = false;
    let score = [0, 0];
    let clock = 0;
    let toastTimer = 0;
    let playerDown = 0;
    // Body dragging: hold E near a downed body and it follows the player.
    let dragHeld = false;
    let dragBot = null;

    // Kill feed: last four eliminations, newest at the top, gone after 3.6 s.
    const feedEl = document.getElementById("killfeed");
    function feed(killer, victim, team, opts) {
      if (!feedEl) return;
      const s = window.__settings && window.__settings.get ? window.__settings.get() : null;
      if (s && s.killfeed === false) return;
      const o = opts || {};
      const row = document.createElement("div");
      row.className = "kf" + (team === TEAM_A ? " a" : " b");
      // Weapon tag and headshot marker, so a row says how the kill happened.
      if (o.weapon) {
        const w = document.createElement("em");
        w.className = "kf-w";
        w.textContent = String(o.weapon).toUpperCase();
        row.appendChild(w);
      }
      const a = document.createElement("b");
      a.textContent = killer;
      const sep = document.createElement("i");
      sep.textContent = "▸";
      const b = document.createElement("b");
      b.textContent = victim;
      row.appendChild(a);
      row.appendChild(sep);
      row.appendChild(b);
      if (o.head) {
        const h = document.createElement("em");
        h.className = "kf-head";
        h.textContent = "HEAD";
        row.appendChild(h);
      }
      feedEl.appendChild(row);
      while (feedEl.children.length > 4) feedEl.removeChild(feedEl.firstChild);
      setTimeout(() => {
        row.classList.add("out");
        setTimeout(() => row.remove(), 320);
      }, 3600);
    }

    function showToast(text) {
      if (!el.toast) return;
      el.toast.textContent = text;
      // Big beats (a shatter, a round, a series) pop; the small ones just fade in.
      el.toast.classList.toggle("big", /SHATTER|SERIES|ROUND|SHIELD|ONLINE/.test(text));
      el.toast.classList.remove("on");
      void el.toast.offsetWidth;
      el.toast.classList.add("on");
      toastTimer = 1.5;
    }

    function setDrag(on) {
      dragHeld = !!on;
      if (!dragHeld && dragBot) {
        dragBot.dragged = false;
        // Letting go finishes the burst quickly instead of restarting the wait.
        if (dragBot.poof > 0.26) dragBot.poof = 0.26;
        dragBot = null;
      }
    }

    function spawnPoint(team, index) {
      const list = spawns[team];
      // The spawn zone picked before deployment rotates the pair you start on,
      // so FORWARD / CENTER / REAR are a real choice rather than a label.
      const offset = flow ? flow.spawn() : 0;
      const p = list[(index + offset) % list.length];
      return new BABYLON.Vector3(p[0], p[1], p[2]);
    }

    function resetBot(bot, index) {
      bot.fighter = S.fighter(bot.fighter.core.key);
      // A benched bot stays benched: startMatch resets every bot, and without
      // this the duel brought all five of them back on the first round.
      bot.alive = !bot.benched;
      bot.respawn = 0;
      bot.dying = 0;
      bot.flinch = 0;
      bot.hitGlow = 0;
      bot.fall = null;
      bot.poof = 0;
      bot.stumble = 0;
      bot.kneel = 0;
      bot.kneelAmt = 0;
      bot.knock = 0;
      bot.vy = 0;
      bot.dragged = false;
      if (bot.shove) bot.shove.setAll(0);
      bot.pos.copyFrom(spawnPoint(bot.team, index));
      setBotActive(bot, !bot.benched);
    }

    function startMatch() {
      seriesOver = false;
      pending = 0;
      round = 1;
      roundsWon = [0, 0];
      playerKills = 0;
      deaths = 0;
      killStreak = 0;
      bestStreak = 0;
      carrying = false;
      if (fxUi.end) fxUi.end.hidden = true;
      beginRound();
    }

    // One round: score and every fighter's shield go back to full, so a series
    // is decided by separate fights instead of one long scoreboard.
    function beginRound() {
      started = true;
      pending = 0;
      clock = 0;
      score = [0, 0];
      playerCoreKey = (window.__spCore && S.CORES[window.__spCore]) ? window.__spCore : "aegis";
      playerFighter = S.fighter(playerCoreKey);
      downTimer = 0;
      playerDown = 0;
      shatterChain = 0;
      shatterChainT = 0;
      hudExpose = -1;
      if (dragBot) dragBot.dragged = false;
      dragBot = null;
      dragHeld = false;
      const lm = window.__loadout ? window.__loadout.mods() : null;
      const modeSpeed = MODE && MODE.rules.speed ? MODE.rules.speed : 1;
      if (player.setSpeedScale) player.setSpeedScale(Math.max(SPEED_FLOOR, playerFighter.core.speed * (lm ? lm.speed : 1) * modeSpeed));
      if (player.reset) player.reset();
      if (pickups) pickups.reset();
      bots.forEach((bot, i) => resetBot(bot, i));
      buildObjectives();
      introCard();
      showToast(round > 1 ? "ROUND " + round + " — FIGHT" : playerFighter.core.name + " CORE ONLINE");
      paintHud();
    }

    // A round is won at ROUND_POINTS; the series at a majority of rounds.
    function roundOver(team) {
      if (!started) return;
      started = false;
      roundsWon[team] += 1;
      const needed = Math.ceil(bestOf / 2);
      const name = team === TEAM_A ? "A" : "B";
      if (bestOf <= 1 || roundsWon[team] >= needed) {
        seriesOver = true;
        pending = 0;
        started = false;
        // The player's career records the finished series, win or loss.
        if (window.__progress) window.__progress.match(team === TEAM_A);
        let rankNote = "";
        if (MODE && MODE.rules.rated) {
          const comp = window.__competitive;
          if (comp) {
            // One ladder, with placement, divisions, streaks and history.
            const result = comp.record({
              win: team === TEAM_A,
              kills: playerKills,
              deaths,
              mode: MODE.id,
            });
            rankNote = " \u00b7 " + (result.delta >= 0 ? "+" : "") + result.delta + " " + result.rank.label;
          } else if (window.rankedDelta) {
            try {
              const key = window.SPProfile ? window.SPProfile.key("shatter.rank.v1") : "shatter.rank.v1";
              const before = Number(localStorage.getItem(key) || 0) || 0;
              const delta = window.rankedDelta(team === TEAM_A, roundsWon[TEAM_A], roundsWon[TEAM_B]);
              const after = Math.max(0, before + delta);
              localStorage.setItem(key, String(after));
              rankNote = " \u00b7 " + (delta >= 0 ? "+" : "") + delta + " " + (window.rankFor ? window.rankFor(after) : "RATING");
            } catch (e) { /* storage off */ }
          }
        }
        if (flow) flow.endSeries(team === TEAM_A, {
          mode: MODE ? MODE.rules.name : "SERIES",
          note: roundsWon[TEAM_A] + " \u2014 " + roundsWon[TEAM_B] + rankNote,
        });
        showToast("TEAM " + name + " TAKES THE SERIES " + roundsWon[TEAM_A] + "–" + roundsWon[TEAM_B] + rankNote);
        showMatchEnd(team === TEAM_A);
      } else {
        if (flow) flow.endRound(team);
        pending = 4;
        showToast("ROUND " + round + " TO TEAM " + name + " — " + roundsWon[TEAM_A] + "–" + roundsWon[TEAM_B]);
        round += 1;
      }
      paintHud();
    }

    // ---- damage routing ---------------------------------------------------
    function creditKill(bot, killerTeam, killer, impulse, opts) {
      score[killerTeam] += 1;
      feed(killer || "TEAM " + (killerTeam === TEAM_A ? "A" : "B"), "BOT " + bot.label, killerTeam, opts);
      // A player elimination gets a beat of slow motion under it.
      if (killer === "YOU") {
        if (window.__combat) window.__combat.elimination("BOT " + bot.label);
        playerKills += 1;
        killStreak += 1;
        bestStreak = Math.max(bestStreak, killStreak);
      }
      if (killer === "YOU" && window.__spSlowmo) window.__spSlowmo(0.34, 0.32);
      if (killer === "YOU" && navigator.vibrate) { try { navigator.vibrate(18); } catch (e) { /* no haptics */ } }
      bot.alive = false;
      bot.respawn = modeRespawn();
      // The body falls first and is hidden a beat later, so an elimination
      // reads as a hit that landed rather than a model that vanished.
      bot.dying = DEATH_TIME;
      // Death momentum: the body keeps travelling in the shot direction, pops
      // up slightly, then tumbles back down instead of sliding into the floor.
      const len = impulse ? Math.hypot(impulse.x, impulse.z) : 0;
      // Which way the body turns depends on whether the shot came from the
      // front, the back or the side, so kills do not all fold the same way.
      let pose = "side";
      if (len > 1e-4) {
        const fx = Math.sin(bot.yaw), fz = Math.cos(bot.yaw);
        const dot = (impulse.x * fx + impulse.z * fz) / len;
        pose = dot < -0.35 ? "back" : dot > 0.35 ? "front" : "side";
      }
      bot.fall = {
        vx: len > 1e-4 ? (impulse.x / len) * 3.4 : 0,
        vz: len > 1e-4 ? (impulse.z / len) * 3.4 : 0,
        vy: 1.5,
        spin: 1.3 + Math.random(),
        pose,
      };
      if (window.__audio) window.__audio.shatter(new BABYLON.Vector3(bot.pos.x, bot.pos.y + 1, bot.pos.z));
      // Dead fighters drop the rifle as a pickup you can take off the floor.
      if (pickups) {
        pickups.spawnGun(
          new BABYLON.Vector3(bot.pos.x, bot.pos.y + 1, bot.pos.z),
          TEAM_HEX[bot.team],
          6 + Math.round(Math.random() * 10)
        );
      }
      if (window.__fx && bot.pos) {
        window.__fx.shardBurst(
          new BABYLON.Vector3(bot.pos.x, bot.pos.y + 1.1, bot.pos.z),
          window.TEAM_HEX ? window.TEAM_HEX[bot.team] : null,
          30
        );
      }
      const target = modeTarget();
      if (target > 0 && score[killerTeam] >= target) roundOver(killerTeam);
    }

    function hurtPlayer(amount, shooterFighter, fromPos) {
      if (playerDown > 0) return null;
      if (window.__audio && amount > 0) window.__audio.hurt();
      // A deployed barrier soaks a little over half of incoming damage.
      const barrier = window.__gadgets && window.__gadgets.state().barrier > 0;
      // A carried prop is portable cover: it eats part of the hit and takes the
      // damage itself, so holding one has a cost.
      const carried = window.__grab && window.__grab.absorb ? window.__grab.absorb(barrier ? amount * 0.45 : amount, fromPos) : 0;
      const dealt = Math.max(0, (barrier ? amount * 0.45 : amount) - carried);
      const out = S.damage(playerFighter, dealt, { direct: true });
      if (shooterFighter && out.absorbed > 0) S.leech(shooterFighter, out.absorbed);
      // Directional tell: which way the damage came from, in screen space.
      if (fromPos && window.__juice && player.camYaw !== undefined) {
        const dx = fromPos.x - player.state.pos.x;
        const dz = fromPos.z - player.state.pos.z;
        const y = player.camYaw;
        const fwd = -dx * Math.sin(y) - dz * Math.cos(y);
        const right = -dx * Math.cos(y) + dz * Math.sin(y);
        window.__juice.hurt(Math.atan2(right, fwd), amount);
      }
      // Balance loss: the direction of the hit decides which way the body rolls.
      if (fromPos && amount > 0 && player.stagger) {
        const dx = fromPos.x - player.state.pos.x;
        const dz = fromPos.z - player.state.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        player.stagger(dx / len, dz / len, Math.min(1, amount / 45));
      }
      if (out.broke) {
        showToast("SHIELD SHATTERED — YOU ARE LEAKING SHARDS");
        if (window.__combat) window.__combat.shieldBreak();
      }
      if (out.killed) {
        // Downed, not gone: ten seconds to be revived, then redeploy.
        playerDown = 10;
        deaths += 1;
        // A carried flag drops where you fell instead of vanishing.
        if (carrying && flags) {
          carrying = false;
          flags.b.root.position.copyFrom(flags.baseB);
          flags.b.root.setEnabled(true);
        }
        killStreak = 0;
        shatterChain = 0;
        shatterChainT = 0;
        reviveAcc = 0;
        deathFrom = fromPos ? { x: fromPos.x, y: fromPos.y, z: fromPos.z } : null;
        deathCam = 1.8;
        if (navigator.vibrate) { try { navigator.vibrate([40, 60, 40]); } catch (e) { /* no haptics */ } }
        // The body collapses first; the redeploy happens when the timer ends.
        if (player.collapse) player.collapse();
        if (pickups) {
          const w = window.__weapon && window.__weapon.state ? window.__weapon.state() : null;
          pickups.spawnGun(
            new BABYLON.Vector3(player.state.pos.x, player.state.pos.y + 1, player.state.pos.z),
            TEAM_HEX[TEAM_A],
            w && w.ammo > 0 ? w.ammo : 8
          );
        }
        playerFighter = S.fighter(playerCoreKey);
        playerFighter.shield = 0;
        playerFighter.hp = 1;
        playerFighter.broken = true;
        showToast("YOU ARE DOWN — HOLD FOR REVIVE");
      }
      paintHud();
      return out;
    }

    // A break inside the window chains: the second break pays one bonus Shard,
    // the third and beyond pay two. The timer is the tempo, not the score.
    function creditShards(earned, broke) {
      if (!earned) return 0;
      if (!broke) {
        // Siphon's half-shield payment is not a break and does not chain.
        playerFighter.shards += earned;
        showToast("SHARD +" + earned + " — Q TO SPEND");
        return 0;
      }
      shatterChain = shatterChainT > 0 ? Math.min(4, shatterChain + 1) : 1;
      shatterChainT = CHAIN_WINDOW;
      const bonus = S.chainBonus(shatterChain);
      playerFighter.shards += earned + bonus;
      if (bonus) {
        showToast("SHATTER CHAIN X" + shatterChain + " · +" + (earned + bonus) + " SHARDS");
        if (window.__audio && window.__audio.chainClack) window.__audio.chainClack(3 + shatterChain, null);
      } else {
        showToast("SHARD +" + earned + " — Q TO SPEND");
      }
      return bonus;
    }

    /** Rifle hit from the player. Returns the shield result for the weapon. */
    function playerHit(bot, amount, opts) {
      if (!started || !bot || !bot.alive) return { miss: true };
      if (bot.team === TEAM_A) return { friendly: true };
      const out = S.damage(bot.fighter, amount, { direct: true });
      if (out.absorbed > 0) S.leech(playerFighter, out.absorbed);
      if (out.earned > 0) creditShards(out.earned, out.broke);
      if (out.killed) creditKill(bot, TEAM_A, "YOU", null, opts);
      // Hit reaction: the body rocks back and the shield bubble flares, and the
      // bot loses a beat of return fire, so shots landing is legible.
      bot.flinch = out.leaked > 0 ? 0.3 : 0.22;
      bot.hitGlow = out.leaked > 0 ? 0.2 : 0.16;
      bot.fireTimer = Math.max(bot.fireTimer, 0.12);
      // Stumble on every hit, knee collapse on the heavy ones.
      bot.stumble = Math.min(1.2, (bot.stumble || 0) + 0.4 + (out.leaked > 0 ? 0.35 : 0.15));
      if (!out.killed && (out.leaked >= 18 || out.broke)) bot.kneel = Math.max(bot.kneel || 0, 0.9);
      if (out.broke) {
        if (window.__fx) window.__fx.shardBurst(new BABYLON.Vector3(bot.pos.x, bot.pos.y + 1, bot.pos.z), "#c9a2ff", 18);
        if (window.__audio && window.__audio.shieldBreak) window.__audio.shieldBreak();
      }
      paintHud();
      return out;
    }

    function playerShardReady() {
      return playerFighter.shards;
    }

    /** Shard shot from the player: bypasses the target's shield entirely. */
    function playerShardHit(bot) {
      if (!bot || !bot.alive) {
        S.spendShard(playerFighter);
        paintHud();
        return { miss: true };
      }
      if (bot.team === TEAM_A) return { friendly: true };
      const dmg = S.spendShard(playerFighter, bot.fighter.exposed > 0);
      if (!dmg) return { noShards: true };
      const out = S.damage(bot.fighter, dmg, { bypass: true });
      if (out.killed) creditKill(bot, TEAM_A, "YOU", null, { weapon: "shard" });
      // A shard hit staggers harder than a rifle round.
      bot.flinch = 0.42;
      bot.hitGlow = 0.24;
      bot.fireTimer = Math.max(bot.fireTimer, 0.22);
      bot.stumble = 1.2;
      bot.kneel = Math.max(bot.kneel || 0, 1.1);
      showToast("SHARD " + dmg + (out.exposed ? " — EXPOSED" : " — SHIELD IGNORED"));
      paintHud();
      return out;
    }

    function playerShardMiss() {
      S.spendShard(playerFighter);
      paintHud();
    }

    // ---- other humans -----------------------------------------------------
    // A remote operator is a mirror of its owner's fighter: the snapshot keeps
    // the shield/hp current, and the same rules (js/shields.js) score our hit
    // locally. The victim applies the relayed damage to its own fighter.
    function playerHitRemote(remote, amount, opts) {
      if (!started || !remote || !remote.fighter) return { miss: true };
      if (remote.team === TEAM_A) return { friendly: true };
      const out = S.damage(remote.fighter, amount, { direct: true });
      if (out.absorbed > 0) S.leech(playerFighter, out.absorbed);
      if (out.earned > 0) creditShards(out.earned, out.broke);
      if (out.killed) {
        score[TEAM_A] += 1;
        feed("YOU", "OPERATOR", TEAM_A, opts);
        if (window.__combat) window.__combat.elimination("OPERATOR");
        if (window.__spSlowmo) window.__spSlowmo(0.34, 0.32);
        if (score[TEAM_A] >= ROUND_POINTS) roundOver(TEAM_A);
        showToast("ENEMY OPERATOR SHATTERED");
      }
      if (window.__net) window.__net.sendHit(remote.id, amount, false);
      paintHud();
      return out;
    }

    function playerShardHitRemote(remote) {
      if (!remote || !remote.fighter) {
        S.spendShard(playerFighter);
        paintHud();
        return { miss: true };
      }
      if (remote.team === TEAM_A) return { friendly: true };
      const dmg = S.spendShard(playerFighter, remote.fighter.exposed > 0);
      if (!dmg) return { noShards: true };
      const out = S.damage(remote.fighter, dmg, { bypass: true });
      if (out.killed) {
        score[TEAM_A] += 1;
        feed("YOU", "OPERATOR", TEAM_A, { weapon: "shard" });
        if (window.__combat) window.__combat.elimination("OPERATOR");
        if (window.__spSlowmo) window.__spSlowmo(0.34, 0.32);
        if (score[TEAM_A] >= ROUND_POINTS) roundOver(TEAM_A);
      }
      if (window.__net) window.__net.sendHit(remote.id, dmg, true);
      showToast("SHARD " + dmg + (out.exposed ? " — EXPOSED" : " — SHIELD IGNORED"));
      paintHud();
      return out;
    }

    /** Damage relayed from another client, applied to the local fighter. */
    function hurtFromNet(amount, bypass) {
      if (playerDown > 0) return null;
      const out = S.damage(playerFighter, amount, bypass ? { bypass: true } : { direct: true });
      if (out.broke) {
        showToast("SHIELD SHATTERED — YOU ARE LEAKING SHARDS");
        if (window.__combat) window.__combat.shieldBreak();
      }
      if (out.killed) {
        playerDown = 1.6;
        if (player.collapse) player.collapse();
        if (pickups) {
          const w = window.__weapon && window.__weapon.state ? window.__weapon.state() : null;
          pickups.spawnGun(
            new BABYLON.Vector3(player.state.pos.x, player.state.pos.y + 1, player.state.pos.z),
            TEAM_HEX[TEAM_A],
            w && w.ammo > 0 ? w.ammo : 8
          );
        }
        playerFighter = S.fighter(playerCoreKey);
        playerFighter.shield = 0;
        playerFighter.hp = 1;
        playerFighter.broken = true;
        showToast("YOU ARE DOWN — HOLD FOR REVIVE");
      }
      paintHud();
      return out;
    }

    // ---- bot AI -----------------------------------------------------------
    function resolveCollision(p) {
      const r = 0.36;
      for (const c of colliders) {
        if (c.max.y <= p.y + 0.3) continue; // a box we are standing on top of
        if (c.min.y >= p.y + 1.7) continue;
        if (p.x < c.min.x - r || p.x > c.max.x + r || p.z < c.min.z - r || p.z > c.max.z + r) continue;
        const dxMin = p.x - (c.min.x - r);
        const dxMax = (c.max.x + r) - p.x;
        const dzMin = p.z - (c.min.z - r);
        const dzMax = (c.max.z + r) - p.z;
        const m = Math.min(dxMin, dxMax, dzMin, dzMax);
        if (m === dxMin) p.x -= m;
        else if (m === dxMax) p.x += m;
        else if (m === dzMin) p.z -= m;
        else p.z += m;
      }
      p.x = Math.max(-PLAY_LIMIT, Math.min(PLAY_LIMIT, p.x));
      p.z = Math.max(-PLAY_LIMIT, Math.min(PLAY_LIMIT, p.z));
      p.y = 0;
    }

    const BLOCKER = /^(wall|tower|step|stairLanding|catwalk|crate|cover|ledge|pillar|ramp|rock|tunnel)/;
    const losRay = new BABYLON.Ray(new BABYLON.Vector3(), new BABYLON.Vector3(0, 0, 1), BOT_RANGE);
    function clearLine(from, to, distance) {
      const dir = to.subtract(from);
      const len = dir.length();
      if (len < 0.01) return true;
      losRay.origin.copyFrom(from);
      losRay.direction.copyFrom(dir.scale(1 / len));
      losRay.length = distance;
      const hit = scene.pickWithRay(losRay, (m) => !!m.isPickable && BLOCKER.test(m.name || ""));
      return !hit || !hit.hit;
    }

    const tmp = new BABYLON.Vector3();

    function botThink(bot, dt) {
      if (bot.benched) return;
      if (!bot.alive) {
        // Fall over, then disappear: the root is the bot's position vector, so
        // the spawn point resets it and nothing else has to be undone.
        if (bot.dying > 0) {
          bot.dying = Math.max(0, bot.dying - dt);
          const k = 1 - bot.dying / DEATH_TIME;
          const ease = 1 - (1 - k) * (1 - k);
          const f = bot.fall || (bot.fall = { vx: 0, vz: 0, vy: 1.4, spin: 1.4 });
          if (!bot.dragged) {
            // Momentum carries the body, gravity drops it, one bounce, then it
            // settles: cheap physics, no engine, reads as a body not an animation.
            bot.pos.x += f.vx * dt;
            bot.pos.z += f.vz * dt;
            f.vy -= 16 * dt;
            bot.pos.y += f.vy * dt;
            if (bot.pos.y <= 0) {
              bot.pos.y = 0;
              if (f.vy < -1.4) {
                f.vy = -f.vy * 0.34;
                f.vx *= 0.6;
                f.vz *= 0.6;
                f.spin *= 0.7;
              } else f.vy = 0;
            }
            // Walls and crates stop the slide and kick the body back: the
            // reaction is the bounce, not a clamp against a box.
            const keepY = bot.pos.y;
            const bx = bot.pos.x, bz = bot.pos.z;
            resolveCollision(bot.pos);
            if (Math.abs(bot.pos.x - bx) > 1e-3) { f.vx = -f.vx * 0.45; f.spin += 0.9; }
            if (Math.abs(bot.pos.z - bz) > 1e-3) { f.vz = -f.vz * 0.45; f.spin += 0.9; }
            bot.pos.y = keepY;
            bot.pos.x = Math.max(-PLAY_LIMIT + 0.1, Math.min(PLAY_LIMIT - 0.1, bot.pos.x));
            bot.pos.z = Math.max(-PLAY_LIMIT + 0.1, Math.min(PLAY_LIMIT - 0.1, bot.pos.z));
          }
          const spin = f.spin * ease;
          const pitch = f.pose === "front" ? 1.22 : -1.35;
          const roll = f.pose === "side" ? 1.05 : 0.22;
          bot.root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(
            bot.yaw + spin * 0.35, pitch * ease, roll * ease + spin * 0.25
          );
          // The body lies on the floor, then bursts into pixels unless it is
          // being dragged (dragging holds the poof at the last moment).
          if (bot.dying <= 0 && !bot.poof) bot.poof = LIE_TIME;
        }
        if (bot.poof > 0) {
          if (bot.dragged) {
            bot.poof = Math.max(bot.poof, 0.26);
          } else {
            bot.poof -= dt;
            if (bot.poof <= 0) {
              const at = new BABYLON.Vector3(bot.pos.x, bot.pos.y + 0.05, bot.pos.z);
              if (window.__fx && window.__fx.dissolve) window.__fx.dissolve(at, TEAM_HEX[bot.team]);
              if (window.__audio && window.__audio.dissolve) window.__audio.dissolve(at);
              setBotActive(bot, false);
            }
          }
        }
        bot.respawn -= dt;
        if (bot.respawn <= 0) {
          const index = bots.indexOf(bot);
          resetBot(bot, index);
        }
        return;
      }

      // Decay the hit reaction before the pose is written below.
      bot.flinch = Math.max(0, (bot.flinch || 0) - dt);
      bot.hitGlow = Math.max(0, (bot.hitGlow || 0) - dt);
      bot.stumble = Math.max(0, (bot.stumble || 0) - dt * 1.4);
      bot.kneel = Math.max(0, (bot.kneel || 0) - dt);

      // Knockdown: a blast throws the body off its feet. It keeps its momentum
      // in the air, lands, then gets back up on its own.
      if (bot.knock > 0) {
        bot.knock -= dt;
        bot.vy -= 18 * dt;
        bot.pos.y = Math.max(0, bot.pos.y + bot.vy * dt);
        if (bot.pos.y <= 0.001) { bot.pos.y = 0; bot.vy = 0; }
        bot.pos.addInPlace(bot.shove.scale(dt));
        bot.shove.scaleInPlace(Math.exp(-4 * dt));
        const keepY = bot.pos.y;
        if (keepY <= 0.001) resolveCollision(bot.pos);
        bot.pos.y = keepY;
        const k = Math.min(1, (1 - Math.max(bot.knock, 0) / KNOCK_TIME) * 1.6);
        bot.root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(
          bot.yaw, -1.3 * k, 0.35 * k
        );
        return;
      }

      S.tick(bot.fighter, dt);

      // Nearest living enemy: the player for team B, a bot for team A.
      let best = null;
      let bestDist = Infinity;
      const candidates = [];
      if (bot.team === TEAM_B) candidates.push({ pos: player.state.pos, player: true });
      for (const other of bots) if (other.alive && other.team !== bot.team) candidates.push({ pos: other.pos, bot: other });
      for (const c of candidates) {
        const d = tmp.copyFrom(c.pos).subtract(bot.pos).length();
        if (d < bestDist) { bestDist = d; best = c; }
      }
      if (!best) return;

      const toward = new BABYLON.Vector3(best.pos.x - bot.pos.x, 0, best.pos.z - bot.pos.z);
      const dist = toward.length() || 1e-3;
      toward.scaleInPlace(1 / dist);

      // Hold a mid-range band: close the gap, back off when crowded, strafe.
      const speed = BOT_SPEED * bot.fighter.core.speed
        * (1 - 0.6 * Math.min(1, bot.stumble))
        * (bot.kneel > 0 ? 0.2 : 1);
      const move = new BABYLON.Vector3();
      // A hurt bot breaks contact unless it is a committed rusher.
      const retreat = window.aiShouldRetreat
        ? window.aiShouldRetreat(bot.role, bot.fighter.hp / bot.fighter.maxHp, dist)
        : false;
      if (retreat) move.copyFrom(toward).scaleInPlace(-1);
      else if (dist > 15) move.copyFrom(toward);
      else if (dist < 6) move.copyFrom(toward).scaleInPlace(-1);
      else {
        bot.strafeTimer -= dt;
        if (bot.strafeTimer <= 0) { bot.strafe *= -1; bot.strafeTimer = 1.6 + Math.random(); }
        move.set(toward.z * bot.strafe, 0, -toward.x * bot.strafe).scaleInPlace(0.85);
      }
      const stride = Math.min(1, move.length() / Math.max(speed * dt, 1e-4));
      bot.pos.addInPlace(move.scaleInPlace(speed * dt));
      // Explosion knockback: heavy, short-lived, and decaying exponentially.
      if (bot.shove && bot.shove.lengthSquared() > 0.04) {
        bot.pos.addInPlace(bot.shove.scale(dt));
        bot.shove.scaleInPlace(Math.exp(-4.5 * dt));
      } else if (bot.shove) bot.shove.setAll(0);
      resolveCollision(bot.pos);

      // The same ground rules as the player: a bot walking on sand leaves
      // prints behind it. Presentation only, so it never touches bot logic.
      if (window.__tracks && arena.ground === "sand") {
        bot.footAcc = (bot.footAcc || 0) + speed * dt;
        if (bot.footAcc >= 1.5) {
          bot.footAcc = 0;
          bot.footSide = -(bot.footSide || 1);
          window.__tracks.print(bot.pos, bot.yaw, { side: bot.footSide, gait: 0.45, scale: 0.85 });
        }
      }

      // Skinned locomotion: idle when standing, aim-run while closing or
      // strafing, with the clip speed tied to how fast the bot is moving.
      const moving = stride > 0.2;
      playBotMode(bot, moving);
      if (bot.run) bot.run.speedRatio = 0.75 + 0.25 * Math.min(1.6, speed / BOT_SPEED);

      // Face the target.
      const want = Math.atan2(toward.x, toward.z);
      let diff = want - bot.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      bot.yaw += diff * (1 - Math.exp(-10 * dt));
      // A hit rocks the chest back for a moment on top of the facing yaw; a
      // stumble rolls the body sideways and a knee drop hunches it forward.
      bot.kneelAmt += ((bot.kneel > 0 ? 1 : 0) - bot.kneelAmt) * (1 - Math.exp(-12 * dt));
      const wobble = Math.sin(bot.stumble * 9 + bot.id) * 0.14 * Math.min(1, bot.stumble);
      bot.pos.y = -0.35 * bot.kneelAmt;
      bot.root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(
        bot.yaw + wobble * 0.3,
        -0.18 * (bot.flinch / 0.22) + 0.32 * bot.kneelAmt,
        wobble
      );

      // Shield bubble reads as an outline: bright while up, faint when broken.
      const pct = bot.fighter.shield / bot.fighter.maxShield;
      bot.shieldMesh.visibility = (bot.fighter.broken ? 0.035 : 0.08 + 0.16 * pct)
        + 0.3 * ((bot.hitGlow || 0) / 0.16) + (bot.marked > 0 ? 0.22 : 0);
      bot.crystal.setEnabled(bot.fighter.shards > 0);
      if (bot.fighter.shards > 0) bot.crystal.rotation.y += dt * 2.4;

      // Fire. In a props-only mode the bots close and shove instead: no guns
      // exist, so standing at range would leave them inert.
      if (MODE && MODE.rules.propsOnly) {
        bot.tkCd = (bot.tkCd == null ? 1 + Math.random() : bot.tkCd) - dt;
        if (dist < 2.4 && bot.tkCd <= 0) {
          bot.tkCd = 1.1;
          if (best.player) {
            hurtPlayer(13, bot.fighter, new BABYLON.Vector3(bot.pos.x, bot.pos.y + 1.2, bot.pos.z));
            showToast("SHATTERED");
          }
        }
        return;
      }
      bot.fireTimer -= dt;
      if (bot.fireTimer > 0 || dist > BOT_RANGE) return;
      const role = window.SP_AI_ROLES ? window.SP_AI_ROLES[bot.role] || window.SP_AI_ROLES.support : null;
      // Sharper bots at higher career levels; TRAINING stays forgiving.
      const skill = window.aiDifficulty
        ? window.aiDifficulty(window.__progress ? window.__progress.line().level : 1, MODE ? MODE.id : "tdm")
        : { aim: 1, rate: 1 };
      bot.fireTimer = (0.26 + Math.random() * 0.18) / ((role ? role.aggression : 1) * skill.rate);
      const eye = new BABYLON.Vector3(bot.pos.x, 1.45, bot.pos.z);
      // Grenades: a lobbed blast with a visible fuse, thrown only into the band
      // where it can land and where it will not catch the thrower.
      bot.nadeCd = (bot.nadeCd == null ? 6 + Math.random() * 7 : bot.nadeCd) - dt;
      if (window.aiNadeReady && window.aiNadeReady(dist, bot.nadeCd)) {
        bot.nadeCd = 11 + Math.random() * 7;
        const at = new BABYLON.Vector3(best.pos.x, 0.15, best.pos.z);
        if (best.player) showToast("GRENADE INCOMING");
        if (window.__audio) window.__audio.throwNade(eye);
        if (window.__fx) window.__fx.dustPuff(at, 6, 0.6);
        setTimeout(() => {
          if (!started || seriesOver) return;
          explode(at, 5.2, 54, 6);
          if (window.__fx) window.__fx.explosion(at);
          if (window.__audio) window.__audio.explosion(at);
        }, 1100);
      }
      const aim = new BABYLON.Vector3(best.pos.x, 1.2, best.pos.z);
      if (!clearLine(eye, aim, dist)) return;
      if (Math.abs(diff) > 1.1) return;
      if (window.__audio) window.__audio.shot("rifle", eye);
      // Near-miss whiz: how close this shot's line passes to the player's head.
      if (best.player && window.__audio) {
        const head = new BABYLON.Vector3(player.state.pos.x, player.state.pos.y + 1.5, player.state.pos.z);
        const dir = aim.subtract(eye);
        const t = BABYLON.Vector3.Dot(head.subtract(eye), dir) / Math.max(dir.lengthSquared(), 1e-4);
        if (t > 0 && t < 1) {
          const miss = head.subtract(eye.add(dir.scale(t))).length();
          if (miss < 1.15) {
            window.__audio.whiz(head);
            // Suppression: sustained near misses shake the aim and decay as
            // soon as the fire stops (js/gadgets.js owns the numbers).
            if (window.__gadgets) window.__gadgets.addSuppression(0.3);
          }
        }
      }

      const shard = bot.fighter.shards > 0 && Math.random() < 0.5;
      if (shard) {
        const targetFighter = best.player ? playerFighter : (best.bot && best.bot.fighter);
        const dmg = S.spendShard(bot.fighter, !!(targetFighter && targetFighter.exposed > 0));
        if (best.player) hurtPlayer(dmg, bot.fighter, bot.pos);
        else if (dmg) {
          const out = S.damage(best.bot.fighter, dmg, { bypass: true });
          best.bot.stumble = 1.2;
          best.bot.kneel = Math.max(best.bot.kneel || 0, 1.1);
          if (out.killed) creditKill(best.bot, bot.team, "BOT " + bot.label);
        }
      } else {
        // Personality decides accuracy: support sprays, anchors are tight.
        const spread = window.aiAimSpread ? window.aiAimSpread(bot.role, false) : 0.02;
        const hit = (0.64 + 0.25 * (dist < 12 ? 1 : 0) - spread * 2) * skill.aim;
        if (Math.random() > hit) return;
        if (best.player) hurtPlayer(BOT_DAMAGE, bot.fighter, bot.pos);
        else {
          const out = S.damage(best.bot.fighter, BOT_DAMAGE, { direct: true });
          if (out.absorbed > 0) S.leech(bot.fighter, out.absorbed);
          if (out.earned > 0) bot.fighter.shards += out.earned;
          // Reactions are the same whoever lands the hit.
          best.bot.stumble = Math.min(1.2, (best.bot.stumble || 0) + 0.4);
          best.bot.flinch = Math.max(best.bot.flinch || 0, out.leaked > 0 ? 0.3 : 0.22);
          if (!out.killed && (out.leaked >= 18 || out.broke)) best.bot.kneel = Math.max(best.bot.kneel || 0, 0.9);
          if (out.killed) creditKill(best.bot, bot.team, "BOT " + bot.label);
        }
      }
    }

    // ---- interactions -------------------------------------------------------
    // E is context sensitive: a body in reach is dragged, anything else on the
    // floor is a medkit, ammo crate or rifle you pick up.
    function interact() {
      if (dragHeld) return;
      const pos = player.state.pos;
      for (const bot of bots) {
        if (bot.alive || bot.benched || !bot.root.isEnabled()) continue;
        if (Math.hypot(bot.pos.x - pos.x, bot.pos.z - pos.z) > 2.6) continue;
        setDrag(true);
        return true;
      }
      return pickups ? pickups.take() : false;
    }

    function healPlayer(amount) {
      const f = playerFighter;
      const heal = Math.max(0, Math.min(amount || 0, f.maxHp - f.hp));
      if (heal <= 0) return false;
      f.hp += heal;
      if (window.__juice) window.__juice.damage(player.state.pos, heal, { kind: "shield", prefix: "+" });
      paintHud();
      return true;
    }

    // ---- blast ------------------------------------------------------------
    // Grenade damage with distance falloff, shield rules intact, plus a shove
    // that throws every nearby body (both teams) off its feet.
    function explode(pos, radius, damage, force) {
      if (!started || !pos) return;
      const r = Math.max(1, radius || 5);
      if (window.__spBlast) window.__spBlast(pos, r, damage, force);
      // Barrels in the blast ring go off 120 ms apart, so a row reads as a
      // chain instead of one flat bang.
      if (!window.__spChain) {
        const chain = [];
        for (const m of scene.meshes) {
          if (!m.metadata || !m.metadata.tkExplosive || !m.isEnabled()) continue;
          const d = BABYLON.Vector3.Distance(m.position, pos);
          if (d > 0.05 && d <= r + 1.1) chain.push(m);
        }
        chain.slice(0, 4).forEach((m, i) => setTimeout(() => {
          if (!m.isEnabled()) return;
          m.setEnabled(false);
          window.__spChain = true;
          try { explode(m.position.clone(), Math.max(3.5, r * 0.8), damage, force); }
          finally { window.__spChain = false; }
        }, 120 * (i + 1)));
      }
      for (const bot of bots) {
        if (bot.benched) continue;
        const dx = bot.pos.x - pos.x;
        const dz = bot.pos.z - pos.z;
        const dy = (bot.pos.y + 1) - pos.y;
        const d = Math.hypot(dx, dy, dz);
        if (d > r) continue;
        const k = 1 - d / r;
        const len = Math.max(0.1, Math.hypot(dx, dz));
        if (bot.alive) {
          bot.shove.addInPlace(new BABYLON.Vector3((dx / len) * force * k, 0, (dz / len) * force * k));
          // Off the feet: a vertical launch, then it gets back up.
          bot.knock = Math.max(bot.knock || 0, 0.9 + k * 0.45);
          bot.vy = 2.6 + 4.2 * k;
          bot.stumble = 1.2;
          bot.kneel = 0;
        }
        if (!bot.alive || bot.team === TEAM_A) continue;
        const out = S.damage(bot.fighter, Math.round((damage || 70) * (0.35 + 0.65 * k)), { direct: true });
        if (out.absorbed > 0) S.leech(playerFighter, out.absorbed);
        bot.flinch = Math.max(bot.flinch || 0, 0.5);
        bot.hitGlow = Math.max(bot.hitGlow || 0, 0.24);
        if (out.killed) {
          creditKill(bot, TEAM_A, "YOU", new BABYLON.Vector3(dx / len, 0, dz / len));
          if (bot.fall) bot.fall.vy = 2.6 + 4.5 * k;
        }
      }
      const p = player.state.pos;
      const self = Math.hypot(p.x - pos.x, p.y + 1.1 - pos.y, p.z - pos.z);
      if (self < r) hurtPlayer(Math.round((damage || 70) * 0.5 * (1 - self / r)), null, pos);
      paintHud();
    }

    // A thrown prop is a weapon: the first body it reaches takes the hit. Called
    // from js/destruction.js when a carried prop is flying fast enough to matter.
    function propHit(pos, radius, damage, dir) {
      if (!started || !pos) return null;
      // Your own throw can clip you, but only for a third of its bite: a prop
      // is a weapon, not a way to face-tank.
      const selfD = Math.hypot(player.state.pos.x - pos.x, player.state.pos.y + 1 - pos.y, player.state.pos.z - pos.z);
      if (selfD < Math.max(0.8, radius || 1.3)) hurtPlayer(Math.round((damage || 24) * 0.3), null, pos);
      let best = null;
      let bestD = Math.max(0.7, radius || 1.3);
      for (const bot of bots) {
        if (!bot.alive || bot.benched) continue;
        const d = Math.hypot(bot.pos.x - pos.x, bot.pos.y + 1 - pos.y, bot.pos.z - pos.z);
        if (d < bestD) { bestD = d; best = bot; }
      }
      if (!best) return null;
      if (best.team === TEAM_A) return { friendly: true };
      // A prop is the fastest way through a shield: double bite while one is up.
      const weak = best.fighter.hp / best.fighter.maxHp <= 0.3;
      const raw = Math.round((damage || 24) * (best.fighter.shield > 0 ? 1.8 : 1));
      const out = S.damage(best.fighter, raw, { direct: true });
      if (out.absorbed > 0) S.leech(playerFighter, out.absorbed);
      best.flinch = Math.max(best.flinch || 0, 0.3);
      best.hitGlow = Math.max(best.hitGlow || 0, 0.22);
      best.stumble = Math.min(1.2, (best.stumble || 0) + 0.7);
      if (out.killed) {
        // Gun Game's prop rung is cleared by a prop kill.
        if (MODE && MODE.id === "gunGame" && MODE.gun && MODE.gun() === "prop" && MODE.advance) {
          MODE.advance("prop");
          showToast("PROP RUNG CLEARED");
        }
        // A prop kill pays a Shard and gives a quarter of the ability back.
        playerFighter.shards += 1;
        if (window.__gadgets && window.__gadgets.refund) window.__gadgets.refund(0.25);
        creditKill(best, TEAM_A, "YOU", dir || null, { weapon: "TK" });
        if (best.fall && dir) killDir(best, dir);
        // Pinning a wounded fighter with a prop counts as a finisher.
        if (weak) showToast("PROP FINISHER");
      }
      paintHud();
      return out;
    }

    /** The shot direction a kill came from, so the body falls that way. */
    function killDir(bot, dir) {
      if (!bot || !dir || !bot.fall) return;
      const len = Math.hypot(dir.x, dir.z);
      if (len < 1e-4) return;
      bot.fall.vx = (dir.x / len) * 3.4;
      bot.fall.vz = (dir.z / len) * 3.4;
    }

    // ---- HUD --------------------------------------------------------------
    // A number that moved gets a one-shot pop; re-adding the class restarts it
    // even when two kills land inside the animation.
    // Shard totals count up over a beat instead of snapping.
    let shardAnim = null;
    function paintShards(n) {
      if (!el.shards) return;
      if (shardAnim && shardAnim.to === n) return;
      const from = Number(el.shards.textContent) || 0;
      if (from === n) { el.shards.textContent = String(n); return; }
      const t0 = performance.now();
      shardAnim = { to: n };
      const step = (now) => {
        if (!shardAnim || shardAnim.to !== n) return;
        const k = Math.min(1, (now - t0) / 240);
        el.shards.textContent = String(Math.round(from + (n - from) * k));
        if (k < 1) requestAnimationFrame(step);
        else shardAnim = null;
      };
      requestAnimationFrame(step);
    }

    function bump(node) {
      node.classList.remove("pop");
      void node.offsetWidth;
      node.classList.add("pop");
    }

    function paintHud() {
      const f = playerFighter;
      if (el.core) el.core.textContent = f.core.name;
      if (el.tier) el.tier.textContent = f.core.tier;
      if (el.shield) el.shield.style.width = Math.round((f.shield / f.maxShield) * 100) + "%";
      if (el.hp) el.hp.style.width = Math.round((f.hp / f.maxHp) * 100) + "%";
      paintShards(f.shards);
      // With the AI squads off there is no score to keep: the range shows a
      // free-fire label instead of a scoreboard that can never move.
      if (el.scoreBox) el.scoreBox.style.display = BOTS ? "" : "none";
      const a = String(score[TEAM_A]);
      const b = String(score[TEAM_B]);
      if (el.scoreA) {
        if (el.scoreA.textContent !== a) { el.scoreA.textContent = a; bump(el.scoreA); }
      }
      if (el.scoreB) {
        if (el.scoreB.textContent !== b) { el.scoreB.textContent = b; bump(el.scoreB); }
      }
      if (el.round) {
        el.round.textContent = !BOTS ? "FREE FIRE" : bestOf > 1
          ? "ROUND " + round + " · BO" + bestOf + "  " + roundsWon[TEAM_A] + "–" + roundsWon[TEAM_B]
          : "FIRST TO " + ROUND_POINTS;
      }
      if (el.root) el.root.style.setProperty("--core", f.core.color);
      if (el.state) {
        el.state.textContent = f.broken
          ? (f.exposed > 0 ? "EXPOSED " + f.exposed.toFixed(1) + "S" : "SHIELD DOWN")
          : "SHIELD UP";
        el.state.classList.toggle("exposed", f.broken && f.exposed > 0);
      }
      if (el.chain) {
        el.chain.textContent = shatterChain > 1 ? "X" + shatterChain : "";
        el.chain.classList.toggle("on", shatterChain > 1);
      }
      if (window.__combat) window.__combat.health(f.hp, f.maxHp);
    }

    // ---- frame ------------------------------------------------------------
    function update(dt) {
      const playing = !!window.__spGameStarted;
      // Leaving for the lobby abandons the round; coming back starts a fresh one.
      if (!playing) {
        if (started) { started = false; pending = 1; }
        return;
      }
      if (!started) {
        if (pending <= 0) {
          // A round only starts once the flow is live: warmup and the deployment
          // countdown happen with the range open and the score untouched.
          if (flow && !flow.canStart()) return;
          pending = 0;
          if (seriesOver) startMatch();
          else beginRound();
          return;
        }
        pending -= dt;
        if (pending < 0) pending = 0;
        return;
      }

      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0 && el.toast) el.toast.classList.remove("on");
      }
      updateFeel(dt);
      updateObjectives(dt);
      if (playerDown > 0) {
        playerDown -= dt;
        // A teammate within reach can revive you before the timer runs out.
        const mate = bots.find((b) => b.alive && !b.benched && b.team === TEAM_A
          && Math.hypot(b.pos.x - player.state.pos.x, b.pos.z - player.state.pos.z) < 3.2);
        if (mate) {
          // A prop dropped beside the body is cover: the revive runs faster.
          const cover = window.__destruction && window.__destruction.propNear
            ? window.__destruction.propNear(player.state.pos, 2.6) : false;
          reviveAcc += dt * (cover ? 1.4 : 1);
          if (fxUi.revive) { fxUi.revive.hidden = false; fxUi.revive.textContent = "REVIVING " + Math.min(100, Math.round((reviveAcc / 2.2) * 100)) + "%" + (cover ? " \u00b7 COVER" : ""); }
          if (reviveAcc >= 2.2) { revivePlayer(); if (fxUi.revive) fxUi.revive.hidden = true; }
        } else {
          reviveAcc = 0;
          if (fxUi.revive) { fxUi.revive.hidden = false; fxUi.revive.textContent = "REDEPLOY IN " + Math.ceil(Math.max(0, playerDown)) + "s"; }
        }
        // The collapse has played out: redeploy at the spawn point, weapon full.
        if (playerDown <= 0) {
          playerDown = 0;
          deathCam = 0;
          reviveAcc = 0;
          window.__spCamOverride = null;
          if (fxUi.revive) fxUi.revive.hidden = true;
          playerFighter = S.fighter(playerCoreKey);
          if (player.reset) player.reset();
          if (window.__weapon && window.__weapon.reset) window.__weapon.reset();
        }
      }

      clock += dt;
      if (shatterChainT > 0) {
        shatterChainT -= dt;
        if (shatterChainT <= 0) { shatterChainT = 0; shatterChain = 0; paintHud(); }
      }
      S.tick(playerFighter, dt);
      const exBucket = playerFighter.exposed > 0 ? Math.ceil(playerFighter.exposed * 10) : 0;
      if (exBucket !== hudExpose) { hudExpose = exBucket; paintHud(); }

      // The halo is the player's own "Shard active" tell.
      const pos = player.state.pos;
      halo.setEnabled(playerFighter.shards > 0);
      if (playerFighter.shards > 0) {
        halo.position.set(pos.x, pos.y + 2.15, pos.z);
        halo.rotation.y += dt * 2.4;
      }

      for (const bot of bots) botThink(bot, dt);

      // Drag a downed body: it follows a point in front of the player and its
      // pixel burst is held back until you let go.
      if (dragHeld) {
        if (dragBot && (dragBot.alive || !dragBot.root.isEnabled())) dragBot = null;
        if (!dragBot) {
          let best = null, bestD = 2.6;
          for (const bot of bots) {
            if (bot.alive || bot.benched || !bot.root.isEnabled()) continue;
            const d = Math.hypot(bot.pos.x - pos.x, bot.pos.z - pos.z);
            if (d < bestD) { bestD = d; best = bot; }
          }
          if (best) { dragBot = best; dragBot.dragged = true; }
        }
        if (dragBot) {
          const f = player.state.facing;
          const tx = pos.x + Math.sin(f) * 0.9;
          const tz = pos.z + Math.cos(f) * 0.9;
          const ease = 1 - Math.exp(-9 * dt);
          dragBot.pos.x += (tx - dragBot.pos.x) * ease;
          dragBot.pos.z += (tz - dragBot.pos.z) * ease;
          dragBot.pos.y = Math.max(0, dragBot.pos.y);
          dragBot.poof = Math.max(dragBot.poof || 0, 0.26);
        }
      }
      if (el.drag) {
        let near = false;
        if (!dragHeld) {
          for (const bot of bots) {
            if (bot.alive || bot.benched || !bot.root.isEnabled()) continue;
            if (Math.hypot(bot.pos.x - pos.x, bot.pos.z - pos.z) < 2.6) { near = true; break; }
          }
        }
        el.drag.textContent = dragHeld ? "RELEASE E — DROP BODY" : "HOLD E — DRAG BODY";
        el.drag.classList.toggle("on", dragHeld || near);
      }
      paintHud();
    }

    function botOf(mesh) {
      for (let n = mesh; n; n = n.parent) {
        if (n.metadata && n.metadata.bot) return n.metadata.bot;
      }
      return null;
    }

    // Other humans are built by js/net.js and tagged on their root node.
    function remoteOf(mesh) {
      const online = window.__net;
      if (!online || !online.remoteOf) return null;
      return online.remoteOf(mesh);
    }

    // ---- match feel, objectives and gadgets -------------------------------
    // DOM overlays live here so index.html stays untouched: a round intro
    // card, a series-end screen and a live stats sheet.
    const fxUi = {};
    function ensureUi() {
      if (fxUi.ready) return;
      fxUi.ready = true;
      try {
        if (!document.body || !document.body.appendChild) throw new Error("no dom");
      } catch (err) {
        fxUi.intro = fxUi.end = fxUi.stats = fxUi.revive = null;
        return;
      }
      const make = (id, cls, html) => {
        const node = document.createElement("div");
        node.id = id;
        node.className = cls;
        node.hidden = true;
        node.innerHTML = html;
        document.body.appendChild(node);
        return node;
      };
      try { fxUi.intro = make("match-intro", "sp-overlay", '<small id="mi-round">ROUND 1</small><b id="mi-core">AEGIS</b><i>FIGHT</i>'); }
      catch (err) { fxUi.intro = null; }
      if (!fxUi.intro || typeof fxUi.intro.querySelector !== "function") {
        fxUi.intro = fxUi.end = fxUi.stats = fxUi.revive = null;
        return;
      }
      fxUi.end = make("match-end", "sp-overlay sp-end",
        '<small id="me-tag">SERIES</small><h2 id="me-title">VICTORY</h2>' +
        '<p id="me-score">0 — 0</p><p id="me-note"></p>' +
        '<button id="me-rematch">REMATCH</button><button id="me-lobby">BACK TO LOBBY</button>');
      fxUi.stats = make("stats-panel", "sp-overlay sp-stats",
        '<h2>LIVE STATS</h2><div id="stats-rows"></div><small>TAB TO CLOSE</small>');
      fxUi.revive = make("revive-hint", "sp-revive", "");
      const rm = fxUi.end.querySelector("#me-rematch");
      const lb = fxUi.end.querySelector("#me-lobby");
      if (rm) rm.addEventListener("click", () => {
        fxUi.end.hidden = true;
        if (flow) flow.rematch();
        startMatch();
      });
      if (lb) lb.addEventListener("click", () => {
        fxUi.end.hidden = true;
        window.__spGameStarted = false;
        if (window.__menu && window.__menu.show) window.__menu.show();
      });
    }

    let deaths = 0;
    let playerKills = 0;
    let killStreak = 0;
    let bestStreak = 0;
    let intro = 0;
    let deathCam = 0;
    let deathFrom = null;
    let reviveAcc = 0;
    let statsOpen = false;
    let boost = 0;
    let zoneAcc = 0;
    let finisherFlash = 0;
    let flags = null;
    let caseMesh = null;
    let carrying = false;

    const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

    function introCard() {
      ensureUi();
      intro = 2.2;
      if (!fxUi.intro) return;
      const r = fxUi.intro.querySelector("#mi-round");
      const c = fxUi.intro.querySelector("#mi-core");
      const i = fxUi.intro.querySelector("i");
      if (r) r.textContent = MODE ? MODE.rules.name : "ROUND " + round;
      if (c) c.textContent = playerFighter.core.name;
      if (i) i.textContent = round > 1 ? "ROUND " + round : "DEPLOY";
      fxUi.intro.hidden = false;
    }

    function toggleStats() {
      ensureUi();
      if (!fxUi.stats) return;
      statsOpen = !statsOpen;
      fxUi.stats.hidden = !statsOpen;
      if (statsOpen) {
        const w = window.__weapon && window.__weapon.state ? window.__weapon.state() : null;
        const acc = w && w.shots ? Math.round((w.hits / w.shots) * 100) : 0;
        const p = window.__progress ? window.__progress.line() : null;
        const rank = window.__hub ? window.__hub.readRank() : 0;
        const rows = [
          ["ELIMINATIONS", playerKills, "THIS MATCH"],
          ["DEATHS", deaths, "THIS MATCH"],
          ["ACCURACY", acc + "%", (w ? w.hits + "/" + w.shots : "—")],
          ["STREAK", killStreak, "BEST " + bestStreak],
          ["LEVEL", p ? p.level + " " + p.title : "—", p ? p.into + "/" + p.need + " XP" : ""],
          ["RATING", String(rank), window.rankFor ? window.rankFor(rank) : ""],
          ["MODE", MODE ? MODE.rules.short : "TDM", MODE ? MODE.rules.desc : ""],
        ];
        const box = fxUi.stats.querySelector("#stats-rows");
        if (box) box.innerHTML = rows.map((r) =>
          '<div class="srow"><b>' + r[0] + '</b><span>' + r[1] + '</span><em>' + r[2] + "</em></div>").join("");
      }
    }

    function showMatchEnd(win) {
      ensureUi();
      if (!fxUi.end) return;
      const t = fxUi.end.querySelector("#me-title");
      const s = fxUi.end.querySelector("#me-score");
      const n = fxUi.end.querySelector("#me-note");
      const tag = fxUi.end.querySelector("#me-tag");
      if (tag) tag.textContent = MODE ? MODE.rules.name : "SERIES";
      if (t) t.textContent = win ? "VICTORY" : "DEFEAT";
      if (s) s.textContent = roundsWon[TEAM_A] + " — " + roundsWon[TEAM_B];
      if (n) {
        const w = window.__weapon && window.__weapon.state ? window.__weapon.state() : null;
        const acc = w && w.shots ? Math.round((w.hits / w.shots) * 100) : 0;
        n.textContent = playerKills + " ELIMS · " + deaths + " DEATHS · " + acc + "% ACC · BEST STREAK " + bestStreak;
      }
      fxUi.end.hidden = false;
      if (document.pointerLockElement) document.exitPointerLock();
    }

    function revivePlayer() {
      playerFighter = S.fighter(playerCoreKey);
      playerFighter.hp = 45;
      playerFighter.shield = 0;
      playerFighter.broken = true;
      playerDown = 0;
      reviveAcc = 0;
      deathCam = 0;
      window.__spCamOverride = null;
      if (window.__weapon && window.__weapon.reset) window.__weapon.reset();
      showToast("REVIVED — 45 HP");
      paintHud();
    }

    // ---- abilities, finisher, camera --------------------------------------
    function finisher() {
      if (!started || playerDown > 0) return false;
      const p = player.state.pos;
      let best = null;
      let bd = 2.8;
      for (const bot of bots) {
        if (!bot.alive || bot.benched || bot.team === TEAM_A) continue;
        if (bot.fighter.hp / bot.fighter.maxHp > 0.3) continue;
        const d = Math.hypot(bot.pos.x - p.x, bot.pos.z - p.z);
        if (d < bd) { bd = d; best = bot; }
      }
      if (!best) { showToast("NO FINISHER TARGET"); return false; }
      if (window.__spSlowmo) window.__spSlowmo(0.22, 0.7);
      if (window.__fx) {
        window.__fx.shardBurst(new BABYLON.Vector3(best.pos.x, best.pos.y + 1.1, best.pos.z), TEAM_HEX[best.team], 46);
      }
      best.finisher = 1;
      finisherFlash = 1.2;
      creditKill(best, TEAM_A, "YOU");
      showToast("FINISHER — SHATTER DROP");
      return true;
    }

    function boostPlayer(mult, secs) {
      const lm = window.__loadout ? window.__loadout.mods() : null;
      const base = playerFighter.core.speed * (lm ? lm.speed : 1);
      if (player.setSpeedScale) player.setSpeedScale(base * (mult || 1.4));
      boost = secs || 0.7;
      return true;
    }

    function pulse() {
      let marked = 0;
      for (const bot of bots) {
        if (!bot.alive || bot.benched || bot.team === TEAM_A) continue;
        bot.marked = 4;
        marked += 1;
      }
      showToast(marked ? "PULSE — " + marked + " MARKED" : "PULSE — NO CONTACTS");
      return marked > 0;
    }

    // Killcam: from the killer's eyes for a beat, then a spectator orbit of the
    // nearest living teammate until redeploy.
    function updateFeel(dt) {
      if (intro > 0) {
        intro -= dt;
        if (fxUi.intro) fxUi.intro.hidden = intro <= 0;
      }
      if (finisherFlash > 0) finisherFlash = Math.max(0, finisherFlash - dt);
      if (boost > 0) {
        boost -= dt;
        if (boost <= 0) {
          const lm = window.__loadout ? window.__loadout.mods() : null;
          if (player.setSpeedScale) player.setSpeedScale(Math.max(SPEED_FLOOR, playerFighter.core.speed * (lm ? lm.speed : 1)));
        }
      }
      for (const bot of bots) if (bot.marked > 0) bot.marked = Math.max(0, bot.marked - dt);
      if (playerDown > 0) {
        if (deathCam > 0) {
          deathCam = Math.max(0, deathCam - dt);
          if (deathFrom) {
            window.__spCamOverride = {
              pos: new BABYLON.Vector3(deathFrom.x, deathFrom.y + 1.5, deathFrom.z),
              target: new BABYLON.Vector3(player.state.pos.x, player.state.pos.y + 1.2, player.state.pos.z),
            };
          }
        } else {
          const mate = bots.find((b) => b.alive && !b.benched && b.team === TEAM_A);
          if (mate) {
            window.__spCamOverride = {
              pos: new BABYLON.Vector3(mate.pos.x - Math.sin(mate.yaw) * 3.4, mate.pos.y + 2.2, mate.pos.z - Math.cos(mate.yaw) * 3.4),
              target: new BABYLON.Vector3(mate.pos.x, mate.pos.y + 1.3, mate.pos.z),
            };
          }
        }
      } else if (window.__spCamOverride) {
        window.__spCamOverride = null;
        if (fxUi.revive) fxUi.revive.hidden = true;
      }
    }

    // ---- objectives --------------------------------------------------------
    function teamMaterial(name, hex) {
      const m = new BABYLON.StandardMaterial(name, scene);
      m.emissiveColor = BABYLON.Color3.FromHexString(hex);
      m.diffuseColor = BABYLON.Color3.Black();
      m.disableLighting = true;
      return m;
    }

    function makeFlag(name, hex, at) {
      const root = new BABYLON.TransformNode(name, scene);
      const pole = BABYLON.MeshBuilder.CreateCylinder(name + "Pole", { height: 2.4, diameter: 0.07 }, scene);
      pole.parent = root;
      pole.position.y = 1.2;
      pole.isPickable = false;
      pole.material = teamMaterial(name + "PoleMat", hex);
      const cloth = BABYLON.MeshBuilder.CreateBox(name + "Cloth", { width: 0.7, height: 0.42, depth: 0.03 }, scene);
      cloth.parent = root;
      cloth.position.set(0.38, 2.0, 0);
      cloth.isPickable = false;
      cloth.material = teamMaterial(name + "ClothMat", hex);
      root.position.copyFrom(at);
      return { root, at: at.clone(), base: at.clone() };
    }

    function buildObjectives() {
      if (flags) { flags.a.root.dispose(); flags.b.root.dispose(); flags = null; }
      if (caseMesh) { caseMesh.dispose(); caseMesh = null; }
      carrying = false;
      if (!MODE) return;
      const spawn = arena.spawn || new BABYLON.Vector3(0, 0, 12);
      const baseA = new BABYLON.Vector3(spawn.x, 0.05, spawn.z);
      const baseB = new BABYLON.Vector3(-spawn.x, 0.05, -spawn.z);
      if (MODE.rules.flags) {
        flags = { a: makeFlag("flagA", TEAM_HEX[TEAM_A], baseA), b: makeFlag("flagB", TEAM_HEX[TEAM_B], baseB), baseA, baseB };
      }
      if (MODE.rules.objective) {
        caseMesh = BABYLON.MeshBuilder.CreateBox("extractCase", { width: 0.55, height: 0.4, depth: 0.35 }, scene);
        caseMesh.position.set(0, 0.5, 0);
        // The case is liftable: yank it off the carrier.
        caseMesh.isPickable = true;
        caseMesh.material = teamMaterial("extractCaseMat", "#f4d77a");
      }
    }

    function updateObjectives(dt) {
      if (!MODE || !started) return;
      const p = player.state.pos;
      // One mode tick drives the ring and the objective clock.
      const m = MODE.tick(dt, { radius: Math.hypot(p.x, p.z) });
      if (m.zone != null) {
        zoneAcc += dt;
        if (zoneAcc >= 0.5) {
          zoneAcc = 0;
          if (m.zoneDamage > 0) {
            hurtPlayer(m.zoneDamage * 0.5, null, null);
            for (const bot of bots) {
              if (!bot.alive || Math.hypot(bot.pos.x, bot.pos.z) <= m.zone) continue;
              const out = S.damage(bot.fighter, Math.round(m.zoneDamage * 0.35), { bypass: true });
              if (out.killed) creditKill(bot, TEAM_B, "THE RING");
            }
          }
        }
        if (el.round) el.round.textContent = "RING " + Math.round(m.zone) + "m";
      }
      if (flags) {
        if (!carrying) {
          if (flatDist(p, flags.b.root.position) < 1.9 && flags.b.root.isEnabled()) {
            carrying = true;
            flags.b.root.setEnabled(false);
            showToast("FLAG TAKEN — RETURN TO BASE");
          }
        } else {
          flags.b.root.position.set(p.x, p.y + 1.2, p.z);
          if (flatDist(p, flags.baseA) < 2.8) {
            carrying = false;
            flags.b.root.position.copyFrom(flags.baseB);
            flags.b.root.setEnabled(true);
            MODE.capture(TEAM_A);
            score[TEAM_A] += 1;
            showToast("FLAG CAPTURED — " + score[TEAM_A] + "/" + MODE.rules.target);
            if (MODE.state().over) roundOver(TEAM_A); else paintHud();
          }
        }
      }
      if (caseMesh) {
        if (flatDist(p, caseMesh.position) < 2.6) MODE.setObjectiveHolder(TEAM_A);
        if (el.round && m.objective) {
          el.round.textContent = "HOLD " + Math.min(30, Math.floor(m.objective.hold)) + "/30s";
        }
        if (m.banked) {
          score[TEAM_A] += 1;
          caseMesh.position.set(0, 0.5, 0);
          showToast("CASE BANKED — " + score[TEAM_A] + "/" + MODE.rules.target);
          if (MODE.state().over) roundOver(TEAM_A); else paintHud();
        }
      }
    }

    // Non-lethal gadget payloads (flash, EMP): no craters, no shrapnel.
    function gadgetBlast(pos, radius, opts) {
      const o = opts || {};
      let touched = 0;
      for (const bot of bots) {
        if (!bot.alive || bot.team === TEAM_A) continue;
        const d = BABYLON.Vector3.Distance(bot.pos, pos);
        if (d > radius) continue;
        touched += 1;
        const k = 1 - d / radius;
        if (o.shield) {
          const out = S.damage(bot.fighter, Math.round(o.shield * k), { direct: false });
          if (out.killed) creditKill(bot, TEAM_A, "YOU", new BABYLON.Vector3(0, 0, 0));
        }
        if (o.stumble) {
          bot.stumble = Math.min(1.4, (bot.stumble || 0) + o.stumble * k);
          bot.kneel = Math.max(bot.kneel || 0, 0.9 * k);
          bot.flinch = Math.max(bot.flinch || 0, 0.3);
        }
      }
      // An EMP charges nearby metal: the next prop thrown from that pocket hits
      // harder for a few seconds.
      if (o.shield && window.__destruction && window.__destruction.chargeProps) {
        window.__destruction.chargeProps(pos, radius, 4);
      }
      paintHud();
      return touched;
    }

    // Match controls that are not movement: stats sheet and finisher.
    addEventListener("keydown", (e) => {
      if (e.repeat || window.__bindingKey) return;
      const kb = window.__keys;
      if ((kb ? kb.matches("stats", e) : e.code === "Tab") && window.__spGameStarted) {
        e.preventDefault();
        toggleStats();
      }
    });

    return {
      update, botOf, remoteOf, playerHit, playerShardHit, playerShardMiss, playerShardReady,
      gadgetBlast, finisher, boostPlayer, pulse, toggleStats,
      playerHitRemote, playerShardHitRemote, hurtFromNet, setHumans, explode, propHit, killDir, setDrag,
      interact, healPlayer,
      // Mode rules, read by the telekinesis layer for gravity and tuning.
      mode: () => (MODE && MODE.rules ? MODE.rules : null),
      // Gun Game: while the ladder sits on the prop rung, guns are dead weight.
      propRung: () => !!(MODE && MODE.id === "gunGame" && MODE.gun && MODE.gun() === "prop"),
      // Telekinetic flag steal: R at the enemy flag from ten metres away pulls
      // it straight to the carrier instead of walking onto it.
      yankFlag: () => {
        if (!started || !flags || carrying) return false;
        const p = player.state.pos;
        if (!flags.b.root.isEnabled()) return false;
        if (flatDist(p, flags.b.root.position) > 10) return false;
        flags.b.root.setEnabled(false);
        carrying = true;
        showToast("FLAG PULLED");
        return true;
      },
      // Battle Royale opens as a props-only minute.
      scavenging: () => !!(MODE && MODE.rules.scavenger && clock < MODE.rules.scavenger),
      // A loud throw turns nearby bots toward it.
      hear: (pos, radius) => {
        if (!started || !pos) return 0;
        let n = 0;
        for (const bot of bots) {
          if (!bot.alive || bot.benched) continue;
          if (BABYLON.Vector3.Distance(bot.pos, pos) > (radius || 16)) continue;
          bot.yaw = Math.atan2(pos.x - bot.pos.x, pos.z - bot.pos.z);
          bot.fireTimer = Math.min(Number.isFinite(bot.fireTimer) ? bot.fireTimer : 1, 0.35);
          n++;
        }
        return n;
      },
      setRounds: (n) => {
        const v = Math.round(Number(n));
        if (!Number.isFinite(v) || v <= 0) return;
        bestOf = Math.max(1, Math.min(9, v));
        paintHud();
      },
      local: () => ({
        shield: Math.round(playerFighter.shield),
        hp: Math.round(playerFighter.hp),
        core: playerCoreKey,
        down: playerDown > 0 ? 1 : 0,
      }),
      startMatch,
      state: () => ({
        started,
        target: ROUND_POINTS,
        bestOf,
        round,
        roundsWon: roundsWon.slice(),
        seriesOver,
        pending: +pending.toFixed(1),
        clock: +clock.toFixed(1),
        score: score.slice(),
        core: playerCoreKey,
        shield: Math.round(playerFighter.shield),
        hp: Math.round(playerFighter.hp),
        shards: playerFighter.shards,
        chain: shatterChain,
        exposed: +playerFighter.exposed.toFixed(1),
        bots: bots.map((b) => ({
          id: b.id, team: b.team, core: b.fighter.core.key,
          shield: Math.round(b.fighter.shield), hp: Math.round(b.fighter.hp),
          shards: b.fighter.shards, exposed: Math.round(b.fighter.exposed * 10) / 10, alive: b.alive,
          pos: [+b.pos.x.toFixed(2), +b.pos.y.toFixed(2), +b.pos.z.toFixed(2)],
        })),
      }),
    };
  }

  window.createBattle = create;
})();
