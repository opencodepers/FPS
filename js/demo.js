// Namaqualand test map: a ~2x arena-sized outdoor space built from Poly Haven's
// CC0 Namaqualand scans (local copies under assets/nama, see .freebuff/nama-dl.mjs).
//
// This page is deliberately standalone: it shares the engine and the palette with
// Shatter Sling but none of the match systems, so the map can be walked, judged
// and reworked without touching gameplay.
(() => {
  "use strict";

  const WIDTH = 92;                 // arena floor is 46, so 2x across
  const EYE = 1.75;
  // ?noopt=1 turns the culling/static-batching pass off, so the cost can be
  // measured against the same scene instead of against a different one.
  const OPT = !/[?&]noopt=1/.test(location.search);
  const canvas = document.getElementById("demo-canvas");
  const statsEl = document.getElementById("dm-stats");
  const hintEl = document.getElementById("dm-hint");
  const loadingEl = document.getElementById("dm-loading");
  const fillEl = document.getElementById("dm-fill");
  const statusEl = document.getElementById("dm-status");

  const engine = new BABYLON.Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true }, true);
  const scene = new BABYLON.Scene(engine);
  scene.skipPointerMovePicking = true;

  const SKY_TOP = "#6f9fd0";
  const SKY_LOW = "#e8e2d4";
  scene.clearColor = BABYLON.Color4.FromHexString(SKY_LOW + "ff");
  scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
  scene.fogColor = BABYLON.Color3.FromHexString(SKY_LOW);
  // Light haze only: the old density washed the rim cliffs out to grey plates.
  scene.fogDensity = 0.0016;
  // The scans are PBR, so they need real image-based light or they read as flat
  // grey plaster. Goegap is the Namaqualand sky the collection was shot under.
  scene.environmentTexture = new BABYLON.HDRCubeTexture("assets/nama/hdri/goegap_2k.hdr", scene, 512);
  scene.environmentIntensity = 0.9;
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.exposure = 1.05;
  scene.collisionsEnabled = true;

  // ---- camera ------------------------------------------------------------
  const camera = new BABYLON.UniversalCamera("cam", new BABYLON.Vector3(0, EYE, 42), scene);
  camera.minZ = 0.08;
  camera.maxZ = 520;
  camera.fov = 0.95;
  camera.checkCollisions = true;
  camera.applyGravity = false;      // own vertical handling, so fly mode is trivial
  camera.ellipsoid = new BABYLON.Vector3(0.42, 0.9, 0.42);
  camera.ellipsoidOffset = new BABYLON.Vector3(0, 0.9, 0);
  camera.inputs.clear();            // pointer lock + own keys instead of camera dragging
  camera.rotation.set(-0.06, Math.PI, 0);

  let yaw = Math.PI;
  let pitch = -0.06;
  let vy = 0;
  let grounded = true;
  let flying = false;

  const keys = Object.create(null);
  addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (e.code === "KeyV") { flying = !flying; vy = 0; }
    if (e.code === "KeyG" && quality) quality.cycle();
    if (e.code === "KeyR") { camera.position.set(0, EYE, 42); vy = 0; }
    if (["Space", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  });
  addEventListener("keyup", (e) => { keys[e.code] = false; });
  addEventListener("blur", () => { for (const k in keys) keys[k] = false; });

  canvas.addEventListener("click", () => {
    if (document.pointerLockElement !== canvas) canvas.requestPointerLock();
  });
  document.addEventListener("pointerlockchange", () => {
    hintEl.classList.toggle("is-gone", document.pointerLockElement === canvas);
  });
  addEventListener("mousemove", (e) => {
    if (document.pointerLockElement !== canvas) return;
    yaw += e.movementX * 0.0022;
    pitch = Math.max(-1.45, Math.min(1.45, pitch + e.movementY * 0.0022));
  });

  // ---- light and sky -----------------------------------------------------
  const hemi = new BABYLON.HemisphericLight("hemi", new BABYLON.Vector3(0.15, 1, 0.1), scene);
  hemi.intensity = 0.5;
  hemi.diffuse = BABYLON.Color3.FromHexString("#d6e6f7");
  hemi.groundColor = BABYLON.Color3.FromHexString("#8a7455");

  // Light travels away from +z, so the sun sits behind the spawn view and the
  // rocks are lit rather than silhouetted.
  const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(0.35, -1, -0.6), scene);
  sun.position = new BABYLON.Vector3(-26, 58, 44);
  sun.intensity = 2.1;
  sun.diffuse = BABYLON.Color3.FromHexString("#fff1d6");

  const shadows = new BABYLON.ShadowGenerator(1024, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = BABYLON.ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.012;

  // The same three rendering profiles the match uses, with `env: false`: this
  // map already has a real HDR environment (Goegap) and its PBR scans are lit
  // from it, so the pipeline must not replace it with the baked probe. What it
  // does take is the camera work — bloom, grade, grain, SSAO, vignette, FXAA —
  // and the resolution ladder. G cycles the profile, ?quality= picks one.
  const quality = window.createQuality
    ? window.createQuality(scene, camera, { engine, shadows, env: false, defaultProfile: "low" })
    : null;
  window.__quality = quality;

  // The same Goegap HDR that lights the scans is the sky: a gradient dome never
  // matched the environment and read as flat grey behind the ridge.
  const sky = BABYLON.MeshBuilder.CreateBox("skyBox", { size: 900 }, scene);
  sky.infiniteDistance = true;
  sky.isPickable = false;
  const skyMat = new BABYLON.StandardMaterial("skyMat", scene);
  skyMat.backFaceCulling = false;
  skyMat.disableLighting = true;
  skyMat.reflectionTexture = scene.environmentTexture;
  skyMat.reflectionTexture.coordinatesMode = BABYLON.Texture.SKYBOX_MODE;
  skyMat.diffuseColor = BABYLON.Color3.Black();
  skyMat.specularColor = BABYLON.Color3.Black();
  // Until the HDR is ready the sky is a flat dusk blue instead of black, so a
  // slow decode never reads as a black screen.
  skyMat.emissiveColor = BABYLON.Color3.FromHexString(SKY_TOP).scale(0.35);
  const skyWait = setInterval(() => {
    if (!scene.environmentTexture || scene.environmentTexture.isReady()) {
      skyMat.emissiveColor = BABYLON.Color3.Black();
      clearInterval(skyWait);
    }
  }, 250);
  sky.material = skyMat;

  // Deterministic layout: same map every load, so shots and tweaks are comparable.
  const rng = (() => {
    let s = 20261202;
    return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  })();

  // ---- ground ------------------------------------------------------------
  // One tiled scan reads as a repeating orange carpet, so the floor is built in
  // layers: base sand, a second sand layer at a very different tiling to break
  // the repeat, flat rock strata where the sand has blown off, and gravel/pebble
  // detail. The collision floor stays flat; only the dressing varies.
  function sandTexture(file, scale) {
    const t = new BABYLON.Texture(file, scene);
    t.uScale = scale;
    t.vScale = scale;
    t.anisotropicFilteringLevel = 8;
    return t;
  }

  const ground = BABYLON.MeshBuilder.CreateGround("sand", { width: WIDTH, height: WIDTH, subdivisions: 2 }, scene);
  ground.checkCollisions = true;
  ground.receiveShadows = true;
  const sandMat = new BABYLON.PBRMaterial("sandMat", scene);
  // Macro tiling first (7-8 m per tile) so the sand's own colour variation spans
  // the map, then the fine grain comes from the detail layer below.
  sandMat.albedoTexture = sandTexture("assets/nama/tex/gravelly_sand_diffuse.jpg", 12);
  sandMat.bumpTexture = sandTexture("assets/nama/tex/gravelly_sand_nor_gl.jpg", 16);
  sandMat.bumpTexture.level = 1.1;
  sandMat.albedoColor = BABYLON.Color3.FromHexString("#d9c7ad");   // calmer than raw scan
  sandMat.metallic = 0;
  sandMat.roughness = 0.97;
  sandMat.environmentIntensity = 0;
  ground.material = sandMat;

  // Second sand pass at ~4x the tiling: kills the obvious repeat without another
  // texture, and darkens hollows a little.
  const detail = BABYLON.MeshBuilder.CreateGround("sandDetail", { width: WIDTH, height: WIDTH, subdivisions: 1 }, scene);
  detail.position.y = 0.012;
  detail.receiveShadows = true;
  const detailMat = new BABYLON.StandardMaterial("sandDetailMat", scene);
  detailMat.diffuseTexture = sandTexture("assets/nama/tex/gravelly_sand_diffuse.jpg", 38);
  detailMat.diffuseColor = BABYLON.Color3.FromHexString("#b09a7f");
  detailMat.alpha = 0.55;
  detailMat.specularColor = BABYLON.Color3.Black();
  detailMat.backFaceCulling = false;
  detail.material = detailMat;

  // Exposed rock strata: flat discs of the cliff scan, softened by a noise mask
  // so the edge does not read as a circle.
  const rockTex = new BABYLON.Texture("assets/nama/tex/rock_face_diffuse.jpg", scene);
  rockTex.uScale = 2.5;
  rockTex.vScale = 2.5;
  const patchMat = new BABYLON.StandardMaterial("rockPatchMat", scene);
  patchMat.diffuseTexture = rockTex;
  patchMat.specularColor = BABYLON.Color3.Black();
  patchMat.diffuseColor = BABYLON.Color3.FromHexString("#9c8b76");
  patchMat.alpha = 0.92;
  patchMat.backFaceCulling = false;

  // Loose rock is drawn as small slabs under the big formations rather than as
  // flat discs, which read as oil slicks on the sand.
  const patches = [
    [0, 0, 7], [20, 15, 5], [-22, 15, 5], [15, -24, 4], [-17, -19, 5], [32, 29, 4],
  ];
  for (const [x, z, n] of patches) {
    for (let i = 0; i < n; i++) {
      const slab = BABYLON.MeshBuilder.CreateDisc("slab", { radius: 0.9 + rng() * 1.6, tessellation: 9 }, scene);
      slab.rotation.x = Math.PI / 2;
      slab.rotation.y = rng() * Math.PI;
      slab.scaling.set((0.7 + rng()) * 1.4, 0.6 + rng() * 0.7, 1);
      slab.position.set(x + (rng() - 0.5) * 9, 0.015, z + (rng() - 0.5) * 9);
      slab.material = patchMat;
      slab.receiveShadows = true;
      slab.isPickable = false;
    }
  }

  // Soft blotches of darker sand, masked by a generated noise texture: the last
  // layer that stops the floor reading as one flat orange sheet.
  const blotch = new BABYLON.DynamicTexture("blotch", { width: 512, height: 512 }, scene, false);
  {
    const ctx = blotch.getContext();
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 120; i++) {
      const x = rng() * 512;
      const y = rng() * 512;
      const r = 12 + rng() * 64;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.5)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    blotch.update();
  }
  const blotchMat = new BABYLON.StandardMaterial("blotchMat", scene);
  blotchMat.diffuseTexture = sandTexture("assets/nama/tex/gravelly_sand_diffuse.jpg", 5);
  blotchMat.opacityTexture = blotch;
  blotchMat.opacityTexture.getAlphaFromRGB = true;
  blotchMat.opacityTexture.uScale = 2;
  blotchMat.opacityTexture.vScale = 2;
  blotchMat.diffuseColor = BABYLON.Color3.FromHexString("#7d6a55");
  blotchMat.specularColor = BABYLON.Color3.Black();
  const blotchGround = BABYLON.MeshBuilder.CreateGround("sandBlotch", { width: WIDTH, height: WIDTH, subdivisions: 1 }, scene);
  blotchGround.position.y = 0.02;
  blotchGround.material = blotchMat;
  blotchGround.receiveShadows = true;
  blotchGround.isPickable = false;

  // Pebbles: cheap polyhedra, not scans.
  const pebbleMat = new BABYLON.StandardMaterial("pebbleMat", scene);
  pebbleMat.diffuseColor = BABYLON.Color3.FromHexString("#5f5346");
  pebbleMat.specularColor = BABYLON.Color3.Black();
  const pebble = BABYLON.MeshBuilder.CreatePolyhedron("peb", { type: 3, size: 0.1 }, scene);
  pebble.material = pebbleMat;
  pebble.isPickable = false;
  pebble.setEnabled(false);
  // Scattered around the rock formations, not evenly over the sand.
  const pebCentres = [[0, 0], [14, 16], [-14, 16], [18, -19], [-21, -13], [6, 37], [31, 31], [27, 3]];
  for (let i = 0; i < 90; i++) {
    const c = pebCentres[i % pebCentres.length];
    const p = pebble.createInstance("peb" + i);
    const a = rng() * Math.PI * 2;
    const r = 1 + rng() * 6;
    p.position.set(c[0] + Math.sin(a) * r, 0.02, c[1] + Math.cos(a) * r);
    p.scaling.setAll(0.35 + rng() * 0.9);
    p.rotation.y = rng() * Math.PI;
  }

  // Invisible ring so nobody walks off the scanned edge.
  const wallMat = new BABYLON.StandardMaterial("wallMat", scene);
  wallMat.alpha = 0;
  for (let i = 0; i < 4; i++) {
    const wall = BABYLON.MeshBuilder.CreateBox("bound" + i, { width: WIDTH + 8, height: 30, depth: 2 }, scene);
    wall.material = wallMat;
    wall.isVisible = false;
    wall.checkCollisions = true;
    wall.position.set(i < 2 ? 0 : (i === 2 ? -1 : 1) * (WIDTH / 2 + 1), 15, i < 2 ? (i === 0 ? -1 : 1) * (WIDTH / 2 + 1) : 0);
    if (i >= 2) { wall.rotation.y = Math.PI / 2; wall.scaling.x = 1; }
  }

  // ---- props -------------------------------------------------------------
  // height = the real-world size it is scaled to, not the scan's native units.
  const PROPS = [
    // maxWidth keeps a scan from being scaled into a wall: a cliff is ~40 m wide
    // natively, so scaling it to 12 m tall also made it 50 m across.
    { slug: "namaqualand_boulder_02", height: 2.4, maxWidth: 4.4, cells: 14, solid: true, shadow: true, far: 150 },
    { slug: "namaqualand_boulder_04", height: 1.9, maxWidth: 3.6, cells: 12, solid: true, shadow: true, far: 150 },
    { slug: "namaqualand_boulders_01", height: 2.8, maxWidth: 7.5, cells: 6, solid: true, shadow: true, far: 170 },
    { slug: "quiver_tree_01", height: 6.4, maxWidth: 4.2, cells: 6, solid: true, shadow: true, far: 220 },
    { slug: "wild_rooibos_bush", height: 1.3, maxWidth: 2.6, solid: false, shadow: true, far: 90 },
    { slug: "crystalline_iceplant", height: 0.5, maxWidth: 1.6, solid: false, shadow: false, far: 55 },
    { slug: "namaqualand_cliff_01", height: 9, maxWidth: 17, solid: true, shadow: false, far: 260 },
    { slug: "namaqualand_cliff_02", height: 12, maxWidth: 21, solid: true, shadow: false, far: 260 },
  ];

  const protos = new Map();
  let instanceCount = 0;

  function prepare(task, def) {
    const root = task.loadedMeshes[0];
    root.computeWorldMatrix(true);
    const bb = root.getHierarchyBoundingVectors(true);
    const native = Math.max(bb.max.y - bb.min.y, 1e-3);
    const footprint = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-3);
    const s = Math.min(def.height / native, (def.maxWidth || 1e9) / footprint);
    root.scaling.scaleInPlace(s);
    root.computeWorldMatrix(true);
    const bb2 = root.getHierarchyBoundingVectors(true);

    const wrap = new BABYLON.TransformNode("proto_" + def.slug, scene);
    root.parent = wrap;
    root.position.y -= bb2.min.y;
    for (const mesh of root.getChildMeshes(false)) {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      // These are photogrammetry scans: a single rock is ~100k triangles, and the
      // map places dozens of them. Decimate the dense ones once, before cloning.
      // Never decimate alpha foliage: the simplifier wrecks its UVs and the
      // leaves render as black blobs.
      const mat = mesh.material;
      const foliage = mat && ((mat.needAlphaTesting && mat.needAlphaTesting()) || (mat.needAlphaBlending && mat.needAlphaBlending()));
      if (foliage) {
        // Leaf cards import one-sided and unlit, which renders as black clumps.
        mat.backFaceCulling = false;
        mat.twoSidedLighting = true;
        mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
        mat.useAlphaFromAlbedoTexture = true;
        mat.alphaCutOff = 0.4;
        if (mat.albedoTexture) mat.albedoTexture.hasAlpha = true;
        if (mat.albedoTexture) mat.albedoTexture.getAlphaFromRGB = false;
      }
      if (!foliage && mesh.getTotalVertices() > 40000) {
        try { mesh.simplify([{ quality: 0.24, distance: 80 }], false); } catch (err) { console.warn("simplify skipped", def.slug, err); }
      }
      if (def.shadow && shadows) shadows.addShadowCaster(mesh, false);
    }
    const r = Math.max(bb2.max.x - bb2.min.x, bb2.max.z - bb2.min.z) / 2;
    return { wrap, radius: r, height: (bb2.max.y - bb2.min.y) || def.height };
  }

  function place(def, x, z, jitter = 1, mul = 1) {
    const proto = protos.get(def.slug);
    if (!proto) return;
    const k = (0.82 + rng() * 0.42 * jitter) * mul;
    // false = clone the children too; passing true here produced empty instances
    // and left the prototype itself sitting at the map centre.
    const node = proto.wrap.clone("p" + (instanceCount++) + "_" + def.slug, null, false);
    node.position.set(x, 0, z);
    node.rotation.y = rng() * Math.PI * 2;
    node.scaling.setAll(k);
    if (OPT) { node.computeWorldMatrix(true); freezeProp(node, def); }
    if (def.solid) {
      const h = proto.height * k;
      const body = BABYLON.MeshBuilder.CreateCylinder("c" + instanceCount, {
        diameterTop: proto.radius * k * 1.5,
        diameterBottom: proto.radius * k * 1.8,
        height: h,
        tessellation: 8,
      }, scene);
      body.position.set(x, h / 2, z);
      body.isVisible = false;
      body.checkCollisions = true;
      body.isPickable = false;
    }
  }

  // Nothing in this map moves, so every transform, material and bound can be
  // frozen once instead of being rebuilt per frame. What is left is culling:
  // frustum rejection every frame, hidden small props beyond their LOD distance,
  // and hardware occlusion for the big occluders (cliffs, boulders, trees).
  function freezeProp(node, def) {
    for (const mesh of node.getChildMeshes(false)) {
      if (def.far) mesh.addLODLevel(def.far, null);
      if (def.solid) mesh.occlusionType = BABYLON.AbstractMesh.OCCLUSION_TYPE_OPTIMISTIC;
      mesh.cullingStrategy = BABYLON.AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
      mesh.refreshBoundingInfo();
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      if (mesh.material) mesh.material.freeze();
    }
    node.freezeWorldMatrix();
  }

  // ---- designed layout ---------------------------------------------------
  // One hand-placed half, mirrored into all four quadrants, instead of random
  // scatter: a central landmark to fight around, base walls that push players
  // inward, a pod per quadrant that splits each half into two lanes, flank cover
  // for rotations, and a perimeter rim. Coordinates are metres from centre.
  const HALF_PLAN = [
    // Centre: a ring of low cover, open in the middle. Not one landmark rock:
    // a ring gives four approaches and something to circle behind.
    ["namaqualand_boulder_04", 6.4, 0, 1.0],
    ["namaqualand_boulder_04", 4.6, 4.6, 1.0],
    ["namaqualand_boulder_04", 0, 6.4, 1.0],
    // Long ridge on each side: a hard lane edge from base to base.
    ["namaqualand_cliff_01", 25, -13, 1.0],
    ["namaqualand_cliff_01", 25, 13, 1.0],
    // Corner outcrop: the high, readable landmark of each quadrant.
    ["namaqualand_boulders_01", 31, 31, 1.15],
    ["namaqualand_boulder_02", 27, 29, 1.0],
    ["namaqualand_boulder_02", 33, 26, 1.0],
    // Mid pod: chest-high cover splitting each half into two lanes.
    ["namaqualand_boulder_02", 13, 13, 1.05],
    ["namaqualand_boulder_04", 16.5, 15.5, 1.0],
    // Base wall behind each spawn, angled toward the middle.
    ["namaqualand_boulder_02", 7, 38, 1.05],
    ["namaqualand_boulder_04", 14, 36, 1.0],
    ["namaqualand_boulder_02", 21, 33, 0.95],
    // Flank cover for the long rotation.
    ["namaqualand_boulder_04", 38, 6, 1.0],
    ["namaqualand_boulder_02", 40, 18, 0.9],
    // Landmark trees at the ridge ends and base corners.
    ["quiver_tree_01", 25, 24, 1.0],
    ["quiver_tree_01", 40, -8, 0.9],
    ["quiver_tree_01", 16, 41, 0.85],
  ];

  function buildWorld() {
    const half = WIDTH / 2;
    const put = (slug, x, z, mul = 1) => {
      const def = PROPS.find((p) => p.slug === slug);
      if (def) place(def, x, z, 0.55, mul);
    };

    for (const [slug, x, z, mul] of HALF_PLAN) {
      const xs = x === 0 ? [0] : [x, -x];
      const zs = z === 0 ? [0] : [z, -z];
      for (const px of xs) for (const pz of zs) put(slug, px, pz, mul);
    }

    // Ground cover sits at the foot of the rocks, plus a few bushes in the lane
    // gaps so the open sand still has something to break sightlines.
    for (const [slug, x, z] of HALF_PLAN) {
      if (!slug.includes("boulder")) continue;
      for (let i = 0; i < 2; i++) {
        const a = rng() * Math.PI * 2;
        const r = 1.9 + rng() * 2.4;
        const px = (x === 0 ? 0 : (rng() < 0.5 ? x : -x)) + Math.sin(a) * r;
        const pz = (z === 0 ? 0 : (rng() < 0.5 ? z : -z)) + Math.cos(a) * r;
        if (Math.abs(px) > half - 4 || Math.abs(pz) > half - 4) continue;
        put("crystalline_iceplant", px, pz, 0.85);
      }
    }
    // Extra rock cover along the mid lanes, mirrored like the rest of the plan.
    for (const [x, z] of [[9, 22], [22, 9], [34, 12], [12, 34]]) {
      for (const px of [x, -x]) for (const pz of [z, -z]) put("namaqualand_boulder_04", px, pz, 0.9);
    }

    // Perimeter rim: cliffs sit outside the boundary so only the inner face is
    // visible, spaced with slight variation so it does not read as a wall.
    const rimCount = 12;
    const rim = ["namaqualand_cliff_01", "namaqualand_cliff_02"];
    for (let i = 0; i < rimCount; i++) {
      const a = (i / rimCount) * Math.PI * 2 + (rng() - 0.5) * 0.12;
      const def = PROPS.find((p) => p.slug === rim[i % 2]);
      const proto = protos.get(def.slug);
      const dist = half + (proto ? proto.radius * 0.55 : 10) - 3;
      place(def, Math.sin(a) * dist, Math.cos(a) * dist, 0.3, 1);
    }
    // Prototypes live in the scene only as sources for the clones above; leaving
    // them enabled stacks every scan on the origin.
    for (const proto of protos.values()) proto.wrap.setEnabled(false);

    if (OPT) {
      ground.freezeWorldMatrix();
      ground.doNotSyncBoundingInfo = true;
      if (sandMat.freeze) sandMat.freeze();
      // Freeze the static pass only AFTER one full frame. Doing it here used to
      // leave the map nearly black on machines where the HDR environment or a
      // material's shader was still resolving: with the dirty mechanism blocked
      // the PBR materials never picked up their env/shadow defines, and the
      // shadow map could be captured before its casters existed.
      scene.onAfterRenderObservable.addOnce(() => {
        const rtt = BABYLON.RenderTargetTexture;
        if (rtt && rtt.REFRESHRATE_RENDER_ONCE != null) {
          shadows.getShadowMap().refreshRate = rtt.REFRESHRATE_RENDER_ONCE;
        }
        scene.blockMaterialDirtyMechanism = true;
      });
    }
    const world = { props: instanceCount, meshes: scene.meshes.length };
    // Do not hand the map over until the 5 MB HDR probe is decoded: revealing it
    // early showed a black sky and unlit PBR scans (the "black screen" report).
    const envReady = () => !scene.environmentTexture || scene.environmentTexture.isReady();
    const finish = () => {
      statusEl.textContent = "READY";
      loadingEl.classList.add("is-gone");
      setTimeout(() => { loadingEl.hidden = true; }, 600);
    };
    if (envReady()) finish();
    else {
      let tries = 0;
      const wait = setInterval(() => {
        if (envReady() || ++tries > 32) { clearInterval(wait); finish(); }
      }, 250);
    }
    window.__demo = {
      scene, camera, world,
      // Lets a test (or the console) point the camera without pointer lock.
      look: (p, y) => { pitch = p; if (y != null) yaw = y; },
      teleport: (x, y, z) => { camera.position.set(x, y, z); vy = 0; },
      stats: () => ({
        fps: Math.round(engine.getFps()),
        active: scene.getActiveMeshes().length,
        meshes: scene.meshes.length,
        tris: scene.getTotalVertices(),
        drawnTris: Math.round(scene.getActiveIndices() / 3),
        scale: +engine.getHardwareScalingLevel().toFixed(2),
        opt: OPT,
      }),
    };
  }

  const manager = new BABYLON.AssetsManager(scene);
  manager.useDefaultLoadingScreen = false;
  for (const def of PROPS) {
    const task = manager.addMeshTask(def.slug, "", "assets/nama/" + def.slug + "/", def.slug + ".gltf");
    task.onSuccess = (t) => {
      try { protos.set(def.slug, prepare(t, def)); }
      catch (err) { console.warn("prepare failed", def.slug, err); }
    };
    task.onError = (t, msg) => console.warn("asset failed", def.slug, msg);
  }
  manager.onProgress = (remaining, total) => {
    const done = total - remaining;
    fillEl.style.width = Math.round((done / total) * 100) + "%";
    statusEl.textContent = "LOADING SCANS " + done + " / " + total;
  };
  manager.onFinish = () => {
    try { buildWorld(); }
    catch (err) {
      console.error(err);
      window.__demoErr = String((err && err.stack) || err);
      statusEl.textContent = "MAP ERROR — " + (err && err.message);
      loadingEl.classList.add("is-gone");
    }
  };
  manager.onTaskError = (task) => console.warn("task error", task && task.name);
  manager.load();

  // ---- loop --------------------------------------------------------------
  // Adaptive resolution: if the frame budget is missed, render fewer pixels
  // instead of dropping frames; recover when there is headroom again.
  const minScale = 1 / 1.5;
  let scale = OPT ? 1 / Math.min(window.devicePixelRatio || 1, 1.25) : 1;
  // The profile owns the resolution when it is loaded; the local ladder is the
  // fallback for a page that could not build the pipeline at all.
  if (!quality) engine.setHardwareScalingLevel(scale);
  let resTimer = 0;
  let resFrames = 0;

  let statTimer = 0;
  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    if (OPT && !quality) {
      resTimer += dt;
      resFrames++;
      if (resTimer > 1.2) {
        const fps = resFrames / resTimer;
        resTimer = 0;
        resFrames = 0;
        if (fps < 46 && scale < 2) {
          scale = Math.min(2, scale * 1.12);
          engine.setHardwareScalingLevel(scale);
        } else if (fps > 58 && scale > minScale) {
          scale = Math.max(minScale, scale * 0.94);
          engine.setHardwareScalingLevel(scale);
        }
      }
    }
    camera.rotation.set(pitch, yaw, 0);

    const fwd = new BABYLON.Vector3(Math.sin(yaw), flying ? Math.sin(pitch) : 0, Math.cos(yaw));
    const right = new BABYLON.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const move = new BABYLON.Vector3(0, 0, 0);
    if (keys.KeyW || keys.ArrowUp) move.addInPlace(fwd);
    if (keys.KeyS || keys.ArrowDown) move.subtractInPlace(fwd);
    if (keys.KeyD || keys.ArrowRight) move.addInPlace(right);
    if (keys.KeyA || keys.ArrowLeft) move.subtractInPlace(right);

    const speed = (keys.ShiftLeft || keys.ShiftRight ? 9.5 : 4.6) * (flying ? 2.2 : 1);
    if (move.lengthSquared() > 0) move.normalize().scaleInPlace(speed * dt);

    if (flying) {
      if (keys.Space) move.y += speed * dt;
      if (keys.ControlLeft || keys.KeyC) move.y -= speed * dt;
      vy = 0;
    } else {
      vy -= 24 * dt;
      move.y = vy * dt;
    }
    // Babylon 9 removed Camera.moveWithCollisions; the ellipsoid sweep now lives
    // on the camera as _collideWithWorld, so use whichever this build exposes.
    if (camera.moveWithCollisions) camera.moveWithCollisions(move);
    else if (camera._collideWithWorld) camera._collideWithWorld(move);
    else camera.position.addInPlace(move);

    if (!flying && camera.position.y <= EYE) {
      camera.position.y = EYE;
      vy = 0;
      grounded = true;
    } else if (!flying && (keys.Space && grounded)) {
      vy = 6.6;
      grounded = false;
    }
    if (keys.Space && grounded && !flying) grounded = false;

    statTimer += dt;
    if (statTimer > 0.25) {
      statTimer = 0;
      const p = camera.position;
      statsEl.textContent =
        "FPS " + Math.round(engine.getFps()) +
        " · DRAWN " + scene.getActiveMeshes().length + "/" + scene.meshes.length +
        " · TRIS " + scene.getTotalVertices().toLocaleString() +
        " · RES " + (1 / (quality ? quality.state().scale : scale)).toFixed(2) + "x" +
        " · ENV " + (scene.environmentTexture && scene.environmentTexture.isReady() ? "OK" : "…") +
        (quality ? " · GFX " + quality.label() : "") +
        " · X " + p.x.toFixed(0) + " Z " + p.z.toFixed(0) +
        (flying ? " · FLY" : "");
    }
    if (quality) quality.update(dt);
    scene.render();
  });

  addEventListener("resize", () => engine.resize());
})();
