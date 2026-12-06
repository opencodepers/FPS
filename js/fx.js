// Game-feel effects: muzzle flash, tracer, impact shockwave and sparks.
// Everything is procedural (shaders + a generated gradient texture), so the
// arena still ships without any image assets.
(() => {
  "use strict";

  const VERT = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(void) {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

  // Star burst: hot core, procedural spikes, soft halo. uLife 1 -> 0.
  const FLASH = `
precision highp float;
varying vec2 vUV;
uniform float uLife;
uniform float uSeed;
uniform vec3 uTint;
void main(void) {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float spikes = pow(abs(cos(ang * 2.5 + uSeed)), 8.0);
  float core = smoothstep(0.62, 0.0, r);
  float halo = smoothstep(1.0, 0.1, r) * 0.4;
  float a = (core * (0.55 + 1.1 * spikes) + halo) * uLife;
  vec3 col = mix(vec3(1.0, 0.48, 0.12), vec3(1.0, 0.97, 0.86), core) * uTint;
  gl_FragColor = vec4(col * (1.0 + 1.3 * core), a);
}`;

  // Impact shockwave: a ring that widens as it fades.
  // Impact shockwave: a ring that widens as it fades. uTint lets the same ring
  // read as hot metal, orange stone or a soft sand puff without a new shader.
  const RING = `
precision highp float;
varying vec2 vUV;
uniform float uLife;
uniform vec3 uTint;
void main(void) {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  float edge = 0.86 * (1.0 - uLife) + 0.06;
  float width = 0.10 + 0.30 * uLife;
  float ring = smoothstep(width, 0.0, abs(r - edge));
  float hot = smoothstep(0.55, 0.0, r) * 0.35;
  vec3 base = mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.95, 0.8), ring);
  gl_FragColor = vec4(base * uTint, (ring + hot) * uLife);
}`;

  // Tracer: bright at the muzzle, fading along the line, camera facing.
  const TRACER = `
precision highp float;
varying vec2 vUV;
uniform float uLife;
uniform vec3 uTint;
void main(void) {
  float across = 1.0 - smoothstep(0.0, 0.5, abs(vUV.y - 0.5) * 2.0);
  float along = pow(1.0 - vUV.x, 1.6);
  float a = across * (0.25 + 0.75 * along) * uLife;
  gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.1), vec3(1.0, 0.95, 0.75), along) * uTint, a);
}`;

  BABYLON.Effect.ShadersStore.fxVertexShader = VERT;
  BABYLON.Effect.ShadersStore.fxFlashFragmentShader = FLASH;
  BABYLON.Effect.ShadersStore.fxRingFragmentShader = RING;
  BABYLON.Effect.ShadersStore.fxTracerFragmentShader = TRACER;

  function radialTexture(scene) {
    const size = 64;
    const tex = new BABYLON.DynamicTexture("fxSpark", size, scene, false);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,196,110,0.8)");
    g.addColorStop(1, "rgba(255,90,20,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex.update(false);
    tex.hasAlpha = true;
    return tex;
  }

  // Soft round cloud for dust: white core fading to nothing, no hot rim.
  function softTexture(scene) {
    const size = 64;
    const tex = new BABYLON.DynamicTexture("fxDustTex", size, scene, false);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,0.55)");
    g.addColorStop(0.55, "rgba(255,255,255,0.22)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex.update(false);
    tex.hasAlpha = true;
    return tex;
  }

  function shaderMat(name, frag, scene) {
    const mat = new BABYLON.ShaderMaterial(name, scene, { vertex: "fx", fragment: frag }, {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "uLife", "uSeed", "uTint"],
      needAlphaBlending: true,
    });
    mat.alphaMode = BABYLON.Engine.ALPHA_ADD;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.setFloat("uLife", 1);
    mat.setFloat("uSeed", 0);
    mat.setColor3("uTint", BABYLON.Color3.White());
    return mat;
  }

  // Quaternion from three orthonormal axes (x, y, z).
  function fromAxes(x, y, z, out) {
    const m = BABYLON.Matrix.FromXYZAxesToRef(x, y, z, new BABYLON.Matrix());
    BABYLON.Quaternion.FromRotationMatrixToRef(m, out);
    return out;
  }

  // Quaternion that sends local +Z along dir, used by the impact marks.
  function alignZ(dir, out) {
    const z = dir.clone().normalize();
    let x = BABYLON.Vector3.Cross(BABYLON.Axis.Y, z);
    if (x.lengthSquared() < 1e-6) x.copyFrom(BABYLON.Axis.X);
    else x.normalize();
    const y = BABYLON.Vector3.Cross(z, x).normalize();
    return fromAxes(x, y, z, out);
  }

  function create(scene, camera) {
    const flashMat = shaderMat("fxFlash", "fxFlash", scene);
    const tracerMat = shaderMat("fxTracer", "fxTracer", scene);

    const quad = (name, mat) => {
      const m = BABYLON.MeshBuilder.CreatePlane(name, { size: 1, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, scene);
      m.material = mat;
      m.isPickable = false;
      m.renderingGroupId = 1;
      m.rotationQuaternion = BABYLON.Quaternion.Identity();
      m.setEnabled(false);
      return m;
    };

    const flash = quad("fxFlashQuad", flashMat);
    flash.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    const tracer = quad("fxTracerQuad", tracerMat);

    const rings = [];
    for (let i = 0; i < 4; i++) {
      const mesh = quad("fxRing" + i, shaderMat("fxRingMat" + i, "fxRing", scene));
      mesh.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      rings.push({ mesh, life: 0, dur: 0.26, mat: mesh.material });
    }

    const sparkPos = new BABYLON.Vector3();
    const sparkDir = new BABYLON.Vector3(0, 1, 0);
    const sparks = new BABYLON.ParticleSystem("fxSparks", 90, scene);
    sparks.particleTexture = radialTexture(scene);
    sparks.emitter = sparkPos;
    sparks.startPositionFunction = (wm, out) => out.copyFrom(sparkPos);
    sparks.startDirectionFunction = (wm, out) => {
      out.copyFrom(sparkDir);
      out.x += (Math.random() - 0.5) * 0.9;
      out.y += (Math.random() - 0.5) * 0.9;
      out.z += (Math.random() - 0.5) * 0.9;
      out.normalize();
    };
    sparks.minLifeTime = 0.12;
    sparks.maxLifeTime = 0.3;
    sparks.minSize = 0.02;
    sparks.maxSize = 0.075;
    sparks.minEmitPower = 1.6;
    sparks.maxEmitPower = 5.5;
    sparks.gravity = new BABYLON.Vector3(0, -7, 0);
    sparks.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
    sparks.color1 = new BABYLON.Color4(1, 0.82, 0.4, 1);
    sparks.color2 = new BABYLON.Color4(1, 0.42, 0.12, 1);
    sparks.colorDead = new BABYLON.Color4(0, 0, 0, 0);
    sparks.updateSpeed = 1 / 60;
    sparks.emitRate = 0;
    sparks.manualEmitCount = -1;
    sparks.start();

    // ---- surface response -------------------------------------------------
    // What a bullet throws off depends on what it hit. `dust` is how much of a
    // puff to add on top of the sparks (sand barely sparks at all).
    const SURFACE = {
      metal: { tint: [1.0, 0.98, 0.94], hot: [1.0, 0.95, 0.8], cool: [1.0, 0.6, 0.24], count: 18, dust: 0 },
      stone: { tint: [0.96, 0.87, 0.76], hot: [1.0, 0.85, 0.5], cool: [1.0, 0.45, 0.14], count: 14, dust: 0.4 },
      sand: { tint: [0.86, 0.77, 0.62], hot: [1.0, 0.9, 0.65], cool: [0.86, 0.72, 0.5], count: 6, dust: 1 },
      wood: { tint: [0.94, 0.74, 0.48], hot: [1.0, 0.79, 0.44], cool: [0.72, 0.44, 0.2], count: 10, dust: 0.5 },
      body: { tint: [1.0, 0.85, 0.85], hot: [1.0, 0.92, 0.9], cool: [1.0, 0.4, 0.45], count: 10, dust: 0 },
    };
    const tintCol = new BABYLON.Color3(1, 1, 1);

    // ---- dust -------------------------------------------------------------
    const dustPos = new BABYLON.Vector3();
    const dust = new BABYLON.ParticleSystem("fxDust", 240, scene);
    dust.particleTexture = softTexture(scene);
    dust.emitter = dustPos;
    dust.startPositionFunction = (wm, out) => out.set(
      dustPos.x + (Math.random() - 0.5) * 0.45,
      dustPos.y + Math.random() * 0.1,
      dustPos.z + (Math.random() - 0.5) * 0.45
    );
    dust.startDirectionFunction = (wm, out) => {
      const a = Math.random() * 6.2832;
      out.set(Math.cos(a) * (0.2 + Math.random() * 0.6), 0.25 + Math.random() * 0.5, Math.sin(a) * (0.2 + Math.random() * 0.6));
    };
    dust.minLifeTime = 0.35;
    dust.maxLifeTime = 0.85;
    dust.minSize = 0.1;
    dust.maxSize = 0.32;
    dust.minEmitPower = 0.3;
    dust.maxEmitPower = 1.1;
    dust.gravity = new BABYLON.Vector3(0, -0.5, 0);
    dust.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    dust.color1 = new BABYLON.Color4(0.8, 0.74, 0.92, 0.42);
    dust.color2 = new BABYLON.Color4(0.66, 0.6, 0.8, 0.3);
    dust.colorDead = new BABYLON.Color4(0.56, 0.52, 0.66, 0);
    dust.emitRate = 0;
    dust.manualEmitCount = -1;
    dust.updateSpeed = 1 / 60;
    dust.start();

    // Ground dust: footfalls, landings, sprint kick-off.
    function dustPuff(point, count, power) {
      if (!point) return;
      dustPos.copyFrom(point);
      const k = Math.max(0.3, Math.min(2, power || 1));
      dust.minSize = 0.1 * k;
      dust.maxSize = 0.32 * k;
      dust.minEmitPower = 0.3 * k;
      dust.maxEmitPower = 1.1 * k;
      dust.manualEmitCount = Math.max(1, Math.round(count || 6));
    }

    // ---- shell casings ----------------------------------------------------
    // Tiny brass boxes with gravity and one bounce. They are cheap, they only
    // live for 1.5 s and they are never pickable, so the rifle ray ignores them.
    const brassMat = new BABYLON.StandardMaterial("fxBrass", scene);
    brassMat.diffuseColor = BABYLON.Color3.FromHexString("#c9a227");
    brassMat.emissiveColor = BABYLON.Color3.FromHexString("#4a3608");
    brassMat.specularColor = BABYLON.Color3.FromHexString("#fff2a8");
    brassMat.freeze();
    const shells = [];
    for (let i = 0; i < 14; i++) {
      const m = BABYLON.MeshBuilder.CreateBox("fxShell" + i, { width: 0.026, height: 0.026, depth: 0.08 }, scene);
      m.material = brassMat;
      m.isPickable = false;
      m.rotationQuaternion = BABYLON.Quaternion.Identity();
      m.setEnabled(false);
      shells.push({ mesh: m, life: 0, vel: new BABYLON.Vector3(), spin: new BABYLON.Vector3() });
    }
    let shellNext = 0;
    const SHELL_LIFE = 1.5;
    const spinQ = new BABYLON.Quaternion();

    function ejectShell(pos, right) {
      const s = shells[shellNext++ % shells.length];
      s.mesh.position.copyFrom(pos);
      s.mesh.rotationQuaternion.copyFrom(BABYLON.Quaternion.Identity());
      s.vel.set(
        right.x * (1.5 + Math.random() * 0.9),
        1.15 + Math.random() * 0.7,
        right.z * (1.5 + Math.random() * 0.9)
      );
      s.spin.set(6 + Math.random() * 10, 6 + Math.random() * 10, 6 + Math.random() * 10);
      s.life = SHELL_LIFE;
      s.mesh.setEnabled(true);
    }

    // ---- ricochets --------------------------------------------------------
    // A bounced round gets its own spark cone along the reflected direction and
    // a short bright streak, so it reads as "that came off the wall".
    const ricPos = new BABYLON.Vector3();
    const ricDir = new BABYLON.Vector3(0, 1, 0);
    const ricSparks = new BABYLON.ParticleSystem("fxRicSparks", 60, scene);
    ricSparks.particleTexture = radialTexture(scene);
    ricSparks.emitter = ricPos;
    ricSparks.startPositionFunction = (wm, out) => out.copyFrom(ricPos);
    ricSparks.startDirectionFunction = (wm, out) => {
      out.copyFrom(ricDir);
      out.x += (Math.random() - 0.5) * 0.25;
      out.y += (Math.random() - 0.5) * 0.25;
      out.z += (Math.random() - 0.5) * 0.25;
      out.normalize();
    };
    ricSparks.minLifeTime = 0.1;
    ricSparks.maxLifeTime = 0.22;
    ricSparks.minSize = 0.02;
    ricSparks.maxSize = 0.055;
    ricSparks.minEmitPower = 4;
    ricSparks.maxEmitPower = 9;
    ricSparks.gravity = new BABYLON.Vector3(0, -9, 0);
    ricSparks.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
    ricSparks.color1 = new BABYLON.Color4(1, 0.95, 0.75, 1);
    ricSparks.color2 = new BABYLON.Color4(1, 0.62, 0.24, 1);
    ricSparks.colorDead = new BABYLON.Color4(0, 0, 0, 0);
    ricSparks.emitRate = 0;
    ricSparks.manualEmitCount = -1;
    ricSparks.updateSpeed = 1 / 60;
    ricSparks.start();

    const streaks = [];
    for (let i = 0; i < 3; i++) {
      const mat = shaderMat("fxStreakMat" + i, "fxTracer", scene);
      streaks.push({ mesh: quad("fxStreak" + i, mat), mat, life: 0 });
    }
    const STREAK_DUR = 0.13;

    function ricochet(point, normal, incoming) {
      if (!point || !normal || !incoming) return;
      const n = normal.clone().normalize();
      const d = incoming.clone().normalize();
      const ref = d.subtract(n.scale(2 * BABYLON.Vector3.Dot(d, n)));
      if (ref.lengthSquared() < 1e-5) return;
      ref.normalize();
      ricPos.copyFrom(point);
      ricDir.copyFrom(ref);
      ricSparks.manualEmitCount = 10;

      const s = streaks.find((x) => x.life <= 0) || streaks[0];
      const len = 1.35;
      const to = point.add(ref.scale(len));
      const x = ref.clone();
      const toCam = camera.position.subtract(point);
      let z = toCam.subtract(x.scale(BABYLON.Vector3.Dot(toCam, x)));
      if (z.lengthSquared() < 1e-6) z = BABYLON.Vector3.Cross(x, BABYLON.Axis.Y);
      z.normalize();
      const y = BABYLON.Vector3.Cross(z, x).normalize();
      fromAxes(x, y, z, s.mesh.rotationQuaternion);
      s.mesh.position.copyFrom(point.add(to.subtract(point).scale(0.5)));
      s.mesh.scaling.set(len, 0.055, 1);
      s.mat.setFloat("uLife", 1);
      s.mesh.setEnabled(true);
      s.life = STREAK_DUR;
    }

    // ---- dropped magazine -------------------------------------------------
    // The reload used to be a label and a bar. A magazine leaves the hand and
    // hits the floor on its own, which sells the 1.45 s anyway.
    const magMat = new BABYLON.StandardMaterial("fxMagMat", scene);
    magMat.diffuseColor = BABYLON.Color3.FromHexString("#33302c");
    magMat.specularColor = BABYLON.Color3.FromHexString("#8a8172");
    magMat.freeze();
    const magMesh = BABYLON.MeshBuilder.CreateBox("fxMag", { width: 0.075, height: 0.19, depth: 0.035 }, scene);
    magMesh.material = magMat;
    magMesh.isPickable = false;
    magMesh.rotationQuaternion = BABYLON.Quaternion.Identity();
    magMesh.setEnabled(false);
    const magState = { life: 0, vel: new BABYLON.Vector3(), spin: new BABYLON.Vector3() };
    const MAG_LIFE = 2.6;

    function dropMag(pos, dir) {
      if (!pos) return;
      magMesh.position.copyFrom(pos);
      magMesh.rotationQuaternion.copyFrom(BABYLON.Quaternion.Identity());
      magState.vel.set((dir ? dir.x : 0) * 0.5, 0.35, (dir ? dir.z : 0) * 0.5);
      magState.spin.set(1.6 + Math.random(), 2.4 + Math.random(), 0.8 + Math.random());
      magState.life = MAG_LIFE;
      magMesh.setEnabled(true);
    }

    // ---- ambient motes ----------------------------------------------------
    // Slow specks across the arena: cheap, and the scene stops looking vacuumed.
    const motes = new BABYLON.ParticleSystem("fxMotes", 260, scene);
    motes.particleTexture = softTexture(scene);
    motes.emitter = new BABYLON.Vector3(0, 3, 0);
    motes.minEmitBox = new BABYLON.Vector3(-22, -3, -22);
    motes.maxEmitBox = new BABYLON.Vector3(22, 9, 22);
    motes.color1 = new BABYLON.Color4(1, 0.96, 0.86, 0.44);
    motes.color2 = new BABYLON.Color4(0.8, 0.76, 0.95, 0.32);
    motes.colorDead = new BABYLON.Color4(0.7, 0.66, 0.85, 0);
    motes.minSize = 0.05;
    motes.maxSize = 0.15;
    motes.minLifeTime = 6;
    motes.maxLifeTime = 12;
    motes.emitRate = 22;
    motes.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    motes.gravity = new BABYLON.Vector3(0.1, -0.02, 0.06);
    motes.updateSpeed = 1 / 30;
    motes.start();
    let ambientOn = true;

    function setAmbient(on) {
      const want = !!on;
      if (want === ambientOn) return;
      ambientOn = want;
      if (want) motes.start(); else motes.stop();
    }

    // ---- shard burst (a fighter coming apart) -----------------------------
    const shardPos = new BABYLON.Vector3();
    const shardCloud = new BABYLON.ParticleSystem("fxShardBurst", 170, scene);
    shardCloud.particleTexture = radialTexture(scene);
    shardCloud.emitter = shardPos;
    shardCloud.startPositionFunction = (wm, out) => out.set(
      shardPos.x + (Math.random() - 0.5) * 0.5,
      shardPos.y + (Math.random() - 0.5) * 1.2,
      shardPos.z + (Math.random() - 0.5) * 0.5
    );
    shardCloud.startDirectionFunction = (wm, out) => {
      out.set(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5);
      out.normalize();
    };
    shardCloud.minLifeTime = 0.35;
    shardCloud.maxLifeTime = 0.85;
    shardCloud.minSize = 0.03;
    shardCloud.maxSize = 0.1;
    shardCloud.minEmitPower = 2.2;
    shardCloud.maxEmitPower = 6;
    shardCloud.gravity = new BABYLON.Vector3(0, -9, 0);
    shardCloud.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
    shardCloud.color1 = new BABYLON.Color4(0.7, 0.5, 1, 1);
    shardCloud.color2 = new BABYLON.Color4(1, 0.97, 0.9, 1);
    shardCloud.colorDead = new BABYLON.Color4(0, 0, 0, 0);
    shardCloud.emitRate = 0;
    shardCloud.manualEmitCount = -1;
    shardCloud.updateSpeed = 1 / 60;
    shardCloud.start();

    function shardBurst(point, hex, count) {
      if (!point) return;
      const c = BABYLON.Color3.FromHexString(hex || "#b58aff");
      shardCloud.color1 = new BABYLON.Color4(c.r, c.g, c.b, 1);
      shardPos.copyFrom(point);
      shardCloud.manualEmitCount = Math.max(4, Math.round(count || 24));
    }

    // ---- grenade blast ----------------------------------------------------
    // A blast reads as light first: an expanding hot ring, a puff of dust and
    // shards, and a real point light so nearby crates and bodies get hit by it.
    const blasts = [];
    for (let i = 0; i < 3; i++) {
      const mat = shaderMat("fxBlastMat" + i, "fxRing", scene);
      const mesh = quad("fxBlast" + i, mat);
      mesh.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      blasts.push({ mesh, mat, life: 0, dur: 0.42 });
    }
    const blastLight = new BABYLON.PointLight("fxBlastLight", new BABYLON.Vector3(0, 1, 0), scene);
    blastLight.diffuse = BABYLON.Color3.FromHexString("#ffb066");
    blastLight.specular = BABYLON.Color3.FromHexString("#ffd9a0");
    blastLight.intensity = 0;
    blastLight.range = 14;
    blastLight.shadowEnabled = false;
    let blastLightLife = 0;

    function explosion(point) {
      if (!point) return;
      const b = blasts.find((x) => x.life <= 0) || blasts[0];
      b.mesh.position.copyFrom(point);
      b.mesh.scaling.setAll(1.1);
      b.mat.setColor3("uTint", BABYLON.Color3.FromHexString("#ffc07a"));
      b.mat.setFloat("uLife", 1);
      b.mesh.setEnabled(true);
      b.life = b.dur;
      dustPuff(point, 26, 2.4);
      shardBurst(point, "#ffb060", 22);
      sparkPos.copyFrom(point);
      sparkDir.set(0, 1, 0);
      sparks.manualEmitCount = 34;
      blastLight.position.copyFrom(point.add(new BABYLON.Vector3(0, 0.9, 0)));
      blastLight.intensity = 16;
      blastLightLife = 0.34;
    }

    // ---- pixel dissolve ---------------------------------------------------
    // The body bursts into a cloud of small cubes that tumble upward and fade,
    // Fortnite-style. One box mesh with thin instances keeps it at one draw.
    const PIXEL_COUNT = 200;
    const pixelMat = new BABYLON.StandardMaterial("fxPixelMat", scene);
    pixelMat.diffuseColor = BABYLON.Color3.Black();
    pixelMat.specularColor = BABYLON.Color3.Black();
    pixelMat.emissiveColor = BABYLON.Color3.FromHexString("#b58aff");
    pixelMat.disableLighting = true;
    pixelMat.backFaceCulling = false;
    const pixelMesh = BABYLON.MeshBuilder.CreateBox("fxPixels", { size: 1 }, scene);
    pixelMesh.material = pixelMat;
    pixelMesh.isPickable = false;
    pixelMesh.setEnabled(false);

    const pix = {
      live: false,
      t: 0,
      dur: 1.05,
      p: new Float32Array(PIXEL_COUNT * 3),
      v: new Float32Array(PIXEL_COUNT * 3),
      spin: new Float32Array(PIXEL_COUNT * 3),
      size: new Float32Array(PIXEL_COUNT),
      phase: new Float32Array(PIXEL_COUNT),
      mat: new Float32Array(PIXEL_COUNT * 16),
    };
    const pixScale = new BABYLON.Vector3();
    const pixPos = new BABYLON.Vector3();
    const pixQ = new BABYLON.Quaternion();
    const pixM = new BABYLON.Matrix();

    function dissolve(point, hex) {
      if (!point || !pixelMesh.thinInstanceSetBuffer) return;
      pixelMat.emissiveColor = BABYLON.Color3.FromHexString(hex || "#b58aff");
      pixelMat.alpha = 1;
      for (let i = 0; i < PIXEL_COUNT; i++) {
        const a = Math.random() * Math.PI * 2;
        const radio = Math.random();
        const h = Math.random();
        // Denser around the torso, thinner at the arms and head, so the cloud
        // reads as a person rather than a box of confetti.
        const torso = h > 0.32 && h < 0.82;
        const spread = torso ? 0.28 : 0.15;
        pix.p[i * 3] = point.x + Math.cos(a) * spread * radio;
        pix.p[i * 3 + 1] = point.y + 0.05 + h * 1.7;
        pix.p[i * 3 + 2] = point.z + Math.sin(a) * (torso ? 0.17 : 0.12) * radio;
        pix.v[i * 3] = Math.cos(a) * (0.1 + Math.random() * 0.45);
        pix.v[i * 3 + 1] = 0.45 + Math.random() * 1.1;
        pix.v[i * 3 + 2] = Math.sin(a) * (0.1 + Math.random() * 0.45);
        pix.spin[i * 3] = (Math.random() - 0.5) * 4;
        pix.spin[i * 3 + 1] = (Math.random() - 0.5) * 4;
        pix.spin[i * 3 + 2] = (Math.random() - 0.5) * 4;
        pix.size[i] = 0.03 + Math.random() * 0.05;
        pix.phase[i] = Math.random() * 6.283;
      }
      pix.t = 0;
      pix.live = true;
      pixelMesh.setEnabled(true);
    }

    const FLASH_DUR = 0.055;
    const TRACER_DUR = 0.065;
    let flashLife = 0;
    let flashMax = FLASH_DUR;
    let flashScale = 0.5;
    let tracerLife = 0;

    // `profile` comes from js/weapon-pose.js: each weapon class gets its own
    // flash size, length and tint instead of one rifle star for everything.
    function muzzleFlash(pos, seed, profile) {
      const def = profile || {};
      flashScale = def.scale == null ? 0.5 : def.scale;
      flashMax = FLASH_DUR * (def.life == null ? 1 : def.life);
      flash.position.copyFrom(pos);
      flash.scaling.setAll(flashScale);
      flash.setEnabled(true);
      flashMat.setFloat("uSeed", seed % 6.283);
      flashMat.setFloat("uLife", 1);
      flashMat.setColor3("uTint", def.tint ? BABYLON.Color3.FromHexString(def.tint) : BABYLON.Color3.White());
      flashLife = flashMax;
    }

    function shotTracer(from, to, tint) {
      const dir = to.subtract(from);
      const len = dir.length();
      if (len < 0.12) return;
      const x = dir.scale(1 / len);
      const toCam = camera.position.subtract(from);
      let z = toCam.subtract(x.scale(BABYLON.Vector3.Dot(toCam, x)));
      if (z.lengthSquared() < 1e-6) z = BABYLON.Vector3.Cross(x, BABYLON.Axis.Y);
      z.normalize();
      const y = BABYLON.Vector3.Cross(z, x).normalize();
      fromAxes(x, y, z, tracer.rotationQuaternion);
      tracer.position.copyFrom(from.add(dir.scale(0.5)));
      tracer.scaling.set(len, 0.085, 1);
      tracerMat.setColor3("uTint", tint ? BABYLON.Color3.FromHexString(tint) : BABYLON.Color3.White());
      tracerMat.setFloat("uLife", 1);
      tracer.setEnabled(true);
      tracerLife = TRACER_DUR;
    }

    /** `kind` picks the surface response; `hex` overrides the tint for body hits. */
    function impactBurst(point, normal, kind, hex) {
      const def = SURFACE[kind] || SURFACE.stone;
      const n = normal.clone().normalize();
      sparkPos.copyFrom(point);
      sparkDir.copyFrom(n);
      sparks.manualEmitCount = def.count;
      sparks.color1 = new BABYLON.Color4(def.hot[0], def.hot[1], def.hot[2], 1);
      sparks.color2 = new BABYLON.Color4(def.cool[0], def.cool[1], def.cool[2], 1);

      if (hex) {
        const c = BABYLON.Color3.FromHexString(hex);
        sparks.color1 = new BABYLON.Color4(c.r, c.g, c.b, 1);
        sparks.color2 = new BABYLON.Color4(1, 0.95, 0.9, 1);
        tintCol.set(c.r, c.g, c.b);
      } else {
        tintCol.set(def.tint[0], def.tint[1], def.tint[2]);
      }

      const ring = rings.find((r) => r.life <= 0) || rings[0];
      ring.life = ring.dur;
      ring.mesh.position.copyFrom(point.add(n.scale(0.01)));
      ring.mesh.scaling.setAll(0.28);
      ring.mat.setColor3("uTint", tintCol);
      ring.mat.setFloat("uLife", 1);
      ring.mesh.setEnabled(true);

      if (def.dust > 0) dustPuff(point, 4 + Math.round(6 * def.dust), 0.55 + def.dust);
    }

    function update(dt) {
      if (pix.live) {
        pix.t += dt;
        const k = Math.min(pix.t / pix.dur, 1);
        pixelMat.alpha = 1 - k * k;
        const arr = pix.mat;
        for (let i = 0; i < PIXEL_COUNT; i++) {
          const swirl = pix.t * 2.3 + pix.phase[i];
          pixPos.set(
            pix.p[i * 3] + pix.v[i * 3] * pix.t + Math.cos(swirl) * 0.12 * k,
            pix.p[i * 3 + 1] + pix.v[i * 3 + 1] * pix.t - 0.4 * pix.t * pix.t,
            pix.p[i * 3 + 2] + pix.v[i * 3 + 2] * pix.t + Math.sin(swirl) * 0.12 * k
          );
          const s = pix.size[i] * (1 - 0.6 * k);
          pixScale.set(s, s, s);
          BABYLON.Quaternion.RotationYawPitchRollToRef(
            pix.spin[i * 3] * pix.t,
            pix.spin[i * 3 + 1] * pix.t,
            pix.spin[i * 3 + 2] * pix.t,
            pixQ
          );
          BABYLON.Matrix.ComposeToRef(pixScale, pixQ, pixPos, pixM);
          pixM.copyToArray(arr, i * 16);
        }
        pixelMesh.thinInstanceSetBuffer("matrix", arr, 16, false);
        if (k >= 1) {
          pix.live = false;
          pixelMesh.setEnabled(false);
        }
      }
      for (const b of blasts) {
        if (b.life <= 0) continue;
        b.life -= dt;
        const k = Math.max(b.life / b.dur, 0);
        b.mesh.scaling.setAll(1.1 + (1 - k) * 6.2);
        b.mat.setFloat("uLife", k * k);
        if (b.life <= 0) b.mesh.setEnabled(false);
      }
      if (blastLightLife > 0) {
        blastLightLife -= dt;
        const k = Math.max(blastLightLife / 0.34, 0);
        blastLight.intensity = 16 * k * k;
      } else if (blastLight.intensity !== 0) blastLight.intensity = 0;
      if (flashLife > 0) {
        flashLife -= dt;
        const k = Math.max(flashLife / flashMax, 0);
        flashMat.setFloat("uLife", k * k);
        flash.scaling.setAll(flashScale * (0.9 + 0.9 * (1 - k)));
        if (flashLife <= 0) flash.setEnabled(false);
      }
      if (tracerLife > 0) {
        tracerLife -= dt;
        tracerMat.setFloat("uLife", Math.max(tracerLife / TRACER_DUR, 0));
        if (tracerLife <= 0) tracer.setEnabled(false);
      }
      for (const r of rings) {
        if (r.life <= 0) continue;
        r.life -= dt;
        const k = Math.max(r.life / r.dur, 0);
        r.mat.setFloat("uLife", k);
        r.mesh.scaling.setAll(0.28 + 1.05 * (1 - k));
        if (r.life <= 0) r.mesh.setEnabled(false);
      }
      for (const s of streaks) {
        if (s.life <= 0) continue;
        s.life -= dt;
        s.mat.setFloat("uLife", Math.max(s.life / STREAK_DUR, 0));
        if (s.life <= 0) s.mesh.setEnabled(false);
      }
      if (magState.life > 0) {
        magState.life -= dt;
        magState.vel.y -= 16 * dt;
        const mp = magMesh.position;
        mp.x += magState.vel.x * dt;
        mp.y += magState.vel.y * dt;
        mp.z += magState.vel.z * dt;
        BABYLON.Quaternion.RotationYawPitchRollToRef(magState.spin.x * dt, magState.spin.y * dt, magState.spin.z * dt, spinQ);
        magMesh.rotationQuaternion.multiplyInPlace(spinQ);
        if (mp.y < 0.1) {
          mp.y = 0.1;
          magState.vel.y = Math.abs(magState.vel.y) > 0.8 ? -magState.vel.y * 0.22 : 0;
          magState.vel.x *= 0.5;
          magState.vel.z *= 0.5;
          magState.spin.scaleInPlace(0.5);
        }
        if (magState.life <= 0) magMesh.setEnabled(false);
      }
      for (const s of shells) {
        if (s.life <= 0) continue;
        s.life -= dt;
        if (s.life <= 0) { s.mesh.setEnabled(false); continue; }
        s.vel.y -= 19 * dt;
        const p = s.mesh.position;
        p.x += s.vel.x * dt;
        p.y += s.vel.y * dt;
        p.z += s.vel.z * dt;
        BABYLON.Quaternion.RotationYawPitchRollToRef(s.spin.x * dt, s.spin.y * dt, s.spin.z * dt, spinQ);
        s.mesh.rotationQuaternion.multiplyInPlace(spinQ);
        if (p.y < 0.03) {
          p.y = 0.03;
          s.vel.y = Math.abs(s.vel.y) > 0.6 ? -s.vel.y * 0.32 : 0;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.spin.scaleInPlace(0.6);
        }
      }
    }

    return {
      muzzleFlash, shotTracer, impactBurst, dustPuff, shardBurst, ejectShell,
      ricochet, dropMag, explosion, dissolve, setAmbient, update, alignZ, sparks,
    };
  }

  window.createFx = create;
})();
