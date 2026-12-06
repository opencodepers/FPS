// Juice pass 2: the remaining half of the list. This layer follows the same
// rule as the first one — every effect is driven by a real event or a value the
// sim already owns, and nothing here changes damage, movement or collision.
// It composes with js/juice-pass.js instead of replacing its event handlers.
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const FEATURES = [
    "tk.impact-crease", "tk.double-break", "tk.desk-finisher", "tk.grab-snap",
    "tk.ground-trail", "tk.charge-reticle", "tk.held-label", "tk.slam-aim",
    "combat.last-tracer", "combat.hitmark-shapes", "combat.inspect-sweep",
    "combat.killfeed-factions", "combat.vault-dip", "combat.headshot-ping",
    "combat.low-health-mix", "combat.damage-arc-stack",
    "world.light-flicker", "world.tile-dust", "world.plant-shiver",
    "world.puddle-ripple", "world.door-creak", "world.desk-paper", "world.exit-halo",
    "audio.music-layers", "audio.kill-choir", "audio.radio-bark", "audio.step-blend",
    "audio.replay-sting", "audio.round-win",
    "hud.ammo-sweep", "hud.shard-pulse", "hud.keybind-prompts", "hud.respawn-ring",
    "hud.end-thumbnail", "hud.photo-controls", "hud.personal-best", "hud.summary-strip",
    "hud.killfeed-cap", "hud.score-pulse", "hud.crosshair-charge", "hud.countdown-warning",
    "perf.particle-budget", "perf.paper-caps", "perf.flag-throttle", "perf.audio-voices",
    "perf.ambience-pause", "perf.rain-pause", "perf.adaptive-hysteresis",
    "perf.fx-cull", "perf.soak-harness",
  ];

  const state = {
    lastProfile: "",
    lastScore: 0,
    lastShards: 0,
    lastDown: 0,
    kills: 0,
    killAt: 0,
    propHits: [],
    radio: 0,
    matchPoint: false,
    seriesOver: false,
    lastSeries: false,
    endShot: false,
    photo: false,
    hidden: false,
    music: 0,
    deskT: 0,
    countdown: 0,
    lastCount: 0,
    soak: null,
    frameTimes: [],
    fxAt: 0,
    creakAt: 0,
    personalAt: 0,
    puddleAt: 0,
    arcId: 0,
  };

  function style() {
    if ($("sp-juice50b-css")) return;
    const el = document.createElement("style");
    el.id = "sp-juice50b-css";
    el.textContent = `
      #sp-hold-label { position:fixed; z-index:9; transform:translate(-50%,-100%); pointer-events:none;
        padding:2px 6px; background:rgba(12,8,24,.72); border:1px solid rgba(255,210,122,.28);
        color:#ffe3b0; font:800 11px var(--body); letter-spacing:.12em; opacity:0; white-space:nowrap; }
      #sp-hold-label.on { opacity:1; }
      #sp-slam-tip { position:fixed; left:50%; top:61%; transform:translateX(-50%); z-index:9;
        padding:3px 9px; border:1px solid rgba(255,84,104,.45); color:#ffb0b8;
        background:rgba(42,10,20,.82); font:800 12px var(--body); letter-spacing:.18em; opacity:0; }
      #sp-slam-tip.on { opacity:1; }
      #sp-crease { position:fixed; inset:0; pointer-events:none; z-index:6; opacity:0;
        background:radial-gradient(ellipse at 50% 50%, transparent 60%, rgba(0,0,0,.18)); }
      #sp-break { position:fixed; left:50%; top:34%; transform:translate(-50%,-50%); z-index:13;
        color:#ffd27a; font:900 13px var(--display); letter-spacing:.2em; opacity:0; pointer-events:none; }
      #sp-break.on { animation:spBreak .9s ease-out both; }
      @keyframes spBreak { 0% { opacity:0; transform:translate(-50%,-50%) scale(.8); }
        16% { opacity:1; transform:translate(-50%,-50%) scale(1.05); } 75% { opacity:1; } 100% { opacity:0; } }

      #sp-inspect { position:fixed; inset:0; pointer-events:none; z-index:8; opacity:0; overflow:hidden; }
      #sp-inspect.on { opacity:1; }
      #sp-inspect i { position:absolute; top:-30%; left:-30%; width:22%; height:160%;
        background:linear-gradient(90deg,transparent,rgba(255,240,220,.22),transparent);
        transform:rotate(18deg); animation:spSweep .75s ease-out both; }
      @keyframes spSweep { from { transform:translateX(-20vw) rotate(18deg); } to { transform:translateX(130vw) rotate(18deg); } }

      #sp-arcs { position:fixed; inset:0; pointer-events:none; z-index:8; }
      .sp-arc { position:absolute; left:50%; top:50%; width:2px; height:70px; margin-left:-1px;
        transform-origin:50% 0; background:linear-gradient(to top,rgba(255,84,104,.9),transparent);
        opacity:0; }
      .sp-arc.on { animation:spArc .7s ease-out both; }
      @keyframes spArc { 0% { opacity:0; transform:rotate(var(--a)) translateY(-46px) scaleY(.4); }
        18% { opacity:1; } 100% { opacity:0; transform:rotate(var(--a)) translateY(-58px) scaleY(1); } }

      #sp-hs { position:fixed; left:50%; top:50%; z-index:12; pointer-events:none; opacity:0; }
      #sp-hs.on { animation:spHs .26s ease-out both; }
      @keyframes spHs { 0% { opacity:0; transform:scale(.5) rotate(0deg); } 25% { opacity:1; }
        100% { opacity:0; transform:scale(1.25) rotate(45deg); } }
      #sp-hs i { position:absolute; left:-12px; top:-2px; width:24px; height:4px; background:#ff5468;
        box-shadow:0 0 10px #ff5468; }
      #sp-hs i:nth-child(2) { transform:rotate(90deg); }

      #ammo.sp-sweep { animation:spAmmoSweep .32s ease-out; }
      @keyframes spAmmoSweep { 0% { color:#7cf6d2; transform:translateY(4px); } 100% { transform:none; } }
      #bh-shard-count.sp-pulse { animation:spShardPulse .35s ease-out; color:#7cf6d2; }
      @keyframes spShardPulse { 0% { transform:scale(1.6); } 100% { transform:scale(1); } }

      /* Sits just above the hotbar, not in the middle of the sightline. */
      #sp-kb-hint { position:fixed; left:50%; bottom:92px; transform:translateX(-50%); z-index:9;
        color:rgba(255,241,220,.7); font:800 12px var(--body); letter-spacing:.14em;
        padding:3px 8px; background:rgba(12,8,24,.6); opacity:0; pointer-events:none; }
      #sp-kb-hint.on { opacity:1; }

      #sp-respawn { position:fixed; left:50%; top:50%; width:90px; height:90px; margin:-45px 0 0 -45px;
        z-index:13; pointer-events:none; display:none; }
      #sp-respawn.on { display:block; }
      #sp-respawn i { position:absolute; inset:0; border:2px solid rgba(255,84,104,.25); border-radius:50%; }
      #sp-respawn u { position:absolute; inset:0; border:2px solid #ff5468; border-radius:50%;
        border-left-color:transparent; animation:spRespawn 1s linear infinite; }
      #sp-respawn b { position:absolute; inset:0; display:grid; place-items:center; color:#ffd9df;
        font:900 18px var(--display); letter-spacing:.1em; }
      @keyframes spRespawn { to { transform:rotate(360deg); } }

      #sp-best.has-shot { background-size:cover; background-position:center; }
      #sp-best.has-shot::before { content:""; position:absolute; inset:0; background:rgba(18,10,32,.72); }
      #sp-best > * { position:relative; z-index:1; }
      #sp-summary { display:block; margin-top:8px; color:#cdbfe6; font:700 12px var(--body); letter-spacing:.08em; }
      #sp-summary b { color:#ffd27a; }

      #sp-pb-card { position:fixed; right:18px; top:74px; bottom:auto; z-index:4; min-width:190px;
        padding:9px 11px; background:rgba(18,10,32,.82); border:1px solid rgba(255,210,122,.22);
        color:#cdbfe6; font:700 12px/1.6 var(--body); letter-spacing:.08em; display:none; }
      #sp-pb-card b { display:block; color:#ffd27a; font:900 12px var(--body); letter-spacing:.14em; }
      body.sp-playing #sp-pb-card { display:none; }
      #sp-lobby:not([hidden]) ~ #sp-pb-card, body:has(#sp-lobby:not([hidden])) #sp-pb-card { display:block; }

      #killfeed .kf { border-left-color:rgba(255,255,255,.18); }
      #killfeed .kf.a { border-left-color:#7cf6d2; }
      #killfeed .kf.b { border-left-color:#ff8a6a; }
      #killfeed .kf:nth-last-child(n+6) { display:none; }

      #bh-team-a.sp-pulse, #bh-team-b.sp-pulse { animation:spScorePulse .3s ease-out; }
      #sp-rain.paused i { animation-play-state:paused; }
      body.sp-photo #sp-pb-card { display:none; }
      @keyframes spScorePulse { 0% { color:#7cf6d2; transform:scale(1.2); } 100% { transform:none; } }

      #crosshair.sp-charge { filter:drop-shadow(0 0 5px rgba(255,210,122,.9)) brightness(1.25); }
      #match-phase.sp-warn { animation:spWarn .55s ease-in-out infinite; }
      @keyframes spWarn { 0%,100% { opacity:.85; } 50% { opacity:1; color:#ff8a6a; } }

      #sp-radio { position:fixed; left:50%; bottom:19%; transform:translateX(-50%); z-index:12;
        padding:3px 9px; background:rgba(8,12,18,.82); border:1px solid rgba(124,246,210,.28);
        color:#9ff3dc; font:800 12px var(--body); letter-spacing:.14em; opacity:0; pointer-events:none; }
      #sp-radio.on { animation:spRadio 2s ease-out both; }
      @keyframes spRadio { 0% { opacity:0; } 10%,70% { opacity:1; } 100% { opacity:0; } }

      #sp-photo-hint { position:fixed; right:18px; bottom:18px; z-index:21; display:none;
        color:rgba(255,241,220,.7); font:800 12px var(--body); letter-spacing:.12em; }
      body.sp-photo #sp-photo-hint { display:block; }

      #sp-soak { position:fixed; left:12px; bottom:12px; z-index:30; display:none;
        padding:6px 8px; background:rgba(8,5,16,.9); border:1px solid rgba(124,246,210,.35);
        color:#9ff3dc; font:700 12px/1.4 monospace; white-space:pre; }
      #sp-soak.on { display:block; }

      body:not(.sp-playing) #sp-hold-label, body:not(.sp-playing) #sp-slam-tip,
      body:not(.sp-playing) #sp-break, body:not(.sp-playing) #sp-arcs,
      body:not(.sp-playing) #sp-respawn, body:not(.sp-playing) #sp-kb-hint,
      body:not(.sp-playing) #sp-inspect, body:not(.sp-playing) #sp-hs { display:none; }
    `;
    document.head.appendChild(el);
  }

  function add(tag, id, parent) {
    const el = document.createElement(tag);
    if (id) el.id = id;
    (parent || document.body).appendChild(el);
    return el;
  }

  function buildDom() {
    if ($("sp-hold-label")) return;
    const hold = add("div", "sp-hold-label");
    add("div", "sp-slam-tip").textContent = "LOOK DOWN \u00b7 SLAM";
    add("div", "sp-crease");
    add("div", "sp-break");
    const insp = add("div", "sp-inspect");
    insp.innerHTML = "<i></i>";
    add("div", "sp-arcs");
    const hs = add("div", "sp-hs");
    hs.innerHTML = "<i></i><i></i>";
    add("div", "sp-kb-hint");
    const resp = add("div", "sp-respawn");
    resp.innerHTML = "<i></i><u></u><b></b>";
    const pb = add("div", "sp-pb-card");
    pb.innerHTML = "<b>PERSONAL BEST</b><span></span>";
    add("div", "sp-radio");
    add("div", "sp-photo-hint").textContent = "H HIDE ACTOR \u00b7 [ ] FOV \u00b7 P EXIT";
    const soak = add("div", "sp-soak");
    hold.textContent = "";
  }

  // ---- rings and decals ---------------------------------------------------
  function ringPool() {
    const scene = window.__scene;
    if (!scene) return null;
    if (!ringPool.pool) {
      ringPool.pool = [];
      for (let i = 0; i < 8; i++) {
        const mesh = BABYLON.MeshBuilder.CreateTorus("spJ2Ring" + i, { diameter: 1, thickness: 0.04, tessellation: 24 }, scene);
        const mat = new BABYLON.StandardMaterial("spJ2RingMat" + i, scene);
        mat.emissiveColor = new BABYLON.Color3(1, 0.82, 0.48);
        mat.disableLighting = true;
        mat.alpha = 0.85;
        mesh.material = mat;
        mesh.rotation.x = Math.PI / 2;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        ringPool.pool.push({ mesh, mat, t: 0, life: 0, r: 1 });
      }
    }
    return ringPool.pool;
  }

  function ringAt(pos, radius, color, life, y) {
    const pool = ringPool();
    if (!pool || !pos) return;
    const r = pool.find((x) => x.life <= 0) || pool[0];
    r.mesh.position.set(pos.x, y == null ? 0.05 : y, pos.z);
    r.mesh.scaling.setAll(0.55);
    r.mat.emissiveColor = BABYLON.Color3.FromHexString(color || "#ffd27a");
    r.mat.alpha = 0.85;
    r.mesh.setEnabled(true);
    r.t = 0;
    r.life = life || 0.4;
    r.r = Math.max(0.4, radius || 1);
  }

  function updateRings(dt) {
    const pool = ringPool();
    if (!pool) return;
    for (const r of pool) {
      if (r.life <= 0) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      r.mesh.scaling.setAll(0.55 + k * r.r * 2);
      r.mat.alpha = 0.85 * (1 - k);
      if (k >= 1) { r.life = 0; r.mesh.setEnabled(false); }
    }
  }

  function creases() {
    const scene = window.__scene;
    if (!scene) return null;
    if (!creases.pool) {
      creases.pool = [];
      for (let i = 0; i < 8; i++) {
        const mesh = BABYLON.MeshBuilder.CreateDisc("spJ2Crease" + i, { radius: 0.35, tessellation: 18 }, scene);
        const mat = new BABYLON.StandardMaterial("spJ2CreaseMat" + i, scene);
        mat.diffuseColor = new BABYLON.Color3(0.05, 0.04, 0.06);
        mat.emissiveColor = new BABYLON.Color3(0.12, 0.1, 0.16);
        mat.alpha = 0.65;
        mat.disableLighting = true;
        mat.backFaceCulling = false;
        mesh.material = mat;
        mesh.isPickable = false;
        mesh.setEnabled(false);
        creases.pool.push({ mesh, mat, t: 0, life: 0 });
      }
    }
    return creases.pool;
  }

  function creaseAt(pos) {
    const pool = creases();
    if (!pool || !pos) return;
    const c = pool.find((x) => x.life <= 0) || pool[0];
    c.mesh.position.set(pos.x, pos.y, pos.z);
    c.mesh.lookAt(pos.add(new BABYLON.Vector3(0, 1, 0)));
    c.mesh.setEnabled(true);
    c.t = 0;
    c.life = 5;
  }

  function updateCreases(dt) {
    const pool = creases();
    if (!pool) return;
    for (const c of pool) {
      if (c.life <= 0) continue;
      c.t += dt;
      c.mat.alpha = 0.65 * Math.max(0, 1 - c.t / c.life);
      if (c.t >= c.life) { c.life = 0; c.mesh.setEnabled(false); }
    }
  }

  // ---- TK ----------------------------------------------------------------
  function onTk(type, d) {
    const audio = window.__audio;
    const pads = window.__gamepads;
    if (type === "propHit") {
      if (d.at) creaseAt(d.at);
      if (audio && d.kind) audio.propThump(d.kind, d.at);
      lowEndLight(d.at);
      plantShiver(d.at);
      if (/desk|cabinet/.test(String(d.label || ""))) deskPapers(d.at, d.broke);
      const now = performance.now();
      state.propHits = state.propHits.filter((t) => now - t < 340);
      state.propHits.push(now);
      if (state.propHits.length === 2) doubleBreak();
      if (/cooler/.test(String(d.label || ""))) puddleRipple(d.at);
      return;
    }
    if (type === "slamImpact") {
      deskFinisher(d.pos, d.radius || 3.4);
      lowEndLight(d.pos);
      plantShiver(d.pos);
      return;
    }
    if (type === "grab") {
      ringAt(d.pos, 0.9, "#ffd27a", 0.3, d.pos ? d.pos.y : 1);
      if (pads && pads.rumble) pads.rumble(0.18, 50);
      return;
    }
    if (type === "skim") {
      if (window.__fx && window.__fx.dustPuff) window.__fx.dustPuff(d.pos, Math.round(3 + d.speed * 0.2), 0.6);
      ringAt(d.pos, 0.5, "#cfd6e6", 0.25, 0.04);
    }
  }

  function doubleBreak() {
    const el = $("sp-break");
    if (!el) return;
    el.textContent = "DOUBLE BREAK";
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
    if (window.__audio && window.__audio.chainClack) window.__audio.chainClack(4, null);
  }

  function deskFinisher(pos, radius) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    const desks = [];
    for (const m of scene.meshes) {
      if (!/^desk\./.test(m.name || "") || !m.isEnabled()) continue;
      if (BABYLON.Vector3.Distance(m.position, pos) < (radius || 3.4) + 2) desks.push(m);
    }
    if (desks.length < 2) return;
    const b = window.__battle;
    if (b && b.explode) b.explode(pos, 4.8, 72, 7);
    if (window.__fx && window.__fx.explosion) window.__fx.explosion(pos);
    if (window.__audio && window.__audio.explosion) window.__audio.explosion(pos);
    const el = $("sp-break");
    if (el) {
      el.textContent = "OFFICE CLEARED";
      el.classList.remove("on");
      void el.offsetWidth;
      el.classList.add("on");
    }
  }

  // ---- combat ------------------------------------------------------------
  function onWeapon(type, d) {
    const audio = window.__audio;
    if (type === "hitmark") {
      if (d.head || d.kill) headStar(d);
      if (d.kill) {
        const now = performance.now();
        state.kills = now - state.killAt < 2800 ? state.kills + 1 : 1;
        state.killAt = now;
        if (state.kills === 3 && audio && audio.killChoir) audio.killChoir(3);
      }
      return;
    }
    if (type === "refill") {
      const el = $("ammo");
      if (el) {
        el.classList.remove("sp-sweep");
        void el.offsetWidth;
        el.classList.add("sp-sweep");
      }
      return;
    }
    if (type === "inspectStart") {
      const el = $("sp-inspect");
      if (el) {
        el.classList.remove("on");
        void el.offsetWidth;
        el.classList.add("on");
      }
      if (audio && audio.switchTo) audio.switchTo();
    }
  }

  function headStar(d) {
    const el = $("sp-hs");
    if (!el) return;
    el.style.color = d.kill ? "#ffd27a" : "#ff5468";
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
    if (!d.kill && window.__audio && window.__audio.confirm) window.__audio.confirm("crit");
  }

  function stackArc(angle, amount) {
    const host = $("sp-arcs");
    if (!host) return;
    const el = document.createElement("i");
    el.className = "sp-arc";
    el.style.setProperty("--a", (Number(angle) || 0).toFixed(3) + "rad");
    el.style.opacity = Math.min(1, 0.5 + (Number(amount) || 0) / 60);
    el.style.height = (46 + Math.min(34, (Number(amount) || 0) * 0.9)) + "px";
    host.appendChild(el);
    void el.offsetWidth;
    el.classList.add("on");
    setTimeout(() => el.remove(), 750);
  }

  // ---- world -------------------------------------------------------------
  function lowEndLight(pos) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    if (!lowEndLight.base) lowEndLight.base = scene.lights.map((l) => l.intensity);
    let best = null;
    let bestD = 8;
    for (const l of scene.lights) {
      if (!l.position) continue;
      const d = BABYLON.Vector3.Distance(l.position, pos);
      if (d < bestD) { bestD = d; best = l; }
    }
    if (!best) return;
    const i = scene.lights.indexOf(best);
    const base = lowEndLight.base[i];
    best.intensity = base * 0.35;
    setTimeout(() => { if (scene.lights[i] === best) best.intensity = base; }, 90);
  }

  function plantShiver(pos) {
    const scene = window.__scene;
    if (!scene || !pos) return;
    for (const m of scene.meshes) {
      if (!/^plantleaf\./.test(m.name || "") || !m.isEnabled()) continue;
      if (BABYLON.Vector3.Distance(m.position, pos) > 6) continue;
      const s = m.scaling.clone();
      const t = performance.now();
      const obs = scene.onBeforeRenderObservable.add(() => {
        const k = (performance.now() - t) / 500;
        if (k >= 1 || m.isDisposed()) {
          scene.onBeforeRenderObservable.remove(obs);
          if (!m.isDisposed()) m.scaling.copyFrom(s);
          return;
        }
        const w = Math.sin(k * Math.PI * 8) * 0.05 * (1 - k);
        m.scaling.set(s.x + w, s.y - w * 0.5, s.z + w);
      });
    }
  }

  function puddleRipple(pos) {
    if (!pos) return;
    state.ripple = { pos: pos.clone(), t: 0 };
  }

  function deskPapers(pos, broke) {
    if (!broke || !pos) return;
    if (window.__fx && window.__fx.shardBurst) window.__fx.shardBurst(pos, "#e6dcc3", 7);
    if (window.__audio && window.__audio.impact) window.__audio.impact("cardboard", pos);
  }

  function doorCreak() {
    const scene = window.__scene;
    const player = window.__player;
    if (!scene || !player || !scene.transformNodes) return;
    const now = performance.now();
    if (now - state.creakAt < 1200) return;
    const p = player.state.pos;
    for (const t of scene.transformNodes) {
      if (!/^door\.hinge\./.test(t.name || "")) continue;
      if (Math.hypot(t.position.x - p.x, t.position.z - p.z) > 2.6) continue;
      const angle = t.rotationQuaternion ? t.rotationQuaternion.toEulerAngles().y : t.rotation.y;
      const last = doorCreak.last && doorCreak.last[t.name];
      if (last == null) { doorCreak.last = doorCreak.last || {}; doorCreak.last[t.name] = angle; continue; }
      if (Math.abs(angle - last) < 0.004) continue;
      doorCreak.last[t.name] = angle;
      state.creakAt = now;
      if (window.__audio && window.__audio.doorCreak) window.__audio.doorCreak(t.position);
      break;
    }
  }

  function exitHalo() {
    const scene = window.__scene;
    if (!scene) return;
    for (const m of scene.meshes) {
      if (!/^exit\./.test(m.name || "")) continue;
      if (!exitHalo.light) {
        exitHalo.light = new BABYLON.PointLight("spExitHalo", m.position.clone(), scene);
        exitHalo.light.diffuse = BABYLON.Color3.FromHexString("#ff6a5a");
        exitHalo.light.intensity = 0;
        exitHalo.light.range = 4;
      }
      exitHalo.light.position.copyFrom(m.position);
      exitHalo.light.intensity = 1.4;
      setTimeout(() => { if (exitHalo.light) exitHalo.light.intensity = 0; }, 2800);
      return;
    }
  }

  // ---- HUD ---------------------------------------------------------------
  function updateHeldLabel() {
    const grab = window.__grab;
    const el = $("sp-hold-label");
    const scene = window.__scene;
    const camera = window.__camera;
    if (!grab || !el || !scene || !camera) return;
    const s = grab.state();
    if (!s.held) { el.classList.remove("on"); return; }
    const mesh = scene.getMeshByName(s.held);
    if (!mesh) { el.classList.remove("on"); return; }
    const engine = scene.getEngine();
    const p = BABYLON.Vector3.Project(
      mesh.position.clone(), BABYLON.Matrix.Identity(), scene.getTransformMatrix(),
      new BABYLON.Viewport(0, 0, engine.getRenderWidth(), engine.getRenderHeight())
    );
    el.textContent = (s.weight || "PROP").toUpperCase() + " \u00b7 " + Math.round((s.charge || 0) * 100) + "%";
    el.style.left = p.x + "px";
    el.style.top = (p.y - 26) + "px";
    el.classList.add("on");
  }

  function updateSlamTip() {
    const grab = window.__grab;
    const el = $("sp-slam-tip");
    const camera = window.__camera;
    if (!grab || !el || !camera) return;
    const s = grab.state();
    const down = camera.getDirection(BABYLON.Axis.Z).y < -0.45;
    el.classList.toggle("on", !!s.held && s.charge > 0.3 && down);
  }

  function updateChargeHud() {
    const grab = window.__grab;
    const cross = $("crosshair");
    if (!grab || !cross) return;
    const s = grab.state();
    cross.classList.toggle("sp-charge", !!s.held && s.charge >= 0.92);
  }

  function watchCounters() {
    const shard = $("bh-shard-count");
    if (shard && !shard.__spJ2) {
      shard.__spJ2 = true;
      let last = shard.textContent;
      new MutationObserver(() => {
        if (shard.textContent === last) return;
        last = shard.textContent;
        shard.classList.remove("sp-pulse");
        void shard.offsetWidth;
        shard.classList.add("sp-pulse");
      }).observe(shard, { childList: true, characterData: true, subtree: true });
    }
    for (const id of ["bh-team-a", "bh-team-b"]) {
      const el = $(id);
      if (!el || el.__spJ2) continue;
      el.__spJ2 = true;
      let last = el.textContent;
      new MutationObserver(() => {
        if (el.textContent === last) return;
        last = el.textContent;
        el.classList.remove("sp-pulse");
        void el.offsetWidth;
        el.classList.add("sp-pulse");
      }).observe(el, { childList: true, characterData: true, subtree: true });
    }
  }

  function updateKeybinds() {
    const el = $("tk-touch");
    const hint = $("sp-kb-hint");
    if (!el || !window.__keys) return;
    const code = window.__keys.codes("grab")[0];
    const label = code ? window.__keys.label(code) : "R";
    if (el.textContent !== label + " GRAB") el.textContent = label + " GRAB";
    if (hint) {
      hint.textContent = label + " GRAB \u00b7 " + (window.__keys.label(window.__keys.codes("interact")[0] || "KeyE")) + " DROP";
      hint.classList.add("on");
    }
  }

  function updateMantle(dt) {
    const player = window.__player;
    const camera = window.__camera;
    if (!player || !camera) return;
    const m = player.state.mantle || 0;
    if (m > 0 && !(state.mantlePrev > 0)) {
      state.dip = 0.07;
      if (window.__audio && window.__audio.effort) window.__audio.effort("land", 0.45);
    }
    state.mantlePrev = m;
    state.dip *= Math.exp(-9 * dt);
    if (state.dip > 0.001) camera.position.y -= state.dip;
  }

  function updateRespawn() {
    const player = window.__player;
    const el = $("sp-respawn");
    if (!player || !el) return;
    const down = player.state.down || 0;
    el.classList.toggle("on", down > 0);
    if (down > 0) {
      const b = el.querySelector("b");
      if (b) b.textContent = String(Math.max(1, Math.ceil(down)));
    }
  }

  function updatePhoto() {
    const photo = document.body.classList.contains("sp-photo");
    if (photo === state.photo) return;
    state.photo = photo;
    const scene = window.__scene;
    if (!scene) return;
    for (const m of scene.meshes) {
      if (m.name === "mannequin" || (m.parent && m.parent.name === "mannequin")) {
        if (photo) {
          state.photoMeshes = state.photoMeshes || new Map();
          state.photoMeshes.set(m, m.isEnabled());
          m.setEnabled(false);
        } else if (state.photoMeshes) {
          m.setEnabled(state.photoMeshes.get(m) !== false);
        }
      }
    }
    if (!photo) state.photoMeshes = null;
  }

  function personalBest() {
    const el = $("sp-pb-card");
    if (!el || !window.__tkStats) return;
    const line = window.__tkStats.line();
    if (!line) return;
    const span = el.querySelector("span");
    const best = line.bestPower ? Math.round(line.bestPower * 100) + "%" : "\u2014";
    if (span) span.textContent = "THROW " + best + " \u00b7 CHAIN " + (line.chainBest || 0) + " \u00b7 GALLERY " + (line.galleryBest || 0);
  }

  function summaryStrip() {
    const box = $("sp-best");
    if (!box || box.querySelector("#sp-summary")) return;
    const el = document.createElement("span");
    el.id = "sp-summary";
    el.innerHTML = "SCORE <b>" + (window.__battle && window.__battle.state ? window.__battle.state().score.join("\u2013") : "\u2014") + "</b>";
    box.appendChild(el);
  }

  function endThumbnail() {
    if (state.endShot) return;
    const box = $("sp-best");
    if (!box) return;
    try {
      // The engine runs without preserveDrawingBuffer, so a WebGL readback is
      // empty by design. Draw a real 2D result card instead of shipping a black
      // rectangle: the score, the winner and the arena colour are all data the
      // UI already owns.
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 180;
      const g = c.getContext("2d");
      const grad = g.createLinearGradient(0, 0, 320, 180);
      grad.addColorStop(0, "#241633");
      grad.addColorStop(1, "#0b0712");
      g.fillStyle = grad;
      g.fillRect(0, 0, 320, 180);
      g.strokeStyle = "rgba(255,210,122,.35)";
      g.lineWidth = 2;
      g.strokeRect(10, 10, 300, 160);
      const b = window.__battle && window.__battle.state ? window.__battle.state() : null;
      const score = b && b.score ? b.score : [0, 0];
      g.fillStyle = "#ffd27a";
      g.font = "900 26px Namaku, Georgia, serif";
      g.textAlign = "center";
      g.fillText(score[0] + "  \u2013  " + score[1], 160, 88);
      g.fillStyle = "#cdbfe6";
      g.font = "700 11px Outfit, 'Segoe UI', sans-serif";
      g.fillText(score[0] >= score[1] ? "SERIES WON" : "SERIES LOST", 160, 112);
      g.fillStyle = "rgba(255,241,220,.5)";
      g.font = "700 10px Outfit, 'Segoe UI', sans-serif";
      g.fillText("SHATTER SLING", 160, 148);
      box.style.backgroundImage = "url(" + c.toDataURL("image/png") + ")";
      box.classList.add("has-shot");
      state.endShot = true;
    } catch (e) { /* the result card is decoration, never break the end screen */ }
  }

  function radioBark(text) {
    const audio = window.__audio;
    const el = $("sp-radio");
    if (audio && audio.radioBark) audio.radioBark();
    if (!el) return;
    el.textContent = text;
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
  }

  function updateCountdown() {
    const flow = window.__matchflow;
    const el = $("match-phase");
    if (!flow || !flow.state || !el) return;
    const st = flow.state();
    const n = st.phase === "countdown" ? st.countdown : 0;
    el.classList.toggle("sp-warn", n > 0 && n <= 3);
    if (n > 0 && n !== state.lastCount) {
      state.lastCount = n;
      if (window.__audio && window.__audio.confirm) window.__audio.confirm("normal");
    }
    if (n === 0) state.lastCount = 0;
  }

  // ---- audio / perf ------------------------------------------------------
  function updateMusic(battleState) {
    const audio = window.__audio;
    if (!audio || !audio.musicIntensity || !battleState) return;
    const margin = (battleState.score[0] - battleState.score[1]) / Math.max(1, battleState.target || 10);
    if (Math.abs(margin - state.music) < 0.12) return;
    state.music = margin;
    audio.musicIntensity(margin);
  }

  function wrapParticles() {
    const fx = window.__fx;
    if (!fx || fx.__spJ2Budget) return;
    fx.__spJ2Budget = true;
    const factor = () => {
      const q = window.__quality && window.__quality.state ? window.__quality.state() : null;
      return q && q.profile === "potato" ? 0.45 : q && q.profile === "low" ? 0.65 : 1;
    };
    const dust = fx.dustPuff;
    if (dust) fx.dustPuff = function (p, n, power) {
      return dust(p, Math.max(1, Math.round((n || 6) * factor())), power);
    };
    const shard = fx.shardBurst;
    if (shard) fx.shardBurst = function (p, hex, n) {
      return shard(p, hex, Math.max(4, Math.round((n || 24) * factor())));
    };
  }

  function cullFx() {
    const scene = window.__scene;
    const camera = window.__camera;
    if (!scene || !camera) return;
    const now = performance.now();
    if (now - state.fxAt < 450) return;
    state.fxAt = now;
    const p = camera.globalPosition;
    for (const m of scene.meshes) {
      if (!/^(spPaper|spShock)/.test(m.name || "")) continue;
      if (!m.isEnabled()) continue;
      if (BABYLON.Vector3.Distance(m.position, p) > 28) m.setEnabled(false);
    }
  }

  function updateHidden() {
    const hidden = !!document.hidden;
    if (hidden === state.hidden) return;
    state.hidden = hidden;
    const rain = $("sp-rain");
    if (rain) rain.classList.toggle("paused", hidden);
    if (window.__audio && window.__audio.officeAmbience) window.__audio.officeAmbience(!hidden);
  }

  function soak(dt) {
    if (!state.soak) return;
    state.frames = (state.frames || 0) + 1;
    state.soak.samples.push(dt * 1000);
    if (performance.now() < state.soak.until) return;
    const arr = state.soak.samples.slice().sort((a, b) => a - b);
    const p = (q) => arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] || 0;
    const out = {
      seconds: +((state.soak.until - state.soak.start) / 1000).toFixed(1),
      frames: arr.length,
      p50: +p(0.5).toFixed(2),
      p95: +p(0.95).toFixed(2),
      p99: +p(0.99).toFixed(2),
      max: +(arr[arr.length - 1] || 0).toFixed(2),
    };
    state.soak = null;
    window.__juice50b.soak = out;
    const el = $("sp-soak");
    if (el) {
      el.textContent = "SOAK " + out.seconds + "s  p95 " + out.p95 + "ms  max " + out.max + "ms";
      el.classList.add("on");
    }
    if (window.console) console.log("SP SOAK", out);
  }

  function startSoak() {
    state.soak = { start: performance.now(), until: performance.now() + 20000, samples: [] };
    const el = $("sp-soak");
    if (el) { el.textContent = "SOAK SAMPLING 20s"; el.classList.add("on"); }
  }

  // ---- frame -------------------------------------------------------------
  function frame() {
    const scene = window.__scene;
    if (!scene) return;
    const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    updateRings(dt);
    updateCreases(dt);
    updateHeldLabel();
    updateSlamTip();
    updateChargeHud();
    updateRespawn();
    updateMantle(dt);
    updatePhoto();
    updateCountdown();
    updateKeybinds();
    updateHidden();
    cullFx();
    soak(dt);
    doorCreak();
    if (state.ripple) {
      state.ripple.t += dt;
      if (state.ripple.t > 0.55) {
        state.ripple.t = 0;
        ringAt(state.ripple.pos, 0.6, "#9fe8ff", 0.5, 0.03);
        state.ripple.life = (state.ripple.life || 0) + 1;
        if (state.ripple.life > 4) state.ripple = null;
      }
    }
    const b = window.__battle;
    if (b && b.state) {
      let st;
      try { st = b.state(); } catch (e) { return; }
      updateMusic(st);
      const low = st.hp > 0 && st.hp <= 24 && !st.seriesOver;
      if (low !== state.lowHealth) {
        state.lowHealth = low;
        // Muffle the effects bus instead of adding another warning sound;
        // combat.js already owns the visual warning and the heartbeat.
        if (window.__audio && window.__audio.lowHealthMix) window.__audio.lowHealthMix(low);
      }
      const top = Math.max(st.score[0], st.score[1]);
      if (st.started && st.target > 0 && top === st.target - 1 && !state.matchPoint) {
        state.matchPoint = true;
        radioBark("MATCH POINT \u00b7 HOLD THE LINE");
        exitHalo();
      }
      if (!st.started || top < st.target - 1) state.matchPoint = false;
      if (st.seriesOver && !state.seriesOver) {
        state.seriesOver = true;
        endThumbnail();
        summaryStrip();
        if (st.score[0] > st.score[1] && window.__audio && window.__audio.roundWin) window.__audio.roundWin();
      }
      if (!st.seriesOver) { state.seriesOver = false; state.endShot = false; }
      if (st.shards > state.lastShards) {
        const s = $("bh-shard-count");
        if (s) { s.classList.remove("sp-pulse"); void s.offsetWidth; s.classList.add("sp-pulse"); }
      }
      state.lastShards = st.shards;
    }
  }

  // The first pass installs its buses from its own retry boot, which can land
  // after this file loads. Keep a relay in front and re-front it if the other
  // layer replaces the bus, so both layers always receive the event.
  let prevTk = null;
  let prevWeapon = null;
  function tkRelay(type, data) {
    if (prevTk) { try { prevTk(type, data); } catch (e) { /* presentation */ } }
    onTk(type, data || {});
  }
  function weaponRelay(type, data) {
    if (prevWeapon) { try { prevWeapon(type, data); } catch (e) { /* presentation */ } }
    onWeapon(type, data || {});
  }
  function installBuses() {
    if (window.__spTkEvent && window.__spTkEvent !== tkRelay) {
      prevTk = window.__spTkEvent;
      window.__spTkEvent = tkRelay;
    } else if (!window.__spTkEvent) {
      window.__spTkEvent = tkRelay;
    }
    if (window.__spWeaponEvent && window.__spWeaponEvent !== weaponRelay) {
      prevWeapon = window.__spWeaponEvent;
      window.__spWeaponEvent = weaponRelay;
    } else if (!window.__spWeaponEvent) {
      window.__spWeaponEvent = weaponRelay;
    }
  }

  function boot() {
    const scene = window.__scene;
    if (!scene || !window.__player) { setTimeout(boot, 400); return; }
    style();
    buildDom();
    watchCounters();
    wrapParticles();
    installBuses();
    // Damage arcs stack instead of replacing one another.
    const juice = window.__juice;
    if (juice && !juice.__spJ2) {
      juice.__spJ2 = true;
      const hurt = juice.hurt;
      juice.hurt = function (angle, amount) {
        stackArc(angle, amount);
        return hurt.apply(this, arguments);
      };
    }
    scene.onBeforeRenderObservable.add(frame);
    addEventListener("keydown", (e) => {
      if (e.code === "F9" && window.__audio && window.__audio.replaySting) window.__audio.replaySting();
      if (e.code === "F10" && window.__spGameStarted) { e.preventDefault(); startSoak(); }
      if (!document.body.classList.contains("sp-photo")) return;
      if (e.code === "KeyH") {
        const player = window.__player;
        if (player && player.state) {
          const scene2 = window.__scene;
          for (const m of scene2.meshes) {
            if (m.name === "mannequin" || (m.parent && m.parent.name === "mannequin")) {
              m.setEnabled(!m.isEnabled());
            }
          }
        }
      }
      if ((e.code === "BracketLeft" || e.code === "BracketRight") && window.__player && window.__player.setFov) {
        const cur = window.__player.getFov ? window.__player.getFov() : 74;
        window.__player.setFov(cur + (e.code === "BracketRight" ? 2 : -2));
      }
    });
    addEventListener("visibilitychange", updateHidden);
    installBuses();
    setInterval(() => {
      installBuses();
      personalBest();
      watchCounters();
      wrapParticles();
    }, 700);
    window.__juice50b = {
      features: FEATURES,
      count: FEATURES.length,
      soak: null,
      state: () => ({
        count: FEATURES.length,
        matchPoint: state.matchPoint,
        seriesOver: state.seriesOver,
        hidden: state.hidden,
        photo: state.photo,
        soak: state.soak ? "running" : (window.__juice50b && window.__juice50b.soak) || null,
      }),
      startSoak,
    };
  }

  style();
  buildDom();
  installBuses();
  window.__juice50b = { features: FEATURES, count: FEATURES.length, ready: false, startSoak };
  boot();
})();
