// Lobby operator stage: a small unlit set that replaces the arena while the
// player is in the menu, plus a slow hero camera that frames the operator.
//
// It is deliberately cheap: ~15 meshes, no lights of its own, no extra render
// target and no shaders, so the lobby draws less than the arena it hides. The
// arena, the bots and the weapon dummies are switched off for the menu and
// switched back on, unchanged, the moment the player deploys.
(() => {
  "use strict";

  const REST_ANGLE = 0.42;   // camera's resting angle around the operator (rad)
  const DRIFT = 0.14;        // slow side-to-side travel, so he is never frozen
  const DIST = 3.95;
  const EYE = 1.5;

  // Flat unlit colour: no lights are involved, so the set costs one draw each.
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

  // Soft radial falloff, painted once into a 64px texture: contact shadow and
  // backdrop haze are the same trick with different colours.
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

    // No extra lights. The stage re-aims the scene's own sun and fill: two
    // existing lights cost nothing, where two new ones would add a lighting
    // pass to every material in the match. Both are restored on deploy.
    const hemi = lights.hemi;
    const sun = lights.sun;
    const fill = lights.fill;
    const saved = {
      hemi: hemi && hemi.intensity,
      sun: sun && { intensity: sun.intensity, diffuse: sun.diffuse.clone(), direction: sun.direction.clone() },
      fill: fill && { intensity: fill.intensity, diffuse: fill.diffuse.clone(), direction: fill.direction.clone() },
    };

    function studio(on) {
      if (!hemi || !sun || !fill) return;
      if (on) {
        hemi.intensity = 0.34;
        sun.intensity = 1.8;
        sun.diffuse = new BABYLON.Color3(0.72, 0.5, 1);   // violet rim from behind
        sun.direction.set(0.35, -0.45, 0.85);
        fill.intensity = 2.2;
        fill.diffuse = new BABYLON.Color3(0.95, 0.94, 1); // cool key from the front
        fill.direction.set(-0.5, -0.55, -0.7);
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

    function add(mesh, material) {
      mesh.material = material;
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.metadata = { showcase: true };
      mesh.freezeWorldMatrix();
      stage.push(mesh);
      return mesh;
    }

    // ---- set ---------------------------------------------------------------
    const floorMat = unlit(scene, "scFloorMat", "#0b0a13");
    const floor = BABYLON.MeshBuilder.CreateDisc("scFloor", { radius: 17, tessellation: 32 }, scene);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(sx, 0.002, sz);
    add(floor, floorMat);

    // The pool of light under him, then the platform itself.
    const pool = BABYLON.MeshBuilder.CreateDisc("scPool", { radius: 3.4, tessellation: 48 }, scene);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(sx, 0.006, sz);
    add(pool, unlit(scene, "scPoolMat", "#6b4fa8", 0.2));

    const platform = BABYLON.MeshBuilder.CreateDisc("scPlatform", { radius: 2.05, tessellation: 48 }, scene);
    platform.rotation.x = -Math.PI / 2;
    platform.position.set(sx, 0.009, sz);
    add(platform, unlit(scene, "scPlatformMat", "#171227"));

    // Light, not wireframe: thin, low-alpha rings instead of a hard white lip.
    const lipMat = unlit(scene, "scLipMat", "#d8c2ff", 0.4);
    const lip = BABYLON.MeshBuilder.CreateTorus("scLip", { diameter: 4.1, thickness: 0.03, tessellation: 64 }, scene);
    lip.position.set(sx, 0.02, sz);
    add(lip, lipMat);

    const innerMat = unlit(scene, "scInnerMat", "#b58aff", 0.22);
    const inner = BABYLON.MeshBuilder.CreateTorus("scInner", { diameter: 2.6, thickness: 0.012, tessellation: 64 }, scene);
    inner.position.set(sx, 0.012, sz);
    add(inner, innerMat);

    // Room shell: one inside-out cylinder, so the arena never shows through.
    const shell = BABYLON.MeshBuilder.CreateCylinder("scShell", {
      diameter: 30, height: 18, tessellation: 32, sideOrientation: BABYLON.Mesh.BACKSIDE,
    }, scene);
    shell.position.set(sx, 8.2, sz);
    add(shell, unlit(scene, "scShellMat", "#0a0912"));

    // Vertical light bars around the back: depth without a single extra light.
    // Soft haze behind him: one additive plane, so the black room has depth.
    const hazeMat = new BABYLON.StandardMaterial("scHazeMat", scene);
    hazeMat.disableLighting = true;
    hazeMat.diffuseColor = BABYLON.Color3.White();
    hazeMat.diffuseTexture = radialTexture(scene, "scHaze", [
      [0, "rgba(150,110,240,0.5)"],
      [0.45, "rgba(110,80,190,0.2)"],
      [1, "rgba(80,60,150,0)"],
    ]);
    hazeMat.diffuseTexture.hasAlpha = true;
    hazeMat.useAlphaFromDiffuseTexture = true;
    hazeMat.alphaMode = BABYLON.Engine.ALPHA_ADD;
    hazeMat.specularColor = BABYLON.Color3.Black();
    hazeMat.freeze();
    const haze = BABYLON.MeshBuilder.CreatePlane("scHazePlane", { width: 13, height: 13 }, scene);
    haze.position.set(sx, 2.7, sz - 7.6);
    add(haze, hazeMat);

    // Ground blob: keeps the feet planted instead of hovering on the disc.
    const blobMat = new BABYLON.StandardMaterial("scBlobMat", scene);
    blobMat.disableLighting = true;
    blobMat.diffuseColor = BABYLON.Color3.White();
    blobMat.diffuseTexture = radialTexture(scene, "scBlob", [
      [0, "rgba(0,0,0,0.68)"],
      [0.5, "rgba(0,0,0,0.36)"],
      [1, "rgba(0,0,0,0)"],
    ]);
    blobMat.diffuseTexture.hasAlpha = true;
    blobMat.useAlphaFromDiffuseTexture = true;
    blobMat.specularColor = BABYLON.Color3.Black();
    blobMat.freeze();
    const blob = BABYLON.MeshBuilder.CreateDisc("scBlob", { radius: 0.95, tessellation: 32 }, scene);
    blob.rotation.x = -Math.PI / 2;
    blob.position.set(sx, 0.014, sz);
    add(blob, blobMat);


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
        studio(true);
      } else {
        for (const m of hidden) m.setEnabled(true);
        hidden = [];
        for (const m of stage) m.setEnabled(false);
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

      // Hero framing: low three-quarter front, drifting a few degrees so the
      // shot breathes without ever looking like a turntable.
      const target = new BABYLON.Vector3(sx - 0.3, 1.0, sz);
      const a = REST_ANGLE + Math.sin(t * 0.27) * DRIFT;
      camera.position.set(
        target.x + Math.sin(a) * DIST,
        EYE + Math.sin(t * 0.19) * 0.05,
        target.z + Math.cos(a) * DIST
      );
      camera.setTarget(target);

      // Ring pulse and orbiting splinters: the only per-frame work in here.
      lipMat.alpha = 0.34 + Math.sin(t * 1.1) * 0.1;
      innerMat.alpha = 0.18 + Math.sin(t * 1.1 + 1.6) * 0.07;
    }

    return {
      update,
      state: () => ({ lobby: !!inLobby, stageMeshes: stage.length, hidden: hidden.length }),
    };
  }

  window.createShowcase = create;
})();
