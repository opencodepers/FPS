// World juice: the small environmental tells that make a room feel occupied.
// Dust in the light, rain on the island, birds that scatter, lights that
// stutter, a cooler that geysers, floor shockwaves and slide dust. Everything
// is procedural and guarded so it never breaks a headless run.
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const ISLAND = /island|resort|shore/i;

  function style() {
    if ($("sp-world-css")) return;
    const s = document.createElement("style");
    s.id = "sp-world-css";
    s.textContent = `
      #sp-rain { position:fixed; inset:0; pointer-events:none; z-index:3; opacity:0;
        transition:opacity 1.2s; overflow:hidden; }
      #sp-rain.on { opacity:.55; }
      #sp-rain i { position:absolute; top:-12vh; width:1px; height:14vh;
        background:linear-gradient(to bottom,transparent,rgba(200,225,255,.7));
        animation:spRain linear infinite; }
      @keyframes spRain { to { transform:translateY(125vh); } }
      #sp-map-ping { position:absolute; width:10px; height:10px; margin:-5px 0 0 -5px;
        border:1px solid var(--sun); border-radius:50%; pointer-events:none;
        animation:spMapPing .8s ease-out both; }
      @keyframes spMapPing { from { transform:scale(.4); opacity:1; } to { transform:scale(2.8); opacity:0; } }
    `;
    document.head.appendChild(s);
  }

  function moteTexture(scene) {
    const t = new BABYLON.DynamicTexture("spMote", { width: 32, height: 32 }, scene, false);
    const c = t.getContext();
    const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "rgba(255,244,220,1)");
    g.addColorStop(1, "rgba(255,244,220,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    t.update();
    return t;
  }

  function boot() {
    const scene = window.__scene;
    const player = window.__player;
    const arena = window.__arena;
    const battle = window.__battle;
    if (!scene || !player || !battle) { setTimeout(boot, 500); return; }
    style();

    // ---- dust motes -------------------------------------------------------
    try {
      const motes = new BABYLON.ParticleSystem("spMotes", 220, scene);
      motes.particleTexture = moteTexture(scene);
      motes.emitter = new BABYLON.Vector3(0, 3.2, 0);
      motes.minEmitBox = new BABYLON.Vector3(-22, -2, -22);
      motes.maxEmitBox = new BABYLON.Vector3(22, 6, 22);
      motes.color1 = new BABYLON.Color4(1, 0.94, 0.8, 0.5);
      motes.color2 = new BABYLON.Color4(1, 0.88, 0.7, 0.32);
      motes.minSize = 0.01;
      motes.maxSize = 0.035;
      motes.minLifeTime = 3;
      motes.maxLifeTime = 7;
      motes.emitRate = 30;
      motes.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
      motes.gravity = new BABYLON.Vector3(0.02, 0.01, 0.03);
      motes.minEmitPower = 0.02;
      motes.maxEmitPower = 0.08;
      motes.updateSpeed = 0.01;
      motes.start();
    } catch (e) { /* particle support */ }

    // ---- rain on the island ----------------------------------------------
    const rain = document.createElement("div");
    rain.id = "sp-rain";
    // The drops are DOM nodes, so this is a real main-thread budget. LOW pays
    // for a hint of weather, not the full curtain.
    const q = window.__quality && window.__quality.state ? window.__quality.state() : null;
    const drops = q && q.profile === "potato" ? 14 : q && q.profile === "low" ? 24 : 70;
    for (let i = 0; i < drops; i++) {
      const d = document.createElement("i");
      d.style.left = (Math.random() * 100).toFixed(2) + "%";
      d.style.animationDuration = (0.45 + Math.random() * 0.5).toFixed(2) + "s";
      d.style.animationDelay = (-Math.random() * 2).toFixed(2) + "s";
      d.style.opacity = (0.3 + Math.random() * 0.7).toFixed(2);
      rain.appendChild(d);
    }
    document.body.appendChild(rain);
    let island = false;
    const zone = $("minimap-zone");
    const readZone = () => {
      island = !!(zone && ISLAND.test(zone.textContent || ""));
      rain.classList.toggle("on", island);
      if (island) {
        scene.clearColor = BABYLON.Color4.FromHexString("#3d4a57ff");
        if (scene.fogColor) scene.fogColor = BABYLON.Color3.FromHexString("#6a7a88");
      }
    };
    readZone();
    setInterval(readZone, 2500);

    // ---- birds -----------------------------------------------------------
    const birds = [];
    if (arena && !island) {
      for (let i = 0; i < 5; i++) {
        const b = BABYLON.MeshBuilder.CreateBox("spBird" + i, { width: 0.16, height: 0.06, depth: 0.3 }, scene);
        b.material = new BABYLON.StandardMaterial("spBirdMat", scene);
        b.material.diffuseColor = BABYLON.Color3.FromHexString("#2a2735");
        b.isPickable = false;
        b.position.set(-8 + i * 3, 5 + i * 0.6, -10 + i * 4);
        b.metadata = { spBird: true, phase: Math.random() * 6.28, speed: 0.5 + Math.random() * 0.4 };
        birds.push(b);
      }
    }
    function scareBirds() {
      for (const b of birds) {
        b.metadata.spook = 1;
        b.metadata.dir = Math.random() * Math.PI * 2;
      }
    }
    scene.onBeforeRenderObservable.add(() => {
      const dt = scene.getEngine().getDeltaTime() / 1000;
      for (const b of birds) {
        const m = b.metadata;
        if (!m.spook) {
          m.phase += dt * m.speed;
          b.position.y = 5 + Math.sin(m.phase) * 0.5;
          b.rotation.y = Math.sin(m.phase * 0.4) * 0.6;
          b.rotation.z = Math.sin(m.phase * 3) * 0.18;
        } else {
          b.position.x += Math.cos(m.dir) * dt * 7;
          b.position.z += Math.sin(m.dir) * dt * 7;
          b.position.y += dt * 2.2;
          b.rotation.z += dt * 6;
          if (b.position.y > 40) { m.spook = 0; b.position.y = 5; }
        }
      }
    });

    // ---- lights, shockwave, minimap ping on a blast ----------------------
    const baseLights = (scene.lights || []).map((l) => l.intensity);
    let flick = 0;
    function flicker() {
      flick = 0.32;
      (scene.lights || []).forEach((l, i) => { l.intensity = baseLights[i] * 0.4; });
    }
    scene.onBeforeRenderObservable.add(() => {
      if (flick <= 0) return;
      flick -= scene.getEngine().getDeltaTime() / 1000;
      if (flick <= 0) (scene.lights || []).forEach((l, i) => { l.intensity = baseLights[i]; });
    });
    const shock = [];
    function shockwave(pos, radius) {
      if (shock.length >= 6) return;
      try {
        const ring = BABYLON.MeshBuilder.CreateTorus("spShock", { diameter: 1, thickness: 0.05, tessellation: 40 }, scene);
        ring.position.set(pos.x, 0.06, pos.z);
        ring.rotation.x = Math.PI / 2;
        ring.isPickable = false;
        const m = new BABYLON.StandardMaterial("spShockMat", scene);
        m.emissiveColor = BABYLON.Color3.FromHexString("#ffd9a0");
        m.disableLighting = true;
        m.alpha = 0.9;
        ring.material = m;
        shock.push({ ring, t: 0, r: Math.max(2, radius || 4) });
      } catch (e) { /* mesh */ }
    }
    scene.onBeforeRenderObservable.add(() => {
      for (let i = shock.length - 1; i >= 0; i--) {
        const s = shock[i];
        s.t += scene.getEngine().getDeltaTime() / 1000;
        const k = Math.min(1, s.t / 0.45);
        s.ring.scaling.setAll(0.5 + k * s.r * 2.4);
        s.ring.material.alpha = 0.9 * (1 - k);
        if (k >= 1) { s.ring.dispose(); shock.splice(i, 1); }
      }
    });
    function minimapPing() {
      const mm = $("minimap");
      if (!mm) return;
      const p = document.createElement("i");
      p.id = "sp-map-ping";
      p.style.left = (18 + Math.random() * 64) + "%";
      p.style.top = (18 + Math.random() * 64) + "%";
      mm.appendChild(p);
      setTimeout(() => p.remove(), 820);
    }
    // Shells get a tiny material ping; casings already exist in fx.
    const fx = window.__fx;
    if (fx && fx.ejectShell) {
      const origShell = fx.ejectShell;
      fx.ejectShell = function (pos) {
        const out = origShell.apply(this, arguments);
        if (window.__audio && window.__audio.casing) window.__audio.casing(pos);
        return out;
      };
    }

    // One wind clock for the whole room: the flag, the loose papers and the
    // blinds all read the same gust, so the air feels like one system.
    window.__spWind = window.__spWind || { t: 0, gust: 0 };
    scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
      const w = window.__spWind;
      w.t += dt;
      w.gust += ((Math.sin(w.t * 0.31) * 0.5 + 0.5) - w.gust) * (1 - Math.exp(-1.2 * dt));
    });

    // ---- flag: cloth that flutters with the room draft -------------------
    try {
      const flag = BABYLON.MeshBuilder.CreatePlane("spFlag", {
        width: 2, height: 1, subdivisionsX: 14, subdivisionsY: 6,
        sideOrientation: BABYLON.Mesh.DOUBLESIDE,
      }, scene);
      flag.position.set(0, 4.1, -7.2);
      flag.rotation.y = 0.45;
      flag.isPickable = false;
      const fm = new BABYLON.StandardMaterial("spFlagMat", scene);
      fm.diffuseColor = BABYLON.Color3.FromHexString("#6b46c1");
      fm.emissiveColor = BABYLON.Color3.FromHexString("#3a2470").scale(0.5);
      fm.backFaceCulling = false;
      flag.material = fm;
      const vp = flag.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      const base = vp.slice();
      let flagTick = 0;
      scene.onBeforeRenderObservable.add(() => {
        // Cloth at 30 Hz: the eye cannot see more, and the vertex upload was
        // running on every frame even on the menu.
        flagTick += scene.getEngine().getDeltaTime() / 1000;
        if (flagTick < 1 / 30) return;
        flagTick = 0;
        const wind = window.__spWind || { t: 0, gust: 0 };
        const t = wind.t;
        const gain = 0.55 + wind.gust * 1.1;
        for (let i = 0; i < vp.length; i += 3) {
          const x = base[i];
          vp[i + 2] = base[i + 2] + Math.sin(x * 3 + t * 3.2) * 0.1 * (x + 1) * gain;
        }
        flag.updateVerticesData(BABYLON.VertexBuffer.PositionKind, vp);
      });
    } catch (e) { /* flag */ }

    // ---- paper debris ----------------------------------------------------
    const papers = [];
    function paperBurst(pos, n, opt) {
      // Pool cap: a chain reaction cannot turn the room into a paper storm.
      if (papers.length >= 28) return;
      const o = opt || {};
      const size = o.size || 0.16;
      const spread = o.spread == null ? 0.8 : o.spread;
      for (let i = 0; i < (n || 6); i++) {
        try {
          const p = BABYLON.MeshBuilder.CreatePlane("spPaper", { width: size, height: size * 1.35, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, scene);
          p.position.set(pos.x + (Math.random() - 0.5) * spread, pos.y + Math.random() * 0.6, pos.z + (Math.random() - 0.5) * spread);
          const m = new BABYLON.StandardMaterial("spPaperMat", scene);
          m.diffuseColor = BABYLON.Color3.FromHexString(o.hex || "#efe4cc");
          m.emissiveColor = BABYLON.Color3.FromHexString(o.glowHex || "#6b6252").scale(o.glow == null ? 0.25 : o.glow);
          m.backFaceCulling = false;
          p.material = m;
          p.isPickable = false;
          papers.push({
            m: p, t: 0, life: (o.life || 1.6) + Math.random() * 0.6,
            v: new BABYLON.Vector3((Math.random() - 0.5) * 2.4, 1 + Math.random() * 1.8, (Math.random() - 0.5) * 2.4),
            spin: new BABYLON.Vector3(Math.random() * 4, Math.random() * 4, Math.random() * 4),
          });
        } catch (e) { /* plane */ }
      }
    }
    scene.onBeforeRenderObservable.add(() => {
      const dt = scene.getEngine().getDeltaTime() / 1000;
      for (let i = papers.length - 1; i >= 0; i--) {
        const p = papers[i];
        p.t += dt;
        p.v.y -= 2.2 * dt;
        p.v.x += Math.sin(p.t * 5 + p.m.position.y) * 0.6 * dt;
        p.m.position.addInPlace(p.v.scale(dt));
        p.m.rotation.x += p.spin.x * dt;
        p.m.rotation.z += p.spin.z * dt;
        if (p.m.position.y < 0.04) { p.m.position.y = 0.04; p.v.setAll(0); }
        if (p.t > p.life) { p.m.dispose(); papers.splice(i, 1); }
      }
    });

    // ---- ceiling tiles: blast underneath drops the grid ------------------
    const ceilingTiles = [];
    let tilesScanned = false;
    function scanCeiling() {
      if (tilesScanned) return;
      tilesScanned = true;
      for (const m of scene.meshes) {
        if (m.name.indexOf("ceilTile.") !== 0) continue;
        ceilingTiles.push({ m, home: m.position.clone(), fall: 0, vy: 0, drift: new BABYLON.Vector3() });
      }
    }
    function dropCeiling(pos, radius) {
      scanCeiling();
      const r = (radius || 4) + 3;
      for (const t of ceilingTiles) {
        if (t.fall) continue;
        if (BABYLON.Vector3.Distance(t.home, pos) > r) continue;
        t.fall = 0.08 + Math.random() * 0.35;
        t.vy = -0.4;
        if (window.__fx && window.__fx.dustPuff) window.__fx.dustPuff(t.home, 3, 0.22);
        t.drift.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
      }
    }
    scene.onBeforeRenderObservable.add(() => {
      const dt = scene.getEngine().getDeltaTime() / 1000;
      for (const t of ceilingTiles) {
        if (!t.fall) continue;
        t.fall -= dt;
        if (t.fall > 0) continue;
        t.vy -= 7.5 * dt;
        t.m.position.y += t.vy * dt;
        t.m.position.x += t.drift.x * dt;
        t.m.position.z += t.drift.z * dt;
        t.m.rotation.x += dt * 1.7;
        t.m.rotation.z += dt * 1.2;
        if (t.m.position.y <= 0.08) { t.m.position.y = 0.08; t.m.rotation.x = 0; t.m.rotation.z = 0; }
      }
    });

    // ---- broken furniture reads: cabinet spill and glass glint -----------
    const wasWhole = new Map();
    setInterval(() => {
      for (const m of scene.meshes) {
        if (!/^(cabinet|glass|noticeboard)\./.test(m.name)) continue;
        const was = wasWhole.get(m.uniqueId);
        const on = m.isEnabled();
        if (was === true && !on) {
          if (m.name.indexOf("cabinet") === 0) paperBurst(m.position, 7, { hex: "#d8cdb8", spread: 0.5 });
          else paperBurst(m.position, 5, { hex: "#dff3ff", glowHex: "#bfe4ff", glow: 1.1, life: 0.35, size: 0.07, spread: 0.3 });
        }
        wasWhole.set(m.uniqueId, on);
      }
    }, 450);

    // Glass catches the light when a round lands on it.
    if (arena && arena.destruction && arena.destruction.addHitHook) {
      arena.destruction.addHitHook((info) => {
        if (!info || info.kind !== "glass" || info.broke) return;
        paperBurst(info.at, 4, { hex: "#eaf7ff", glowHex: "#cfeaff", glow: 1.4, life: 0.32, size: 0.06, spread: 0.22 });
      });
    }

    // battle.explode calls this for every blast, including chain reactions.
    window.__spBlast = function (pos, radius) {
      shockwave(pos, radius);
      flicker();
      scareBirds();
      minimapPing();
      paperBurst(pos, 5);
      dropCeiling(pos, radius);
      if (window.__fx && window.__fx.dustPuff) {
        window.__fx.dustPuff(pos, 26, 1.1);
        setTimeout(() => { if (window.__fx) window.__fx.dustPuff(pos, 14, 0.7); }, 520);
      }
      if (window.__spSlowmo && radius >= 5.5) window.__spSlowmo(0.55, 0.18);
    };

    // Muzzle smoke lingers behind the flash.
    if (fx && fx.muzzleFlash) {
      const origFlash = fx.muzzleFlash;
      fx.muzzleFlash = function (pos) {
        const out = origFlash.apply(this, arguments);
        setTimeout(() => { if (fx.dustPuff) fx.dustPuff(pos, 2, 0.16); }, 45);
        return out;
      };
    }

    // ---- water cooler ----------------------------------------------------
    let cooler = null;
    if (arena && arena.colliders && window.__destruction && battle.gadgetBlast) {
      try {
        const at = arena.spawn ? arena.spawn.clone() : new BABYLON.Vector3(3, 0, 3);
        at.x += 3.3;
        at.z += 1.4;
        const base = BABYLON.MeshBuilder.CreateBox("spCooler", { width: 0.42, height: 0.9, depth: 0.42 }, scene);
        base.position.set(at.x, 0.45, at.z);
        base.material = new BABYLON.StandardMaterial("spCoolerMat", scene);
        base.material.diffuseColor = BABYLON.Color3.FromHexString("#c9d3de");
        const bottle = BABYLON.MeshBuilder.CreateCylinder("spCoolerBottle", { height: 0.42, diameter: 0.36, tessellation: 12 }, scene);
        bottle.parent = base;
        bottle.position.y = 0.65;
        bottle.material = new BABYLON.StandardMaterial("spCoolerWater", scene);
        bottle.material.diffuseColor = BABYLON.Color3.FromHexString("#7fd4e8");
        bottle.material.emissiveColor = BABYLON.Color3.FromHexString("#2a7f96").scale(0.3);
        base.isPickable = true;
        base.metadata = { spCooler: true };
        base.computeWorldMatrix(true);
        const bi = base.getBoundingInfo();
        bi.update(base.getWorldMatrix());
        const collider = { mesh: base, min: bi.boundingBox.minimumWorld.clone(), max: bi.boundingBox.maximumWorld.clone() };
        arena.colliders.push(collider);
        window.__destruction.add(base, collider, { hp: 1.1, kind: "metal", pieces: 6, hex: "#b9d8e2", size: 0.22 });
        cooler = base;
      } catch (e) { cooler = null; }
    }
    let geyser = 0, geyserT = 0;
    function geyserTick(dt) {
      geyserT -= dt;
      if (geyser > 0 && geyserT <= 0) {
        geyserT = 0.04;
        geyser -= dt;
        try {
          const drop = BABYLON.MeshBuilder.CreateSphere("spDrop", { diameter: 0.08, segments: 6 }, scene);
          drop.position.set(cooler.position.x + (Math.random() - 0.5) * 0.2, 0.9, cooler.position.z + (Math.random() - 0.5) * 0.2);
          drop.material = new BABYLON.StandardMaterial("spDropMat", scene);
          drop.material.emissiveColor = BABYLON.Color3.FromHexString("#9fe8ff");
          drop.isPickable = false;
          const vx = (Math.random() - 0.5) * 1.6, vz = (Math.random() - 0.5) * 1.6, vy = 3.4 + Math.random() * 1.4;
          const born = performance.now();
          const obs = scene.onBeforeRenderObservable.add(() => {
            const t = (performance.now() - born) / 1000;
            if (t > 1.1 || drop.isDisposed()) { scene.onBeforeRenderObservable.remove(obs); if (!drop.isDisposed()) drop.dispose(); return; }
            drop.position.x += vx * 0.016;
            drop.position.z += vz * 0.016;
            drop.position.y += (vy - 9.8 * t) * 0.016;
            drop.scaling.setAll(Math.max(0.01, 1 - t * 0.7));
          });
        } catch (e) { /* mesh */ }
      }
    }
    let coolerWasEnabled = true;

    // ---- slide and crouch dust ------------------------------------------
    let dustT = 0, breathT = 0;
    scene.onBeforeRenderObservable.add(() => {
      const dt = scene.getEngine().getDeltaTime() / 1000;
      geyserTick(dt);
      if (cooler) {
        if (coolerWasEnabled && !cooler.isEnabled()) { geyser = 1.4; geyserT = 0; if (window.__fx) window.__fx.dustPuff(cooler.position, 22, 0.9); }
        coolerWasEnabled = cooler.isEnabled();
      }
      const st = player.state || {};
      dustT -= dt;
      if (window.__audio && window.__audio.breath && st.speed > 6.4 && st.grounded) {
        breathT -= dt;
        if (breathT <= 0) { breathT = 0.78; window.__audio.breath(); }
      }
      if (dustT <= 0 && st.grounded && (st.slide > 0 || (st.crouch && st.speed > 2.2))) {
        dustT = st.slide > 0 ? 0.09 : 0.2;
        if (window.__fx && window.__fx.dustPuff) {
          const p = st.pos || player.position;
          window.__fx.dustPuff(new BABYLON.Vector3(p.x, 0.12, p.z), 4, st.slide > 0 ? 0.5 : 0.25);
        }
      }
    });
  }

  window.__spWorld = boot();
})();
