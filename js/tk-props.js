// Telekinesis props: the objects that make the room a weapon. Explosive
// barrels, extinguishers that make smoke, and a hanging lamp you can rip down.
// Everything is procedural, registered with the destruction model and pushed
// into the same collider list the player and bots already read.
(() => {
  "use strict";

  function mat(scene, name, hex, emissive) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(hex);
    m.specularColor = BABYLON.Color3.FromHexString("#8a8c92");
    if (emissive) m.emissiveColor = BABYLON.Color3.FromHexString(emissive).scale(0.35);
    return m;
  }

  function register(mesh, arena, destruction, def) {
    mesh.isPickable = true;
    mesh.receiveShadows = true;
    mesh.computeWorldMatrix(true);
    const info = mesh.getBoundingInfo();
    info.update(mesh.getWorldMatrix());
    const bb = info.boundingBox;
    const collider = { mesh, min: bb.minimumWorld.clone(), max: bb.maximumWorld.clone() };
    arena.colliders.push(collider);
    if (destruction) destruction.add(mesh, collider, def);
    return collider;
  }

  function barrel(scene, arena, destruction, at, hex) {
    const mesh = BABYLON.MeshBuilder.CreateCylinder("tkBarrel", { height: 1.1, diameter: 0.62, tessellation: 16 }, scene);
    mesh.position.copyFrom(at);
    mesh.position.y = 0.55;
    mesh.material = mat(scene, "tkBarrelMat", hex || "#c4502a", "#ff8a3c");
    const band = BABYLON.MeshBuilder.CreateTorus("tkBarrelBand", { diameter: 0.64, thickness: 0.05, tessellation: 16 }, scene);
    band.parent = mesh;
    band.position.y = 0.16;
    band.isPickable = false;
    band.material = mat(scene, "tkBarrelBandMat", "#2b2f35", "#5a6068");
    mesh.metadata = { tkTag: "BOOM", tkExplosive: true };
    register(mesh, arena, destruction, { hp: 1.2, kind: "metal", pieces: 10, hex: "#ff8a3c", size: 0.36 });
    return mesh;
  }

  function extinguisher(scene, arena, destruction, at) {
    const mesh = BABYLON.MeshBuilder.CreateCylinder("tkExtinguisher", { height: 0.6, diameter: 0.24, tessellation: 12 }, scene);
    mesh.position.copyFrom(at);
    mesh.position.y = 0.3;
    mesh.material = mat(scene, "tkExtMat", "#b8322c", "#ff5468");
    const cap = BABYLON.MeshBuilder.CreateBox("tkExtCap", { width: 0.1, height: 0.1, depth: 0.1 }, scene);
    cap.parent = mesh;
    cap.position.y = 0.34;
    cap.isPickable = false;
    cap.material = mat(scene, "tkExtCapMat", "#2b2f35");
    mesh.metadata = { tkTag: "SMOKE", tkSmoke: true };
    register(mesh, arena, destruction, { hp: 0.8, kind: "metal", pieces: 6, hex: "#cfd6dd", size: 0.2 });
    return mesh;
  }

  function lamp(scene, arena, at) {
    // The shade is the body: cable and globe are children, so the whole lamp
    // travels as one piece when it is ripped off the ceiling.
    const shade = BABYLON.MeshBuilder.CreateCylinder("tkLampShade", { height: 0.34, diameterTop: 0.18, diameterBottom: 0.5, tessellation: 14 }, scene);
    shade.position.copyFrom(at);
    shade.position.y = 2.5;
    shade.material = mat(scene, "tkLampMat", "#3a3f47", "#ffd27a");
    shade.metadata = { tkTag: "LAMP" };
    shade.isPickable = true;
    const cable = BABYLON.MeshBuilder.CreateCylinder("tkLampCable", { height: 1.6, diameter: 0.03 }, scene);
    cable.parent = shade;
    cable.position.y = 1.3;
    cable.isPickable = false;
    cable.material = mat(scene, "tkCableMat", "#22252b");
    const globe = BABYLON.MeshBuilder.CreateSphere("tkLampGlobe", { diameter: 0.2, segments: 10 }, scene);
    globe.parent = shade;
    globe.position.y = -0.05;
    globe.material = mat(scene, "tkLampGlobeMat", "#ffe6b0", "#ffd27a");
    globe.isPickable = false;
    return shade;
  }

  // Three target plates on posts: a telekinesis range you can knock down with
  // a thrown crate. They reset like any other prop.
  function target(scene, arena, destruction, at, i, height) {
    const post = BABYLON.MeshBuilder.CreateCylinder("tkTargetPost" + i, { height: 0.9, diameter: 0.08 }, scene);
    post.position.copyFrom(at);
    post.position.y = 0.45;
    post.material = mat(scene, "tkPostMat" + i, "#3a3f47");
    post.isPickable = false;
    const plate = BABYLON.MeshBuilder.CreateCylinder("tkTarget" + i, { height: 0.07, diameter: 0.8, tessellation: 20 }, scene);
    plate.rotation.x = Math.PI / 2;
    plate.position.copyFrom(at);
    plate.position.y = height == null ? 1.15 : height;
    plate.material = mat(scene, "tkTargetMat" + i, i % 2 ? "#8d6bff" : "#ffd27a", "#ffd27a");
    plate.metadata = { tkTag: "TARGET" };
    register(plate, arena, destruction, { hp: 0.9, kind: "wood", pieces: 5, hex: "#ffd27a", size: 0.22 });
    return plate;
  }

  // Called once per arena build. Fixed offsets from the spawn keep the props on
  // the playable floor on every map without per-map data.
  window.spAddTKProps = function (scene, arena) {
    if (!scene || !arena) return { barrels: 0 };
    const destruction = arena.destruction || null;
    const s = arena.spawn || new BABYLON.Vector3(0, 0, 12);
    const spots = [
      [s.x + 4.2, s.z - 3.6], [s.x - 3.8, s.z - 5.2],
      [s.x + 6.4, s.z + 2.2], [s.x - 6.2, s.z + 1.4],
    ];
    let barrels = 0;
    for (const [x, z] of spots) {
      barrel(scene, arena, destruction, new BABYLON.Vector3(x, 0.55, z), barrels % 2 ? "#b8462a" : "#c4502a");
      barrels++;
    }
    extinguisher(scene, arena, destruction, new BABYLON.Vector3(s.x + 2.2, 0.3, s.z - 6.4));
    extinguisher(scene, arena, destruction, new BABYLON.Vector3(s.x - 5.4, 0.3, s.z - 2.4));
    lamp(scene, arena, new BABYLON.Vector3(s.x + 1.4, 0, s.z - 7.8));
    lamp(scene, arena, new BABYLON.Vector3(s.x - 2.6, 0, s.z - 7.2));
    // The range: three plates in a row behind the spawn, plus two high plates
    // that only answer a charged arc, and a skystep block to practise on.
    for (let i = 0; i < 3; i++) {
      target(scene, arena, destruction, new BABYLON.Vector3(s.x - 2.4 + i * 2.4, 0, s.z - 10.5), i);
    }
    target(scene, arena, destruction, new BABYLON.Vector3(s.x + 1.8, 0, s.z - 13.6), 10, 2.35);
    target(scene, arena, destruction, new BABYLON.Vector3(s.x - 4.8, 0, s.z - 13.2), 11, 2.75);
    const block = BABYLON.MeshBuilder.CreateBox("tkStepBlock", { width: 1.2, height: 0.55, depth: 0.9 }, scene);
    block.position.set(s.x - 2.6, 0.275, s.z - 7.6);
    block.material = mat(scene, "tkStepMat", "#4a3c78", "#8d6bff");
    block.metadata = { tkTag: "STEP" };
    register(block, arena, destruction, { hp: 4, kind: "wood", pieces: 6, hex: "#8d6bff", size: 0.42 });
    return { barrels };
  };
})();
