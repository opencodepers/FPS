// Juice pass 50: the presentation layer that sits on top of the TK, weapon,
// world and quality systems. Every feature here is driven by a real event from
// gameplay (a release, a reload stage, a blast, a score change) or by a value
// that already exists in the sim. Nothing here changes damage, movement or
// collision, and every optional effect is guarded so a missing module or a
// headless run cannot break the match.
//
// The 50 feature ids are the contract: window.__juice50.features lists them and
// tools/test-juice-pass.cjs checks the list, the hooks and the low-end path.
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const FEATURES = [
    "tk.perfect-freeze", "tk.charge-ladder", "tk.charge-haptics", "tk.charge-ring",
    "tk.perfect-flash", "tk.perfect-streak", "tk.slam-freeze", "tk.slam-crater",
    "tk.catch-spark", "tk.recall-ribbon", "tk.weight-lean", "tk.heavy-steps",
    "tk.chain-escalation", "tk.skystep-ring", "tk.airpull-marker", "tk.hold-wobble",
    "tk.trail-weight", "tk.whiff", "tk.prop-signatures", "tk.glass-slam",
    "combat.low-ammo-click", "combat.reload-stages", "combat.reload-cancel",
    "combat.ads-pinch", "combat.nearmiss-lean", "combat.melee-freeze",
    "combat.wallbang-dust", "combat.kill-shard", "combat.multikill-header",
    "combat.slide-tear", "combat.landing-ring", "combat.apex-hang",
    "combat.sprint-burst", "combat.respawn-swirl",
    "world.wind-phase", "world.door-kick", "world.chair-roll", "world.cooler-puddle",
    "world.alarm-strobe", "world.exit-flicker", "world.glass-crack",
    "audio.shield-tinnitus", "audio.matchpoint-drop", "audio.defeat-deflate",
    "audio.office-ambience", "audio.impact-cardboard",
    "hud.offscreen-arrow", "hud.score-odometer", "hud.low-end-hud",
    "perf.potato-tier",
  ];

  const state = {
    perfectStreak: 0,
    perfectAt: 0,
    kills: 0,
    killAt: 0,
    multikill: 0,
    lastDown: 0,
    matchPoint: false,
    seriesOver: false,
    respawned: false,
    streakTimer: 0,
    flashTimer: 0,
    alarmTimer: 0,
    exitTimer: 0,
    nearLean: 0,
    lean: 0,
    fovKick: 0,
    landingAt: 0,
    slide: false,
    sprint: false,
    reload: null,
    reloadStage: -1,
    lowAmmo: false,
    office: false,
    perf: false,
    frames: [],
    lastProfile: "",
    lastFrame: 0,
    ribbon: null,
    puddle: false,
    puddleAt: 0,
    chairs: [],
    chairAt: 0,
    cracks: [],
  };

  function style() {
    if ($("sp-juice50-css")) return;
    const el = document.createElement("style");
    el.id = "sp-juice50-css";
    el.textContent = `
      #sp-charge-ring { position:fixed; left:50%; top:50%; width:96px; height:96px;
        margin:-48px 0 0 -48px; pointer-events:none; z-index:8; opacity:0;
        border-radius:50%; background:conic-gradient(var(--sp-charge,#ffd27a) var(--c,0deg), rgba(255,255,255,.08) 0);
        -webkit-mask:radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px));
        mask:radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px));
        filter:drop-shadow(0 0 6px rgba(255,210,122,.5)); transition:opacity .1s; }
      #sp-charge-ring.on { opacity:1; }
      #sp-charge-ring.perfect { filter:drop-shadow(0 0 10px #fff3c4); }
      #sp-charge-ring i { position:absolute; inset:-7px; border:1px solid rgba(255,210,122,.25); border-radius:50%; }

      #sp-perfect-flash { position:fixed; inset:0; pointer-events:none; z-index:15; opacity:0;
        box-shadow:inset 0 0 0 2px #ffd27a, inset 0 0 70px rgba(255,210,122,.55); }
      #sp-perfect-flash.on { animation:spPerfectFlash .2s ease-out both; }
      @keyframes spPerfectFlash { 0% { opacity:0; } 18% { opacity:1; } 100% { opacity:0; } }

      #sp-streak { position:fixed; left:50%; top:24%; transform:translate(-50%,-50%); z-index:14;
        font:900 12px var(--body); letter-spacing:.2em; color:#fff3c4;
        text-shadow:0 0 12px rgba(255,210,122,.7); opacity:0; pointer-events:none; }
      #sp-streak.on { animation:spStreak 1.1s ease-out both; }
      @keyframes spStreak { 0% { opacity:0; transform:translate(-50%,-50%) scale(.7); }
        16% { opacity:1; transform:translate(-50%,-50%) scale(1.06); }
        70% { opacity:1; } 100% { opacity:0; transform:translate(-50%,-60%) scale(1); } }

      #sp-airpull { position:fixed; left:50%; top:57%; transform:translate(-50%,0); z-index:9;
        padding:3px 8px; border:1px solid rgba(255,210,122,.3); background:rgba(16,10,28,.7);
        color:#ffd27a; font:800 11px var(--body); letter-spacing:.16em; opacity:0; pointer-events:none; }
      #sp-airpull.on { opacity:1; }

      #sp-reload-pips { position:fixed; left:50%; bottom:15%; transform:translateX(-50%); z-index:10;
        display:flex; gap:4px; opacity:0; pointer-events:none; }
      #sp-reload-pips.on { opacity:1; }
      #sp-reload-pips i { width:18px; height:2px; background:rgba(255,255,255,.16); }
      #sp-reload-pips i.on { background:#ffd27a; box-shadow:0 0 6px rgba(255,210,122,.7); }

      #sp-offscreen { position:fixed; width:0; height:0; z-index:10; pointer-events:none; opacity:0; }
      #sp-offscreen.on { opacity:1; }
      #sp-offscreen::before { content:""; position:absolute; left:-7px; top:-7px;
        border:7px solid transparent; border-left-color:#ffd27a; filter:drop-shadow(0 0 5px #ffd27a); }

      #sp-hit-shard { position:fixed; left:50%; top:50%; width:34px; height:34px; margin:-17px 0 0 -17px;
        z-index:11; pointer-events:none; opacity:0; }
      #sp-hit-shard.on { animation:spHitShard .22s ease-out both; }
      #sp-hit-shard::before, #sp-hit-shard::after { content:""; position:absolute; left:50%; top:50%; width:1px; height:14px;
        background:#7cf6d2; box-shadow:0 0 7px #7cf6d2; transform-origin:50% 0; }
      #sp-hit-shard::before { transform:translate(-50%,0) rotate(45deg) translateY(4px); }
      #sp-hit-shard::after { transform:translate(-50%,0) rotate(225deg) translateY(4px); }
      @keyframes spHitShard { 0% { opacity:0; transform:scale(.4); } 20% { opacity:1; } 100% { opacity:0; transform:scale(1.5); } }

      #sp-multikill { position:fixed; left:50%; top:30%; transform:translate(-50%,-50%); z-index:13;
        font:900 16px var(--display); letter-spacing:.2em; color:#ffd27a; opacity:0; pointer-events:none;
        text-shadow:0 0 18px rgba(255,120,80,.5); }
      #sp-multikill.on { animation:spMulti 1.5s ease-out both; }
      @keyframes spMulti { 0% { opacity:0; transform:translate(-50%,-50%) scale(.8); }
        14% { opacity:1; transform:translate(-50%,-50%) scale(1.08); } 72% { opacity:1; } 100% { opacity:0; } }

      #sp-speed { position:fixed; inset:0; pointer-events:none; z-index:6; opacity:0; transition:opacity .15s; }
      #sp-speed.on { opacity:1; }
      #sp-speed i { position:absolute; width:2px; height:16vh; background:linear-gradient(transparent,rgba(255,240,220,.5));
        transform:rotate(14deg); filter:blur(.4px); }
      #sp-speed i:nth-child(1) { left:4%; top:30%; } #sp-speed i:nth-child(2) { left:8%; top:52%; }
      #sp-speed i:nth-child(3) { right:5%; top:34%; } #sp-speed i:nth-child(4) { right:9%; top:56%; }

      #sp-ads-edge { position:fixed; inset:0; pointer-events:none; z-index:7; opacity:0; transition:opacity .12s;
        box-shadow:inset 0 0 90px rgba(96,72,190,.28), inset 0 0 24px rgba(80,140,255,.18); }
      #sp-ads-edge.on { opacity:1; }

      #ammo.sp-lowammo { color:#ff8a6a !important; animation:spLowAmmo 1.05s ease-in-out infinite; }
      @keyframes spLowAmmo { 0%,100% { opacity:1; } 50% { opacity:.45; } }

      #bh-team-a.sp-flip, #bh-team-b.sp-flip { animation:spFlip .28s cubic-bezier(.2,1.4,.4,1); }
      @keyframes spFlip { 0% { transform:translateY(-12px) scale(1.2); opacity:.2; } 100% { transform:none; opacity:1; } }

      #sp-alarm { position:fixed; inset:0; pointer-events:none; z-index:9; opacity:0;
        background:radial-gradient(ellipse at 50% 0%, rgba(255,40,40,.36), transparent 65%); }
      #sp-alarm.on { animation:spAlarm .35s steps(2) infinite; }
      @keyframes spAlarm { 0% { opacity:0; } 50% { opacity:1; } 100% { opacity:0; } }

      #sp-potato-grade { position:fixed; inset:0; pointer-events:none; z-index:5; display:none;
        background:radial-gradient(ellipse at center, transparent 55%, rgba(10,6,20,.42) 100%); }
      body.sp-potato-mode #sp-potato-grade { display:block; }
      #sp-potato-grade::after { content:""; position:absolute; inset:0; opacity:.055;
        background-image:repeating-linear-gradient(0deg, #fff 0, #fff 1px, transparent 1px, transparent 3px); }

      #sp-perf { position:fixed; right:12px; bottom:12px; z-index:30; display:none;
        padding:6px 8px; background:rgba(8,5,16,.86); border:1px solid rgba(255,210,122,.3);
        color:#ffd27a; font:700 12px/1.45 monospace; letter-spacing:.04em; pointer-events:none; white-space:pre; }
      #sp-perf.on { display:block; }

      body:not(.sp-playing) #sp-charge-ring, body:not(.sp-playing) #sp-streak,
      body:not(.sp-playing) #sp-airpull, body:not(.sp-playing) #sp-reload-pips,
      body:not(.sp-playing) #sp-offscreen, body:not(.sp-playing) #sp-hit-shard,
      body:not(.sp-playing) #sp-multikill, body:not(.sp-playing) #sp-speed,
      body:not(.sp-playing) #sp-ads-edge, body:not(.sp-playing) #sp-alarm { display:none; }
    `;
    document.head.appendChild(el);
  }

  function node(tag, id, parent) {
    const el = document.createElement(tag);
    if (id) el.id = id;
    (parent || document.body).appendChild(el);
    return el;
  }

  function buildDom() {
    const ring = node("div", "sp-charge-ring");
    ring.innerHTML = "<i></i>";
    node("div", "sp-perfect-flash");
    node("div", "sp-streak");
    node("div", "sp-airpull");
    const pips = node("div", "sp-reload-pips");
    pips.innerHTML = "<i></i><i></i><i></i>";
    node("div", "sp-offscreen");
    node("div", "sp-hit-shard");
    node("div", "sp-multikill");
    const speed = node("div", "sp-speed");
    speed.innerHTML = "<i></i><i></i><i></i><i></i>";
    node("div", "sp-ads-edge");
    node("div", "sp-alarm");
    node("div", "sp-potato-grade");
    node("div", "sp-perf");
  }

  // ---- small presentation helpers ----------------------------------------
  function hex(c) {
    try { return BABYLON.Color3.FromHexString(c); } catch (e) { return new BABYLON.Color3(1, 0.82, 0.48); }
  }

  function rings() {
    const scene = window.__scene;
    if (!scene) return null;
    if (!rings.pool) {
      rings.pool = [];
      for (let i = 0; i < 10; i++) {
        const mesh = BABYLON.MeshBuilder.CreateTorus("spJuiceRing" + i, { diameter: 1, thickness: 0.045, tessellation: 28 }, scene);
        const mat = new BABYLON.StandardMaterial("spJuiceRingMat" + i, scene);
        mat.emissiveColor = hex("#ffd27a");
        mat.disableLighting = true;
        mat.alpha = 0.9;
        mat.freeze();
        mesh.material = mat;
        mesh.rotation.x = Math.PI / 2;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        rings.pool.push({ mesh, mat, t: 0, life: 0, r: 1, y: 0.05 });
      }
    }
    return rings.pool;
  }

  function ringAt(pos, radius, color, life, y) {
    if (!pos) return;
    const pool = rings();
    if (!pool) return;
    const r = pool.find((x) => x.life <= 0) || pool[0];
    r.mesh.position.set(pos.x, y == null ? 0.06 : y, pos.z);
    r.mesh.scaling.setAll(0.5);
    r.mat.emissiveColor = hex(color || "#ffd27a");
    r.mat.alpha = 0.9;
    r.mesh.setEnabled(true);
    r.t = 0;
    r.life = life || 0.45;
    r.r = Math.max(0.4, radius || 1);
    r.y = r.mesh.position.y;
  }

  function craters() {
    const scene = window.__scene;
    if (!scene) return null;
    if (!craters.pool) {
      craters.pool = [];
      for (let i = 0; i < 6; i++) {
        const mesh = BABYLON.MeshBuilder.CreateDisc("spJuiceCrater" + i, { radius: 1, tessellation: 32 }, scene);
        const mat = new BABYLON.StandardMaterial("spJuiceCraterMat" + i, scene);
        mat.diffuseColor = hex("#100c18");
        mat.emissiveColor = hex("#2a2038");
        mat.disableLighting = true;
        mat.alpha = 0.55;
        mat.backFaceCulling = false;
        mat.freeze();
        mesh.material = mat;
        mesh.rotation.x = Math.PI / 2;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        craters.pool.push({ mesh, mat, t: 0, life: 0 });
      }
    }
    return craters.pool;
  }

  function craterAt(pos, radius) {
    if (!pos) return;
    const pool = craters();
    if (!pool) return;
    const c = pool.find((x) => x.life <= 0) || pool[0];
    c.mesh.position.set(pos.x, 0.035, pos.z);
    c.mesh.scaling.setAll(radius || 1.1);
    c.mat.alpha = 0.55;
    c.mesh.setEnabled(true);
    c.t = 0;
    c.life = 4.2;
  }

  function crackTexture() {
    if (crackAt.tex) return crackAt.tex;
    const scene = window.__scene;
    if (!scene) return null;
    const tex = new BABYLON.DynamicTexture("spCrackTex", 64, scene, false);
    tex.hasAlpha = true;
    const g = tex.getContext();
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = "rgba(220,240,255,.9)";
    g.lineWidth = 1.4;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.4;
      g.beginPath();
      g.moveTo(32, 32);
      g.lineTo(32 + Math.cos(a) * (12 + Math.random() * 18), 32 + Math.sin(a) * (12 + Math.random() * 18));
      g.stroke();
    }
    g.strokeStyle = "rgba(180,220,255,.45)";
    g.lineWidth = 0.8;
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      g.beginPath();
      g.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
      g.lineTo(32 + Math.cos(a) * 24, 32 + Math.sin(a) * 24);
      g.stroke();
    }
    tex.update(false);
    crackAt.tex = tex;
    for (const c of state.cracks) c.mat.diffuseTexture = tex;
    return tex;
  }

  function crackAt(pos, normal) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    crackTexture();
    for (let i = 0; i < state.cracks.length; i++) {
      const c = state.cracks[i];
      if (c.life > 0) continue;
      c.life = 3.6;
      c.t = 0;
      c.mesh.position.copyFrom(pos);
      c.mesh.setEnabled(true);
      try {
        const n = normal && normal.lengthSquared() > 0.01 ? normal.normalize() : BABYLON.Axis.Y;
        const q = BABYLON.Quaternion.FromUnitVectorsToRef
          ? BABYLON.Quaternion.FromUnitVectorsToRef(BABYLON.Axis.Z, n, new BABYLON.Quaternion())
          : null;
        if (q) c.mesh.rotationQuaternion = q;
      } catch (e) { /* flat decal is still readable */ }
      return;
    }
  }

  function ensureCracks() {
    const tex = crackTexture();
    while (state.cracks.length < 8) {
      const scene = window.__scene;
      const mesh = BABYLON.MeshBuilder.CreatePlane("spCrack" + state.cracks.length, { size: 0.5 }, scene);
      const mat = new BABYLON.StandardMaterial("spCrackMat" + state.cracks.length, scene);
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
      mat.emissiveColor = hex("#9fc8ff");
      mat.disableLighting = true;
      mat.alpha = 0.75;
      mat.backFaceCulling = false;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      state.cracks.push({ mesh, mat, life: 0, t: 0 });
    }
  }

  // ---- event bus: telekinesis -------------------------------------------
  function onTk(type, d) {
    const audio = window.__audio;
    const pads = window.__gamepads;
    if (type === "chargeTier") {
      if (audio && audio.chargeTier) audio.chargeTier(d.weight, d.tier);
      if (pads && pads.rumble) pads.rumble(d.tier >= 3 ? 0.3 : d.tier === 2 ? 0.2 : 0.12, 55);
      return;
    }
    if (type === "perfect") {
      if (window.__spHitstop) window.__spHitstop(70);
      if (audio && audio.duck) audio.duck(95, 0.04);
      const now = performance.now();
      state.perfectStreak = now - state.perfectAt < 4200 ? state.perfectStreak + 1 : 1;
      state.perfectAt = now;
      state.streakTimer = 1.1;
      const streak = $("sp-streak");
      if (streak) {
        streak.textContent = state.perfectStreak > 1 ? "PERFECT \u00d7" + state.perfectStreak : "PERFECT";
        streak.classList.remove("on");
        void streak.offsetWidth;
        streak.classList.add("on");
      }
      flash();
      if (audio && audio.perfectStreak) audio.perfectStreak(state.perfectStreak);
      if (pads && pads.rumble) pads.rumble(0.26, 70);
      return;
    }
    if (type === "slamImpact") {
      if (window.__spHitstop) window.__spHitstop(90);
      craterAt(d.pos, (d.radius || 3.4) * 0.32);
      ringAt(d.pos, d.radius || 3.4, "#ffd9a0", 0.5, 0.07);
      if (window.__fx && window.__fx.dustPuff) window.__fx.dustPuff(d.pos, 26, 1.2);
      glassSlam(d.pos, d.radius || 3.4);
      return;
    }
    if (type === "catch") {
      ringAt(d.pos, 1.2, "#ffd27a", 0.4, d.pos ? d.pos.y : 1);
      if (audio && audio.tkCatch) audio.tkCatch(d.pos);
      if (pads && pads.rumble) pads.rumble(0.3, 70);
      if (window.__fx && window.__fx.sparks) {
        try { window.__fx.sparks(d.pos, BABYLON.Axis.Y, 10); } catch (e) { /* fx optional */ }
      }
      return;
    }
    if (type === "recall") {
      startRibbon(d.mesh);
      return;
    }
    if (type === "skystep") {
      ringAt(d.pos, 1.15, "#ffd27a", 0.7, d.pos ? d.pos.y - 0.85 : 0.1);
      if (audio && audio.whoosh) audio.whoosh(d.pos);
      return;
    }
    if (type === "chain") {
      if (audio && audio.chainClack) audio.chainClack(d.n, d.at);
      const combo = $("tk-combo");
      if (combo) {
        combo.classList.remove("pop");
        void combo.offsetWidth;
        combo.classList.add("pop");
      }
      if (d.n === 5) alarm();
      return;
    }
    if (type === "whiff") {
      if (audio && audio.tkWhiff) audio.tkWhiff();
      if (window.__fx && window.__fx.dustPuff) {
        const p = window.__player && window.__player.state ? window.__player.state.pos : null;
        if (p) window.__fx.dustPuff(new BABYLON.Vector3(p.x, p.y + 0.9, p.z), 4, 0.25);
      }
      return;
    }
    if (type === "propHit") propSignature(d);
  }

  function flash() {
    const el = $("sp-perfect-flash");
    if (!el) return;
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
    state.flashTimer = 0.22;
  }

  function alarm() {
    const el = $("sp-alarm");
    if (!el) return;
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
    state.alarmTimer = 2.4;
  }

  function glassSlam(pos, radius) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    let broke = false;
    for (const m of scene.meshes) {
      if (!/^glass\./.test(m.name || "") || !m.isEnabled()) continue;
      if (BABYLON.Vector3.Distance(m.position, pos) > radius + 1) continue;
      broke = true;
      if (window.__fx && window.__fx.shardBurst) window.__fx.shardBurst(m.position, "#bfe4ff", 18);
    }
    if (!broke) return;
    if (window.__spSlowmo) window.__spSlowmo(0.5, 0.22);
    flash();
    if (window.__audio && window.__audio.shatter) window.__audio.shatter(pos);
  }

  function propSignature(d) {
    if (!d || !d.at) return;
    const label = String(d.label || "").toLowerCase();
    const fx = window.__fx;
    const audio = window.__audio;
    if (/cooler/.test(label)) {
      if (fx && fx.shardBurst) fx.shardBurst(d.at, "#9fe8ff", 14);
      if (audio) audio.impact("glass", d.at);
      if (d.broke) puddle(d.at);
    } else if (/cabinet|desk|printer/.test(label)) {
      if (fx && fx.shardBurst) fx.shardBurst(d.at, "#d8cdb8", 12);
      if (audio) audio.impact("cardboard", d.at);
    } else if (/plant|leaf/.test(label)) {
      if (fx && fx.shardBurst) fx.shardBurst(d.at, "#3f7a52", 7);
      if (audio) audio.impact("wood", d.at);
    } else if (/screen|board|glass|lightpanel/.test(label)) {
      if (fx && fx.shardBurst) fx.shardBurst(d.at, "#dff3ff", 10);
      if (audio) audio.impact("plastic", d.at);
    } else if (/chair|box|panel|door/.test(label)) {
      if (fx && fx.shardBurst) fx.shardBurst(d.at, "#c9a074", 8);
      if (audio) audio.impact("cardboard", d.at);
    }
  }

  // ---- ribbon ------------------------------------------------------------
  function startRibbon(mesh) {
    if (!mesh) return;
    const scene = window.__scene;
    if (!scene) return;
    if (!state.ribbon) {
      const pts = [];
      for (let i = 0; i < 12; i++) pts.push(new BABYLON.Vector3(0, -50, 0));
      const line = BABYLON.MeshBuilder.CreateLines("spRecallRibbon", { points: pts, updatable: true }, scene);
      line.color = hex("#ffd27a");
      line.alpha = 0.75;
      line.isPickable = false;
      line.setEnabled(false);
      state.ribbon = { line, mesh: null, t: 0 };
    }
    state.ribbon.mesh = mesh;
    state.ribbon.t = 0.55;
    state.ribbon.line.setEnabled(true);
  }

  function updateRibbon(dt) {
    const r = state.ribbon;
    if (!r || r.t <= 0) return;
    r.t -= dt;
    if (r.t <= 0 || !r.mesh || r.mesh.isDisposed()) {
      r.line.setEnabled(false);
      r.mesh = null;
      return;
    }
    const p = window.__player.state.pos;
    const from = new BABYLON.Vector3(p.x, p.y + 1.1, p.z);
    const to = r.mesh.position;
    const pts = [];
    for (let i = 0; i < 12; i++) {
      const k = i / 11;
      const q = BABYLON.Vector3.Lerp(from, to, k);
      q.y += Math.sin(k * Math.PI) * 0.22;
      pts.push(q);
    }
    BABYLON.MeshBuilder.CreateLines("spRecallRibbon", { points: pts, instance: r.line });
    r.line.alpha = Math.min(0.75, r.t * 2);
  }

  // ---- puddle ------------------------------------------------------------
  function puddle(pos) {
    if (state.puddle) return;
    const scene = window.__scene;
    if (!scene) return;
    try {
      const mesh = BABYLON.MeshBuilder.CreateDisc("spPuddle", { radius: 1.35, tessellation: 26 }, scene);
      const mat = new BABYLON.StandardMaterial("spPuddleMat", scene);
      mat.diffuseColor = hex("#2c5968");
      mat.emissiveColor = hex("#123844");
      mat.alpha = 0.55;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mesh.material = mat;
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(pos.x, 0.022, pos.z);
      mesh.isPickable = false;
      state.puddle = true;
      state.puddleAt = state.lastFrame + 6;
      state.puddleDrips = 3;
    } catch (e) { /* decal optional */ }
  }

  // ---- weapon events -----------------------------------------------------
  function onWeapon(type, d) {
    const audio = window.__audio;
    if (type === "shot") {
      const low = d.ammo > 0 && d.ammo <= Math.max(1, Math.ceil(d.mag * 0.25));
      setLowAmmo(low);
      if (low && audio && audio.lowAmmo) audio.lowAmmo();
      return;
    }
    if (type === "reloadStart") {
      state.reload = { t: 0, dur: Math.max(0.2, d.dur || 1), stage: -1 };
      const pips = $("sp-reload-pips");
      if (pips) {
        pips.classList.add("on");
        for (const i of pips.children) i.classList.remove("on");
      }
      if (audio && audio.reloadStage) audio.reloadStage(0);
      return;
    }
    if (type === "reloadEnd") {
      state.reload = null;
      const pips = $("sp-reload-pips");
      if (pips) pips.classList.remove("on");
      setLowAmmo(false);
      return;
    }
    if (type === "reloadCancel") {
      state.reload = null;
      const pips = $("sp-reload-pips");
      if (pips) pips.classList.remove("on");
      if (audio && audio.whoosh) audio.whoosh();
      return;
    }
    if (type === "melee" && d.hit) {
      if (window.__spHitstop) window.__spHitstop(55);
      if (audio && audio.meleeHit) audio.meleeHit();
      if (window.__gamepads && window.__gamepads.rumble) window.__gamepads.rumble(0.3, 60);
    }
  }

  function setLowAmmo(on) {
    if (state.lowAmmo === on) return;
    state.lowAmmo = on;
    const el = $("ammo");
    if (el) el.classList.toggle("sp-lowammo", on);
  }

  // ---- battle wrappers ---------------------------------------------------
  function wrapBattle(battle) {
    if (!battle || battle.__spJuice50) return;
    battle.__spJuice50 = true;
    const orig = battle.playerHit;
    if (typeof orig === "function") {
      battle.playerHit = function () {
        const out = orig.apply(this, arguments);
        if (out && out.killed) onKill();
        return out;
      };
    }
    const combat = window.__combat;
    if (combat && !combat.__spJuice50Shield) {
      combat.__spJuice50Shield = true;
      const sb = combat.shieldBreak;
      if (typeof sb === "function") {
        combat.shieldBreak = function () {
          const out = sb.apply(this, arguments);
          if (window.__audio && window.__audio.shieldTinnitus) window.__audio.shieldTinnitus();
          return out;
        };
      }
    }
  }

  function onKill() {
    const now = performance.now();
    state.kills = now - state.killAt < 2600 ? state.kills + 1 : 1;
    state.killAt = now;
    const shard = $("sp-hit-shard");
    if (shard) {
      shard.classList.remove("on");
      void shard.offsetWidth;
      shard.classList.add("on");
    }
    if (window.__audio && window.__audio.confirm) window.__audio.confirm("elim");
    if (state.kills >= 2) {
      state.multikill = state.kills;
      const el = $("sp-multikill");
      if (el) {
        el.textContent = state.kills === 2 ? "DOUBLE ELIMINATION" : state.kills === 3 ? "TRIPLE ELIMINATION" : "QUAD ELIMINATION";
        el.classList.remove("on");
        void el.offsetWidth;
        el.classList.add("on");
      }
    }
  }

  // ---- blast wrapper: doors, chairs, alarm -------------------------------
  function wrapBlast() {
    if (window.__spBlast && !window.__spBlast.__spJuice50) {
      const orig = window.__spBlast;
      const wrapped = function (pos, radius, damage, force) {
        const out = orig.apply(this, arguments);
        try {
          const arena = window.__arena;
          if (arena && arena.kickDoors) {
            const n = arena.kickDoors(pos, radius || 4);
            if (n && window.__audio && window.__audio.doorSlam) window.__audio.doorSlam(pos);
          }
          chairBump(pos, radius || 4);
        } catch (e) { /* world is optional */ }
        return out;
      };
      wrapped.__spJuice50 = true;
      window.__spBlast = wrapped;
      return true;
    }
    return false;
  }

  function chairBump(pos, radius) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    for (const m of scene.meshes) {
      if (!/^chair\./.test(m.name || "") || !m.isEnabled()) continue;
      if (BABYLON.Vector3.Distance(m.position, pos) > radius + 2) continue;
      if (state.chairs.some((c) => c.mesh === m)) continue;
      state.chairs.push({
        mesh: m, home: m.position.clone(), t: 0,
        vx: (m.position.x - pos.x) * 0.14, vz: (m.position.z - pos.z) * 0.14,
      });
    }
    if (state.chairs.length && window.__audio && window.__audio.chairRoll) window.__audio.chairRoll(pos);
  }

  // ---- wallbang wrapper --------------------------------------------------
  function wrapFx() {
    const fx = window.__fx;
    if (!fx || fx.__spJuice50) return;
    fx.__spJuice50 = true;
    const burst = fx.impactBurst;
    if (typeof burst === "function") {
      fx.impactBurst = function (point, normal, kind) {
        const out = burst.apply(this, arguments);
        if (kind === "wall" || kind === "stone") {
          if (fx.dustPuff) fx.dustPuff(point, 7, 0.55);
          if (window.__audio && window.__audio.wallbang) window.__audio.wallbang(point);
        }
        return out;
      };
    }
  }

  function wrapAudio() {
    const audio = window.__audio;
    if (!audio || audio.__spJuice50) return;
    audio.__spJuice50 = true;
    const whiz = audio.whiz;
    if (typeof whiz === "function") {
      audio.whiz = function () {
        state.nearLean = 0.035;
        return whiz.apply(this, arguments);
      };
    }
  }

  // ---- per-frame ---------------------------------------------------------
  function frame() {
    const scene = window.__scene;
    if (!scene) return;
    const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    state.lastFrame = performance.now() / 1000;
    updateRings(dt);
    updateCraters(dt);
    updateCracks(dt);
    updateRibbon(dt);
    updateChairs(dt);
    updateReload(dt);
    updateCharge();
    updateAirpull();
    updateOffscreen();
    updateLean(dt);
    updateLocomotion(dt);
    updateLanding();
    updateAmbient(dt);
    updatePerf(dt);
    if (state.flashTimer > 0) state.flashTimer -= dt;
    if (state.alarmTimer > 0) {
      state.alarmTimer -= dt;
      if (state.alarmTimer <= 0) {
        const el = $("sp-alarm");
        if (el) el.classList.remove("on");
      }
    }
    if (state.exitTimer > 0) {
      state.exitTimer -= dt;
      flickerExit(dt);
    }
  }

  function updateRings(dt) {
    const pool = rings();
    if (!pool) return;
    for (const r of pool) {
      if (r.life <= 0) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      r.mesh.scaling.setAll(0.5 + k * r.r * 2);
      r.mat.alpha = 0.9 * (1 - k);
      if (k >= 1) {
        r.life = 0;
        r.mesh.setEnabled(false);
      }
    }
  }

  function updateCraters(dt) {
    const pool = craters();
    if (!pool) return;
    for (const c of pool) {
      if (c.life <= 0) continue;
      c.t += dt;
      c.mat.alpha = 0.55 * Math.max(0, 1 - c.t / c.life);
      if (c.t >= c.life) {
        c.life = 0;
        c.mesh.setEnabled(false);
      }
    }
  }

  function updateCracks(dt) {
    if (!crackAt.tex || state.cracks.length === 0) return;
    for (const c of state.cracks) {
      if (c.life <= 0) continue;
      c.t += dt;
      c.mat.alpha = 0.75 * Math.max(0, 1 - c.t / c.life);
      if (c.t >= c.life) {
        c.life = 0;
        c.mesh.setEnabled(false);
      }
    }
  }

  function updateChairs(dt) {
    for (let i = state.chairs.length - 1; i >= 0; i--) {
      const c = state.chairs[i];
      c.t += dt;
      const k = Math.min(1, c.t / 0.7);
      const e = 1 - Math.pow(1 - k, 3);
      c.mesh.position.x = c.home.x + c.vx * e;
      c.mesh.position.z = c.home.z + c.vz * e;
      c.mesh.position.y = c.home.y + Math.sin(k * Math.PI) * 0.02;
      if (c.t > 0.9) {
        c.mesh.position.copyFrom(c.home);
        state.chairs.splice(i, 1);
      }
    }
  }

  function updateCharge() {
    const grab = window.__grab;
    const el = $("sp-charge-ring");
    if (!grab || !el) return;
    const s = grab.state();
    if (!s.held) {
      el.classList.remove("on", "perfect");
      return;
    }
    el.classList.add("on");
    el.classList.toggle("perfect", s.charge >= 0.92);
    el.style.setProperty("--c", Math.round(s.charge * 360) + "deg");
    el.style.setProperty("--sp-charge", s.charge >= 0.92 ? "#fff3c4" : "#ffd27a");
  }

  function updateAirpull() {
    const el = $("sp-airpull");
    if (!el) return;
    const grab = window.__grab;
    const player = window.__player;
    if (!grab || !player) return;
    const s = grab.state();
    const st = player.state;
    el.classList.toggle("on", !s.held && s.flying > 0 && !st.grounded && !(st.down > 0));
  }

  function updateOffscreen() {
    const el = $("sp-offscreen");
    const grab = window.__grab;
    const scene = window.__scene;
    const camera = window.__camera;
    if (!el || !grab || !scene || !camera) return;
    const meshName = grab.state().held;
    if (!meshName) { el.classList.remove("on"); return; }
    const mesh = scene.getMeshByName(meshName);
    if (!mesh) { el.classList.remove("on"); return; }
    const engine = scene.getEngine();
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    let p;
    try {
      p = BABYLON.Vector3.Project(
        mesh.position.clone(), BABYLON.Matrix.Identity(),
        scene.getTransformMatrix(), new BABYLON.Viewport(0, 0, w, h)
      );
    } catch (e) { el.classList.remove("on"); return; }
    const forward = camera.getDirection(BABYLON.Axis.Z);
    const to = mesh.position.subtract(camera.globalPosition);
    const ahead = BABYLON.Vector3.Dot(to, forward) > 0.2;
    if (ahead && p.x > 30 && p.x < w - 30 && p.y > 30 && p.y < h - 30) {
      el.classList.remove("on");
      return;
    }
    const cx = w / 2;
    const cy = h / 2;
    let x = p.x;
    let y = p.y;
    if (!ahead) { x = w - x; y = h - y; }
    x = Math.max(26, Math.min(w - 26, Number.isFinite(x) ? x : cx));
    y = Math.max(26, Math.min(h - 26, Number.isFinite(y) ? y : cy));
    const angle = Math.atan2(y - cy, x - cx);
    el.style.left = x + "px";
    el.style.top = y + "px";
    el.style.transform = "rotate(" + angle + "rad)";
    el.classList.add("on");
  }

  function updateLean(dt) {
    const player = window.__player;
    const camera = window.__camera;
    const grab = window.__grab;
    if (!player || !camera) return;
    const s = grab ? grab.state() : { weight: null };
    let target = 0;
    if (s.held) target += s.weight === "heavy" ? 0.028 : s.weight === "light" ? 0.01 : 0.018;
    if (state.nearLean > 0.001) {
      target += state.nearLean;
      state.nearLean *= Math.exp(-7 * dt);
    }
    state.lean += (target - state.lean) * (1 - Math.exp(-8 * dt));
    camera.rotation.z += state.lean;
    state.fovKick *= Math.exp(-8 * dt);
  }

  function updateLocomotion(dt) {
    const player = window.__player;
    if (!player) return;
    const st = player.state;
    const speedEl = $("sp-speed");
    const adsEl = $("sp-ads-edge");
    const sliding = st.slide > 0 && st.grounded;
    const sprinting = st.grounded && st.speed > 5.4 && !sliding;
    if (speedEl) {
      speedEl.classList.toggle("on", (sprinting || sliding) && !(st.down > 0));
      speedEl.style.opacity = sliding ? "0.85" : "0.5";
    }
    if (sliding && !state.slide) {
      if (window.__audio && window.__audio.whoosh) window.__audio.whoosh();
      state.fovKick = 0.9;
    }
    if (sprinting && !state.sprint) {
      state.fovKick = 0.55;
      if (window.__fx && window.__fx.dustPuff) window.__fx.dustPuff(st.pos, 7, 0.8);
    }
    state.slide = sliding;
    state.sprint = sprinting;
    if (state.fovKick > 0.01) {
      const camera = window.__camera;
      if (camera) camera.fov += state.fovKick;
    }
    if (adsEl) adsEl.classList.toggle("on", !!(player.aim > 0.55) && !(st.down > 0));
    // Heavy carry has audible weight: the step lands lower and louder.
    if (state.heavyStep == null) state.heavyStep = 0;
    if (state.heavyStep > 0) state.heavyStep -= dt;
    if (window.__tkHeavy && st.grounded && st.speed > 1.4) {
      if (state.heavyStep == null || state.heavyStep <= 0) {
        state.heavyStep = 0.36;
        if (window.__audio && window.__audio.effort) window.__audio.effort("land", 0.8);
      }
    }
  }

  function updateLanding() {
    const player = window.__player;
    if (!player) return;
    const st = player.state;
    if (!st.justLanded) return;
    const now = performance.now();
    if (now - state.landingAt < 90) return;
    state.landingAt = now;
    const power = Math.max(0.35, Math.min(1.6, st.landSpeed || 0.4));
    const step = window.__tkStep && now - window.__tkStep.at < 700;
    ringAt(st.pos, step ? 1.4 : 0.5 + power * 0.55, step ? "#ffd27a" : "#cfd6e6", 0.38, 0.035);
    if (step && window.__audio && window.__audio.whoosh) window.__audio.whoosh();
  }

  function updateReload(dt) {
    if (!state.reload) return;
    state.reload.t += dt;
    const k = Math.min(1, state.reload.t / state.reload.dur);
    const pips = $("sp-reload-pips");
    if (!pips) return;
    const stage = k >= 0.85 ? 2 : k >= 0.45 ? 1 : 0;
    if (stage !== state.reload.stage) {
      state.reload.stage = stage;
      for (let i = 0; i < pips.children.length; i++) pips.children[i].classList.toggle("on", i <= stage);
      if (stage > 0 && window.__audio && window.__audio.reloadStage) window.__audio.reloadStage(stage);
    }
  }

  function updateAmbient(dt) {
    const audio = window.__audio;
    const battle = window.__battle;
    if (!audio || !battle || !battle.state) return;
    // battle.state() builds a snapshot; six times a second is plenty for these
    // polls and leaves the frame alone on a weak machine.
    state.ambientT = (state.ambientT || 0) + dt;
    if (state.ambientT < 0.15) return;
    state.ambientT = 0;
    let st;
    try { st = battle.state(); } catch (e) { return; }
    if (!state.office) {
      const scene = window.__scene;
      state.office = !!(scene && scene.meshes.some((m) => /^(cabinet|desk|chair)\./.test(m.name || "")));
    }
    if (audio.officeAmbience) audio.officeAmbience(state.office && !!st.started && !st.seriesOver && !document.hidden);
    const top = Math.max(st.score[0], st.score[1]);
    if (st.started && st.target > 0 && top === st.target - 1 && !state.matchPoint) {
      state.matchPoint = true;
      if (audio.matchPoint) audio.matchPoint();
      exitFlicker();
    }
    if (!st.started || top < st.target - 1) state.matchPoint = false;
    if (st.seriesOver && !state.seriesOver) {
      state.seriesOver = true;
      const lost = st.score[0] < st.score[1];
      if (lost && audio.defeat) audio.defeat();
      if (audio.officeAmbience) audio.officeAmbience(false);
    }
    if (!st.seriesOver) state.seriesOver = false;
    // Respawn: the body rebuilds with a shard swirl instead of popping in.
    if (state.lastDown > 0 && st.down === 0) {
      state.respawned = true;
      const p = window.__player && window.__player.state ? window.__player.state.pos : null;
      if (p) {
        if (window.__fx && window.__fx.shardBurst) window.__fx.shardBurst(p, "#c9a2ff", 18);
        ringAt(p, 1.4, "#c9a2ff", 0.5, 0.06);
        if (window.__gamepads && window.__gamepads.rumble) window.__gamepads.rumble(0.2, 120);
      }
    }
    state.lastDown = st.down;
    updatePuddle();
  }

  function exitFlicker() {
    state.exitTimer = 2.6;
  }

  function flickerExit() {
    const scene = window.__scene;
    if (!scene) return;
    const on = Math.random() > 0.32;
    for (const m of scene.meshes) {
      if (!/^exit\./.test(m.name || "")) continue;
      m.visibility = on ? 1 : 0.25;
    }
    if (state.exitTimer <= 0) {
      for (const m of scene.meshes) if (/^exit\./.test(m.name || "")) m.visibility = 1;
    }
  }

  function updatePuddle() {
    if (!state.puddle || state.puddleAt <= 0 || state.puddleDrips <= 0) return;
    if (state.lastFrame < state.puddleAt) return;
    state.puddleDrips -= 1;
    state.puddleAt = state.lastFrame + 5;
    if (window.__audio && window.__audio.impact) {
      const p = window.__player && window.__player.state ? window.__player.state.pos : null;
      if (p) window.__audio.impact("glass", p);
    }
  }

  // ---- score odometer ----------------------------------------------------
  function watchScores() {
    for (const id of ["bh-team-a", "bh-team-b"]) {
      const el = $(id);
      if (!el || el.__spOdo) continue;
      el.__spOdo = true;
      let last = el.textContent;
      new MutationObserver(() => {
        if (el.textContent === last) return;
        last = el.textContent;
        el.classList.remove("sp-flip");
        void el.offsetWidth;
        el.classList.add("sp-flip");
      }).observe(el, { childList: true, characterData: true, subtree: true });
    }
  }

  // ---- ambient wind papers ----------------------------------------------
  function windPapers() {
    const scene = window.__scene;
    const arena = window.__arena;
    if (!scene || !arena) return;
    if (windPapers.done) return;
    windPapers.done = true;
    const mat = new BABYLON.StandardMaterial("spWindPaperMat", scene);
    mat.diffuseColor = hex("#e8dfc9");
    mat.emissiveColor = hex("#4a4438").scale(0.35);
    mat.backFaceCulling = false;
    mat.freeze();
    const bits = [];
    for (let i = 0; i < 12; i++) {
      const m = BABYLON.MeshBuilder.CreatePlane("spWindPaper" + i, { width: 0.14, height: 0.18 }, scene);
      m.material = mat;
      m.isPickable = false;
      m.position.set((Math.random() - 0.5) * 20, 0.03 + Math.random() * 0.4, (Math.random() - 0.5) * 20);
      m.rotation.x = Math.PI / 2;
      bits.push({ m, x: m.position.x, z: m.position.z, y: m.position.y, spin: Math.random() * 6 });
    }
    scene.onBeforeRenderObservable.add(() => {
      const w = window.__spWind || { t: 0, gust: 0 };
      const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
      for (const b of bits) {
        b.x += (0.18 + w.gust * 0.5) * dt;
        b.z += Math.sin(w.t * 0.7 + b.spin) * 0.12 * dt;
        if (b.x > 22) b.x = -22;
        b.m.position.set(b.x, b.y + Math.sin(w.t + b.spin) * 0.04, b.z);
        b.m.rotation.z = Math.sin(w.t * 1.4 + b.spin) * 0.5;
      }
    });
  }

  // ---- perf HUD ----------------------------------------------------------
  function updatePerf(dt) {
    if (!state.perf) return;
    const el = $("sp-perf");
    if (!el) return;
    state.frames.push(dt * 1000);
    if (state.frames.length > 180) state.frames.shift();
    if (state.frames.length % 30 !== 0) return;
    const sorted = state.frames.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
    const q = window.__quality && window.__quality.state ? window.__quality.state() : null;
    const scene = window.__scene;
    const fps = scene ? scene.getEngine().getFps() : 0;
    const draws = scene ? scene.getActiveMeshes().length : 0;
    el.textContent =
      "PROFILE " + (q ? q.profile.toUpperCase() : "?") + "  " + Math.round(fps) + " FPS\n" +
      "FRAME p95 " + p95.toFixed(1) + "ms\n" +
      "ACTIVE MESHES " + draws + "\n" +
      "SHED " + (q ? q.shed : 0) + "   POST " + (q && q.post ? "ON" : "OFF");
  }

  function profileTick() {
    const q = window.__quality && window.__quality.state ? window.__quality.state() : null;
    const name = q ? q.profile : "";
    if (name === state.lastProfile) return;
    state.lastProfile = name;
    document.body.classList.toggle("sp-potato-mode", name === "potato");
  }

  // ---- boot --------------------------------------------------------------
  function boot() {
    const scene = window.__scene;
    const player = window.__player;
    if (!scene || !player) { setTimeout(boot, 400); return; }
    style();
    buildDom();
    ensureCracks();
    windPapers();
    watchScores();
    wrapBattle(window.__battle);
    wrapBlast();
    wrapFx();
    wrapAudio();
    // Glass reports a hit before it breaks. Draw the crack then, so the
    // shatter that follows lands on something that already looks weak.
    const hitLayer = window.__arena && window.__arena.destruction;
    if (hitLayer && hitLayer.addHitHook && !hitLayer.__spJuice50Crack) {
      hitLayer.__spJuice50Crack = true;
      hitLayer.addHitHook((info) => {
        if (!info || info.kind !== "glass" || info.broke || !info.at) return;
        crackAt(info.at, info.normal || BABYLON.Axis.Y);
      });
    }
    scene.onBeforeRenderObservable.add(frame);
    setInterval(() => {
      wrapBattle(window.__battle);
      wrapBlast();
      wrapFx();
      wrapAudio();
      watchScores();
      profileTick();
      const b = window.__battle;
      if (b && b.playerHit && !b.__spJuice50) b.__spJuice50 = true;
    }, 1500);
    setInterval(profileTick, 1000);
    addEventListener("keydown", (e) => {
      if (e.code !== "F8" || !window.__spGameStarted) return;
      state.perf = !state.perf;
      const el = $("sp-perf");
      if (el) el.classList.toggle("on", state.perf);
    });
    window.__spTkEvent = onTk;
    window.__spWeaponEvent = onWeapon;
    window.__juice50 = {
      features: FEATURES,
      count: FEATURES.length,
      state: () => ({
        perfectStreak: state.perfectStreak,
        kills: state.kills,
        office: state.office,
        perf: state.perf,
        profile: state.lastProfile,
        features: FEATURES.length,
      }),
    };
  }

  window.__spTkEvent = onTk;
  window.__spWeaponEvent = onWeapon;
  window.__juice50 = { features: FEATURES, count: FEATURES.length, ready: false };
  boot();
})();
