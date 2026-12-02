// Lobby operator stage: a golden-hour Namaqualand-style flower field that
// replaces the arena while the player is in the menu, plus a slow hero camera.
//
// Everything is generated at runtime (no downloads, works over file://): a
// painted sky dome, a displaced ground with a painted flower texture, faceted
// granite boulders and scrub, ~500 thin-instanced daisies and a little drifting
// pollen. The arena, the bots and the weapon dummies are switched off for the
// menu and switched back on, unchanged, the moment the player deploys.
(() => {
  "use strict";

  const REST_ANGLE = 0.42;   // camera's resting angle around the operator (rad)
  const DRIFT = 0.14;        // slow side-to-side travel, so he is never frozen
  const DIST = 3.95;
  const EYE = 0.9;
  const HAZE = "#f0c398";    // sky horizon, fog and clear colour all share it
  // Metres the framing slides per page: + puts the operator right of centre.
  const PAGE_SHIFT = { play: 0, modes: 0, locker: 1.3, store: -1.3, quests: -1.3 };

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Flat unlit colour: no lights are involved, so it costs one draw each.
  function unlit(scene, name, hex, alpha) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.disableLighting = true;
    m.diffuseColor = BABYLON.Color3.Black();
    m.emissiveColor = BABYLON.Color3.FromHexString(hex);
    m.specularColor = BABYLON.Color3.Black();
    if (alpha != null) {
      m.alpha = alpha;
      m.backFaceCulling = false;
    }
    m.freeze();
    return m;
  }

  function lit(scene, name, r, g, b) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = new BABYLON.Color3(r, g, b);
    m.specularColor = BABYLON.Color3.Black();
    m.freeze();
    return m;
  }

  // Soft radial falloff painted once into a 64px texture: glows, shadows, pollen.
  function radialTexture(scene, name, stops) {
    const size = 64;
    const tex = new BABYLON.DynamicTexture(name, { width: size, height: size }, scene, false);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, color] of stops) g.addColorStop(at, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex.update();
    tex.hasAlpha = true;
    return tex;
  }

  function glowMaterial(scene, name, tex) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.disableLighting = true;
    m.diffuseColor = BABYLON.Color3.White();
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.alphaMode = BABYLON.Engine.ALPHA_ADD;
    m.specularColor = BABYLON.Color3.Black();
    m.backFaceCulling = false;
    m.fogEnabled = false;
    m.freeze();
    return m;
  }

  function skyTexture(scene) {
    const h = 512;
    const tex = new BABYLON.DynamicTexture("scSky", { width: 8, height: h }, scene, false);
    const ctx = tex.getContext();
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#1f3f6b");
    g.addColorStop(0.27, "#3f78a8");
    g.addColorStop(0.4, "#8fb4c6");
    g.addColorStop(0.46, "#e9c9a0");
    g.addColorStop(0.5, HAZE);
    g.addColorStop(1, HAZE);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 8, h);
    tex.update();
    return tex;
  }

  // 1024px tileable ground: ochre earth with drifts of daisies, like the real
  // spring bloom. Dots near an edge are repeated on the far side so it tiles.
  function groundTexture(scene) {
    const S = 1024;
    const tex = new BABYLON.DynamicTexture("scGroundTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext();
    const r = rng(7);
    ctx.fillStyle = "#a3532b";
    ctx.fillRect(0, 0, S, S);

    const wrap = (x, y, rad, draw) => {
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const px = x + ox, py = y + oy;
          if (px > -rad && px < S + rad && py > -rad && py < S + rad) draw(px, py);
        }
      }
    };

    for (const tone of ["#c06a2e", "#8c4526", "#cf8a42", "#7d3d22"]) {
      for (let i = 0; i < 130; i++) {
        const x = r() * S, y = r() * S, rad = 18 + r() * 60;
        wrap(x, y, rad, (px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
          g.addColorStop(0, tone + "55");
          g.addColorStop(1, tone + "00");
          ctx.fillStyle = g;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        });
      }
    }

    const palette = [
      ["#ff8c1a", 0.5], ["#ffb42b", 0.2], ["#fff0da", 0.15], ["#ff6a1f", 0.07], ["#d4477e", 0.04], ["#8d5ad4", 0.04],
    ];
    const pick = () => {
      let t = r();
      for (const [c, w] of palette) { t -= w; if (t <= 0) return c; }
      return palette[0][0];
    };
    for (let d = 0; d < 16; d++) {
      const cx = r() * S, cy = r() * S, spread = 40 + r() * 90;
      const main = pick();
      for (let i = 0; i < 260; i++) {
        const a = r() * Math.PI * 2, rad = (r() + r() + r()) / 3 * spread * 1.6;
        const x = (cx + Math.cos(a) * rad + S) % S, y = (cy + Math.sin(a) * rad + S) % S;
        const col = r() < 0.6 ? main : pick();
        const size = 2.2 + r() * 2.6;
        wrap(x, y, size, (px, py) => {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(px, py, size, 0, 6.2832); ctx.fill();
          ctx.fillStyle = "#4a2208";
          ctx.beginPath(); ctx.arc(px, py, size * 0.34, 0, 6.2832); ctx.fill();
        });
      }
    }
    for (let i = 0; i < 380; i++) {
      const x = r() * S, y = r() * S, size = 1.5 + r() * 2.8;
      wrap(x, y, size, (px, py) => {
        ctx.fillStyle = r() < 0.5 ? "#5d6a3a" : "#7d8559";
        ctx.beginPath(); ctx.arc(px, py, size, 0, 6.2832); ctx.fill();
      });
    }
    tex.update();
    tex.wrapU = tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    tex.uScale = tex.vScale = 14;
    tex.anisotropicFilteringLevel = 8;
    return tex;
  }

  function daisyTexture(scene, name, petal) {
    const tex = new BABYLON.DynamicTexture(name, { width: 64, height: 64 }, scene, true);
    const ctx = tex.getContext();
    ctx.translate(32, 32);
    for (let k = 0; k < 13; k++) {
      ctx.save();
      ctx.rotate((k / 13) * Math.PI * 2);
      ctx.fillStyle = petal;
      ctx.beginPath(); ctx.ellipse(0, -19, 5.4, 13, 0, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
    const c = ctx.createRadialGradient(0, 0, 0, 0, 0, 9);
    c.addColorStop(0, "#7a3b10");
    c.addColorStop(1, "#3d1a06");
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, 6.2832); ctx.fill();
    tex.update();
    tex.hasAlpha = true;
    return tex;
  }

  function create(scene, camera, opts) {
    const player = opts.player;
    const lights = opts.lights || {};
    const spawn = opts.arena.spawn;
    const sx = spawn.x;
    const sz = spawn.z;

    const stage = [];       // every mesh of the set, for cheap on/off

    let hidden = [];        // world meshes switched off for the menu
    let inLobby = null;
    let time = 0;
    let page = "play";
    let shift = 0;

    // No extra lights. The stage re-aims the scene's own sun and fill: two
    // existing lights cost nothing, where two new ones would add a lighting
    // pass to every material in the match. Everything is restored on deploy.
    const hemi = lights.hemi;
    const sun = lights.sun;
    const fill = lights.fill;
    const saved = {
      hemi: hemi && hemi.intensity,
      sun: sun && { intensity: sun.intensity, diffuse: sun.diffuse.clone(), direction: sun.direction.clone() },
      fill: fill && { intensity: fill.intensity, diffuse: fill.diffuse.clone(), direction: fill.direction.clone() },
      fogMode: scene.fogMode,
      fogColor: scene.fogColor.clone(),
      fogDensity: scene.fogDensity,
      clear: scene.clearColor.clone(),
    };

    function studio(on) {
      if (hemi && sun && fill) {
        if (on) {
          hemi.intensity = 0.62;
          sun.intensity = 1.45;
          sun.diffuse = new BABYLON.Color3(1, 0.74, 0.44);     // low golden sun behind him
          sun.direction.set(0.28, -0.46, 0.84);
          fill.intensity = 1.6;
          fill.diffuse = new BABYLON.Color3(0.78, 0.87, 1);    // cool sky bounce from the front
          fill.direction.set(-0.45, -0.5, -0.74);
        } else {
          hemi.intensity = saved.hemi;
          sun.intensity = saved.sun.intensity;
          sun.diffuse = saved.sun.diffuse;
          sun.direction.copyFrom(saved.sun.direction);
          fill.intensity = saved.fill.intensity;
          fill.diffuse = saved.fill.diffuse;
          fill.direction.copyFrom(saved.fill.direction);
        }
      }
      if (on) {
        scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
        scene.fogColor = BABYLON.Color3.FromHexString(HAZE);
        scene.fogDensity = 0.0105;
        scene.clearColor = BABYLON.Color4.FromColor3(BABYLON.Color3.FromHexString(HAZE), 1);
      } else {
        scene.fogMode = saved.fogMode;
        scene.fogColor = saved.fogColor;
        scene.fogDensity = saved.fogDensity;
        scene.clearColor = saved.clear;
      }
    }

    function add(mesh, material) {
      mesh.material = material;
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.metadata = { showcase: true };
      mesh.freezeWorldMatrix();
      stage.push(mesh);
      return mesh;
    }

    // Rolling ground that stays dead flat under the platform.
    function hgt(x, z) {
      const dx = x - sx, dz = z - sz;
      const d = Math.hypot(dx, dz);
      const k = Math.min(1, Math.max(0, (d - 6) / 22));
      const s = k * k * (3 - 2 * k);
      return s * (2.4 * Math.sin(dx * 0.065 + 1.3) * Math.cos(dz * 0.055) + 1.1 * Math.sin(dx * 0.17 + dz * 0.12) +
        0.45 * Math.sin(dz * 0.29 - dx * 0.21) + d * 0.028);
    }

    // ---- sky ---------------------------------------------------------------
    const sky = BABYLON.MeshBuilder.CreateSphere("scSky", { diameter: 290, segments: 24, sideOrientation: BABYLON.Mesh.BACKSIDE }, scene);
    sky.position.set(sx, 0, sz);
    const skyMat = new BABYLON.StandardMaterial("scSkyMat", scene);
    skyMat.disableLighting = true;
    skyMat.diffuseColor = BABYLON.Color3.Black();
    skyMat.emissiveTexture = skyTexture(scene);
    skyMat.specularColor = BABYLON.Color3.Black();
    skyMat.fogEnabled = false;
    skyMat.freeze();
    sky.infiniteDistance = true;
    add(sky, skyMat);

    const sunMat = glowMaterial(scene, "scSunMat", radialTexture(scene, "scSunTex", [
      [0, "rgba(255,246,214,1)"], [0.12, "rgba(255,214,140,0.8)"], [0.4, "rgba(255,170,90,0.22)"], [1, "rgba(255,140,70,0)"],
    ]));
    const sunDisc = BABYLON.MeshBuilder.CreatePlane("scSun", { width: 120, height: 120 }, scene);
    sunDisc.position.set(sx - 46, 20, sz - 125);
    add(sunDisc, sunMat);

    const cloudMat = glowMaterial(scene, "scCloudMat", radialTexture(scene, "scCloudTex", [
      [0, "rgba(255,214,180,0.5)"], [0.5, "rgba(255,190,160,0.18)"], [1, "rgba(255,170,150,0)"],
    ]));
    [[-70, 34, -135, 90, 9], [30, 44, -140, 110, 8], [92, 28, -118, 70, 7], [-20, 58, -145, 90, 7]].forEach(([x, y, z, w, h], i) => {
      const cloud = BABYLON.MeshBuilder.CreatePlane("scCloud" + i, { width: w, height: h }, scene);
      cloud.position.set(sx + x, y, sz + z);
      add(cloud, cloudMat);
    });

    // ---- ground ------------------------------------------------------------
    const ground = BABYLON.MeshBuilder.CreateGround("scGround", { width: 290, height: 290, subdivisions: 96, updatable: true }, scene);
    {
      const p = ground.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      for (let i = 0; i < p.length; i += 3) p[i + 1] = hgt(p[i] + sx, p[i + 2] + sz);
      ground.updateVerticesData(BABYLON.VertexBuffer.PositionKind, p);
      const n = [];
      BABYLON.VertexData.ComputeNormals(p, ground.getIndices(), n);
      ground.updateVerticesData(BABYLON.VertexBuffer.NormalKind, n);
    }
    ground.position.set(sx, 0, sz);
    const groundMat = new BABYLON.StandardMaterial("scGroundMat", scene);
    groundMat.diffuseTexture = groundTexture(scene);
    groundMat.specularColor = BABYLON.Color3.Black();
    groundMat.freeze();
    add(ground, groundMat);

    // ---- granite and scrub -------------------------------------------------
    const rand = rng(21);
    const granite = [lit(scene, "scRock0", 0.5, 0.33, 0.26), lit(scene, "scRock1", 0.42, 0.32, 0.3), lit(scene, "scRock2", 0.56, 0.4, 0.3)];
    const scrub = [lit(scene, "scBush0", 0.16, 0.19, 0.1), lit(scene, "scBush1", 0.26, 0.27, 0.17)];

    function blob(name, subdivisions, sizeX, sizeY, sizeZ, x, z, sink, material, rough) {
      const m = BABYLON.MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions, updatable: true }, scene);
      const p = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      const a = rand() * 10, b = rand() * 10;
      for (let i = 0; i < p.length; i += 3) {
        const n = 1 + rough * (Math.sin(p[i] * 2.3 + a) * Math.cos(p[i + 2] * 2.1 + b) * 0.6 + Math.sin(p[i + 1] * 3.7 + a * b) * 0.4);
        p[i] *= n; p[i + 1] = Math.max(p[i + 1] * n, -0.2); p[i + 2] *= n;
      }
      m.updateVerticesData(BABYLON.VertexBuffer.PositionKind, p);
      m.convertToFlatShadedMesh();
      m.scaling.set(sizeX, sizeY, sizeZ);
      m.rotation.y = rand() * 6.28;
      m.position.set(x, hgt(x, z) - sink * sizeY, z);
      return add(m, material);
    }

    // The close boulders frame the shot; the far ones are kopjes in the haze.
    [
      [-7.2, -4.6, 1.9, 1.5, 2.3], [5.6, -6.8, 2.6, 2.1, 2.9], [-3.3, -10.5, 3.4, 2.7, 3.8], [9.6, -2.4, 1.2, 0.9, 1.4],
      [-10.8, 1.4, 1.5, 1.1, 1.7], [1.5, -15, 4.6, 3.6, 5], [-14, -9, 3.2, 2.5, 3.5], [14, -11, 3.8, 3, 4.2],
    ].forEach(([x, z, w, h, d], i) => blob("scBoulder" + i, 2, w, h, d, sx + x, sz + z, 0.28, granite[i % 3], 0.2));
    [
      [-62, -90, 34, 14, 22], [-18, -112, 40, 19, 26], [38, -104, 36, 16, 24], [84, -70, 30, 13, 20], [-96, -52, 28, 12, 18],
      [-118, -8, 26, 10, 18], [112, -16, 28, 11, 18],
    ].forEach(([x, z, w, h, d], i) => blob("scKopje" + i, 2, w, h, d, sx + x, sz + z, 0.3, granite[(i + 1) % 3], 0.16));

    for (let i = 0; i < 34; i++) {
      const a = rand() * 6.28, d = 3.4 + rand() * 15;
      const s = 0.35 + rand() * 0.55;
      blob("scBush" + i, 1, s * 1.4, s * 0.62, s * 1.4, sx + Math.cos(a) * d, sz + Math.sin(a) * d, 0.1, scrub[i % 2], 0.28);
    }

    // ---- daisies (thin instances: one draw per colour) ---------------------
    const daisyBase = BABYLON.MeshBuilder.CreateDisc("scDaisyBase", { radius: 1, tessellation: 12 }, scene);
    daisyBase.setEnabled(false);
    [["#ff8c1a", 150], ["#ffb42b", 100], ["#fff0da", 90], ["#ff6a1f", 80], ["#c9468a", 30]].forEach(([petal, count], k) => {
      const m = daisyBase.clone("scDaisy" + k);
      const mat = new BABYLON.StandardMaterial("scDaisyMat" + k, scene);
      mat.disableLighting = true;
      mat.diffuseColor = BABYLON.Color3.White();
      mat.diffuseTexture = daisyTexture(scene, "scDaisyTex" + k, petal);
      mat.useAlphaFromDiffuseTexture = true;
      mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.45;
      mat.specularColor = BABYLON.Color3.Black();
      mat.backFaceCulling = false;
      const buf = new Float32Array(count * 16);
      const scale = new BABYLON.Vector3();
      const pos = new BABYLON.Vector3();
      for (let i = 0; i < count; i++) {
        const a = rand() * 6.28;
        const d = 2.5 + Math.pow(rand(), 0.7) * 12;
        const x = sx + Math.cos(a) * d, z = sz + Math.sin(a) * d;
        const sc = 0.05 + rand() * 0.04;
        scale.set(sc, sc, sc);
        pos.set(x, hgt(x, z) + 0.07 + rand() * 0.14, z);
        const q = BABYLON.Quaternion.RotationYawPitchRoll((rand() - 0.5) * 1.1, Math.PI / 2 - 0.5 + (rand() - 0.5) * 0.4, 0);
        BABYLON.Matrix.Compose(scale, q, pos).copyToArray(buf, i * 16);
      }
      m.thinInstanceSetBuffer("matrix", buf, 16, true);
      m.alwaysSelectAsActiveMesh = true;
      add(m, mat);
    });

    // ---- the mark he stands on ---------------------------------------------
    const pool = BABYLON.MeshBuilder.CreateDisc("scPool", { radius: 3.5, tessellation: 48 }, scene);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(sx, 0.01, sz);
    add(pool, unlit(scene, "scPoolMat", "#ffc477", 0.16));

    const platform = BABYLON.MeshBuilder.CreateDisc("scPlatform", { radius: 2.05, tessellation: 48 }, scene);
    platform.rotation.x = -Math.PI / 2;
    platform.position.set(sx, 0.013, sz);
    add(platform, unlit(scene, "scPlatformMat", "#3a2c30"));

    const lipMat = unlit(scene, "scLipMat", "#ffd9a0", 0.55);
    const lip = BABYLON.MeshBuilder.CreateTorus("scLip", { diameter: 4.1, thickness: 0.035, tessellation: 64 }, scene);
    lip.position.set(sx, 0.025, sz);
    add(lip, lipMat);

    const innerMat = unlit(scene, "scInnerMat", "#b58aff", 0.3);
    const inner = BABYLON.MeshBuilder.CreateTorus("scInner", { diameter: 2.6, thickness: 0.014, tessellation: 64 }, scene);
    inner.position.set(sx, 0.017, sz);
    add(inner, innerMat);

    // Ground blob: keeps the feet planted instead of hovering on the disc.
    const blobMat = new BABYLON.StandardMaterial("scBlobMat", scene);
    blobMat.disableLighting = true;
    blobMat.diffuseColor = BABYLON.Color3.White();
    blobMat.diffuseTexture = radialTexture(scene, "scBlob", [
      [0, "rgba(0,0,0,0.7)"], [0.5, "rgba(0,0,0,0.36)"], [1, "rgba(0,0,0,0)"],
    ]);
    blobMat.useAlphaFromDiffuseTexture = true;
    blobMat.specularColor = BABYLON.Color3.Black();
    blobMat.freeze();
    const shadowBlob = BABYLON.MeshBuilder.CreateDisc("scBlob", { radius: 0.95, tessellation: 32 }, scene);
    shadowBlob.rotation.x = -Math.PI / 2;
    shadowBlob.position.set(sx, 0.02, sz);
    add(shadowBlob, blobMat);

    // ---- pollen ------------------------------------------------------------
    const pollen = new BABYLON.ParticleSystem("scPollen", 70, scene);
    pollen.particleTexture = radialTexture(scene, "scPollenTex", [
      [0, "rgba(255,240,200,1)"], [0.4, "rgba(255,200,120,0.5)"], [1, "rgba(255,180,90,0)"],
    ]);
    pollen.emitter = new BABYLON.Vector3(sx, 0.2, sz);
    pollen.minEmitBox = new BABYLON.Vector3(-6, 0, -6);
    pollen.maxEmitBox = new BABYLON.Vector3(6, 3.2, 3);
    pollen.color1 = new BABYLON.Color4(1, 0.9, 0.6, 0.9);
    pollen.color2 = new BABYLON.Color4(1, 0.72, 0.4, 0.7);
    pollen.colorDead = new BABYLON.Color4(1, 0.7, 0.4, 0);
    pollen.minSize = 0.03; pollen.maxSize = 0.085;
    pollen.minLifeTime = 4; pollen.maxLifeTime = 8;
    pollen.emitRate = 11;
    pollen.blendMode = BABYLON.ParticleSystem.BLENDMODE_ONEONE;
    pollen.gravity = new BABYLON.Vector3(0.05, 0.03, 0);
    pollen.minEmitPower = 0.05; pollen.maxEmitPower = 0.22;
    pollen.updateSpeed = 0.012;

    // ---- world swapping ----------------------------------------------------
    function isStage(mesh) {
      return !!(mesh.metadata && mesh.metadata.showcase);
    }

    function isOperator(mesh) {
      for (let n = mesh; n; n = n.parent) if (n.name === "mannequin") return true;
      return false;
    }

    function apply(lobby) {
      if (lobby) {
        // Back to the mark, facing the camera: the body follows camYaw, so one
        // value turns him round and the controller eases it instead of cutting.
        if (player.reset) player.reset();
        player.camYaw = Math.PI;
        player.setAim?.(false);
        hidden = [];
        for (const m of scene.meshes) {
          if (!m.isEnabled() || isStage(m) || isOperator(m)) continue;
          m.setEnabled(false);
          hidden.push(m);
        }
        for (const m of stage) m.setEnabled(true);
        pollen.start();
        studio(true);
      } else {
        for (const m of hidden) m.setEnabled(true);
        hidden = [];
        for (const m of stage) m.setEnabled(false);
        pollen.stop();
        pollen.reset();
        studio(false);
      }
    }

    // ---- frame -------------------------------------------------------------
    function update(dt) {
      const wantLobby = !window.__spGameStarted;
      if (wantLobby !== inLobby) {
        inLobby = wantLobby;
        apply(wantLobby);
        time = 0;
      }
      if (!inLobby) return;

      time += Math.min(dt, 0.05);
      const t = time;
      shift += ((PAGE_SHIFT[page] || 0) - shift) * (1 - Math.exp(-3.2 * Math.min(dt, 0.05)));

      // Hero framing: low three-quarter front, drifting a few degrees so the
      // shot breathes without ever looking like a turntable. Pages slide the
      // operator to one side so the content gets the other half of the screen.
      const base = new BABYLON.Vector3(sx - 0.3, 1.12, sz);
      const a = REST_ANGLE + Math.sin(t * 0.27) * DRIFT;
      const eye = new BABYLON.Vector3(
        base.x + Math.sin(a) * DIST,
        EYE + Math.sin(t * 0.19) * 0.05,
        base.z + Math.cos(a) * DIST
      );
      const fwd = base.subtract(eye);
      fwd.y = 0;
      fwd.normalize();
      const right = BABYLON.Vector3.Cross(BABYLON.Axis.Y, fwd);
      const target = base.subtract(right.scale(shift));
      camera.position.copyFrom(eye.subtract(right.scale(shift)));
      camera.setTarget(target);

      lipMat.alpha = 0.46 + Math.sin(t * 1.1) * 0.1;
      innerMat.alpha = 0.24 + Math.sin(t * 1.1 + 1.6) * 0.08;
    }

    return {
      update,
      setPage(name) { page = name; },
      state: () => ({ lobby: !!inLobby, stageMeshes: stage.length, hidden: hidden.length }),
    };
  }

  window.createShowcase = create;
})();
