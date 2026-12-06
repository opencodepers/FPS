// Office building: the indoor map, built for testing destruction.
//
// Same contract as js/world.js (colliders, slopes, meshes, spawn, bounds), so the
// controller, the bots and the pickups do not care which map they are in. A
// central corridor runs north-south with five rooms either side; the corridor
// stays clear because the bots spawn in it and cannot path-find around desks.
//
// Partitions are built out of panels and furniture out of one merged mesh, and
// all of it is handed to js/destruction.js: shots chip it, blasts and thrown
// props break it, and a broken panel takes its collider with it.
(() => {
  "use strict";

  const W = 46;                 // footprint, the same size as the blockout arena
  const HALF = W / 2;
  const SHELL = 0.7;            // exterior wall thickness
  const INNER = HALF - SHELL;   // 22.3: the inside face of the shell
  const HALL = 4.6;             // half the central corridor width
  const WALL_H = 4.0;
  const PART_H = 2.6;
  const SEG = 3.6;              // wall panel width
  const DOOR = 1.6;
  const BANDS = [-INNER, -14.4, -6.6, 6.4, 14.4, INNER];

  // West block, then east block. The kinds decide what gets furnished.
  const ROOMS = [
    { id: "server", x0: -INNER, x1: -HALL, z0: BANDS[0], z1: BANDS[1], kind: "server" },
    { id: "records", x0: -INNER, x1: -HALL, z0: BANDS[1], z1: BANDS[2], kind: "storage" },
    { id: "cubicles", x0: -INNER, x1: -HALL, z0: BANDS[2], z1: BANDS[3], kind: "cubicles" },
    { id: "break", x0: -INNER, x1: -HALL, z0: BANDS[3], z1: BANDS[4], kind: "break" },
    { id: "stock", x0: -INNER, x1: -HALL, z0: BANDS[4], z1: BANDS[5], kind: "storage" },
    { id: "conference", x0: HALL, x1: INNER, z0: BANDS[0], z1: BANDS[1], kind: "conference", glass: true },
    { id: "openplan", x0: HALL, x1: INNER, z0: BANDS[1], z1: BANDS[2], kind: "cubicles" },
    { id: "mailroom", x0: HALL, x1: INNER, z0: BANDS[2], z1: BANDS[3], kind: "storage" },
    { id: "reception", x0: HALL, x1: INNER, z0: BANDS[3], z1: BANDS[4], kind: "reception" },
    { id: "archive", x0: HALL, x1: INNER, z0: BANDS[4], z1: BANDS[5], kind: "storage" },
  ];

  function build(scene, opts) {
    const o = opts || {};
    const colliders = [];
    const meshes = [];
    const slopes = [];
    const registered = [];      // handed to js/destruction.js at the end
    let serial = 0;

    // Deterministic layout: the same map every load, so a test can rely on it.
    let seed = 20261203;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    // ---- palette ----------------------------------------------------------
    const pbr = (name, hex, roughness) => {
      const m = new BABYLON.PBRMaterial(name, scene);
      m.albedoColor = BABYLON.Color3.FromHexString(hex);
      m.metallic = 0;
      m.roughness = roughness == null ? 0.9 : roughness;
      m.environmentIntensity = 0;
      // Three interior lamps join hemi/sun/fill without dropping any of them.
      m.maxSimultaneousLights = 7;
      return m;
    };

    // Procedural surface detail: no external textures, works over file://, and
    // it breaks up the flat plastic read of the blockout walls and desks.
    const surface = (name, base, paint, u, v) => {
      const S = 256;
      const tex = new BABYLON.DynamicTexture(name, { width: S, height: S }, scene, false);
      const ctx = tex.getContext();
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, S, S);
      paint(ctx, S);
      tex.update(false);
      tex.uScale = u || 1;
      tex.vScale = v || 1;
      tex.anisotropicFilteringLevel = 4;
      return tex;
    };
    const wallTex = surface("ofWallTex", "#aab1b9", (ctx, S) => {
      for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.045)";
        ctx.fillRect(rng() * S, rng() * S, 1.4, 1.4);
      }
      // Panel seams and a low horizontal reveal line.
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      for (let x = 0; x < S; x += 64) ctx.fillRect(x, 0, 1.5, S);
      ctx.fillStyle = "rgba(0,0,0,0.07)";
      ctx.fillRect(0, 118, S, 2);
    }, 2.6, 1.1);
    const woodTex = surface("ofWoodTex", "#6d4c31", (ctx, S) => {
      for (let i = 0; i < 70; i++) {
        const y = (i / 70) * S;
        ctx.strokeStyle = i % 3 ? "rgba(35,20,10,0.20)" : "rgba(255,220,170,0.08)";
        ctx.beginPath();
        for (let x = 0; x <= S; x += 8) {
          const yy = y + Math.sin(x * 0.07 + i) * 2.4 + Math.sin(x * 0.19 + i * 2) * 0.8;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    }, 1, 2);
    const tileTex = surface("ofTileTex", "#7d848c", (ctx, S) => {
      ctx.strokeStyle = "rgba(20,24,30,0.28)";
      ctx.lineWidth = 2;
      for (let x = 0; x <= S; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, x); ctx.lineTo(S, x); ctx.stroke();
      }
    }, 4, 4);
    const metalTex = surface("ofMetalTex", "#8e969e", (ctx, S) => {
      for (let y = 0; y < S; y += 2) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.045)";
        ctx.fillRect(0, y, S, 1);
      }
    }, 2, 1);

    const glow = (name, hex) => {
      const m = new BABYLON.StandardMaterial(name, scene);
      m.emissiveColor = BABYLON.Color3.FromHexString(hex);
      m.diffuseColor = BABYLON.Color3.Black();
      m.specularColor = BABYLON.Color3.Black();
      m.disableLighting = true;
      return m;
    };

    const glassMat = new BABYLON.StandardMaterial("ofGlass", scene);
    glassMat.diffuseColor = BABYLON.Color3.FromHexString("#a8c8e6");
    glassMat.specularColor = new BABYLON.Color3(0.9, 0.95, 1);
    glassMat.specularPower = 96;
    glassMat.alpha = 0.22;
    glassMat.backFaceCulling = false;

    const carpet = new BABYLON.PBRMaterial("ofCarpet", scene);
    {
      const S = 128;
      const tex = new BABYLON.DynamicTexture("ofCarpetTex", { width: S, height: S }, scene, false);
      const ctx = tex.getContext();
      ctx.fillStyle = "#39404d";
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 1500; i++) {
        ctx.fillStyle = rng() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.10)";
        ctx.fillRect(rng() * S, rng() * S, 1.6, 1.6);
      }
      tex.update(false);
      tex.uScale = 11;
      tex.vScale = 11;
      carpet.albedoTexture = tex;
    }
    carpet.albedoColor = BABYLON.Color3.White();
    carpet.metallic = 0;
    carpet.roughness = 0.98;
    carpet.environmentIntensity = 0;

    const MAT = {
      carpet,
      tile: pbr("ofTile", "#8d949c", 0.86),
      // Not paper-white: a grey-blue office palette keeps the bloom and the
      // ceiling lights from blowing the room out into a cartoon.
      wall: pbr("ofWall", "#aab1b9", 0.94),
      wallDark: pbr("ofWallDark", "#7f8891", 0.9),
      panel: pbr("ofPanel", "#979fa8", 0.92),
      trim: pbr("ofTrim", "#8d6bff", 0.5),
      metal: pbr("ofMetal", "#8e969e", 0.42),
      dark: pbr("ofDark", "#343943", 0.5),
      wood: pbr("ofWood", "#7b5636", 0.78),
      desk: pbr("ofDesk", "#c3a074", 0.74),
      fabric: pbr("ofFabric", "#333a46", 0.95),
      card: pbr("ofCard", "#c2a273", 0.95),
      plant: pbr("ofPlant", "#3f7a52", 0.9),
      pot: pbr("ofPot", "#6b5647", 0.95),
      screen: pbr("ofScreen", "#1a1e26", 0.35),
      glass: glassMat,
      glow: glow("ofGlow", "#ffe6bf"),
      led: glow("ofLed", "#6ef2a8"),
      exit: glow("ofExit", "#ff6a5a"),
    };
    // Keep the base colour in the texture and let the albedo stay white, or
    // the two multiply and the walls darken twice.
    for (const key of ["wall", "wallDark", "panel"]) {
      MAT[key].albedoTexture = wallTex;
      MAT[key].albedoColor = BABYLON.Color3.White();
    }
    for (const key of ["wood", "desk"]) {
      MAT[key].albedoTexture = woodTex;
      MAT[key].albedoColor = BABYLON.Color3.White();
    }
    MAT.tile.albedoTexture = tileTex;
    MAT.tile.albedoColor = BABYLON.Color3.White();
    MAT.metal.albedoTexture = metalTex;
    MAT.metal.albedoColor = BABYLON.Color3.White();

    // ---- helpers ----------------------------------------------------------
    // y is the BOTTOM of the box, like the blockout arena.
    function box(name, w, h, d, x, y, z, material, collideIt) {
      const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y + h / 2, z);
      m.material = material || null;
      m.receiveShadows = true;
      meshes.push(m);
      let c = null;
      if (collideIt !== false) {
        m.computeWorldMatrix(true);
        const info = m.getBoundingInfo();
        info.update(m.getWorldMatrix());
        c = { min: info.boundingBox.minimumWorld.clone(), max: info.boundingBox.maximumWorld.clone(), mesh: m };
        colliders.push(c);
      }
      if (w * h * d > 0.5) m.metadata = Object.assign({}, m.metadata, { cast: true });
      return { mesh: m, collider: c };
    }

    // A box that can be destroyed: it gets a collider and a damage record.
    function prop(name, w, h, d, x, y, z, material, def) {
      const r = box(name, w, h, d, x, y, z, material, true);
      registered.push({
        mesh: r.mesh,
        collider: r.collider,
        def: Object.assign({ size: Math.max(0.08, Math.min(w, h, d)) }, def || {}),
      });
      return r.mesh;
    }

    // Raw geometry for merging: no material, no registration.
    function raw(w, h, d, x, y, z) {
      const m = BABYLON.MeshBuilder.CreateBox("part" + (serial++), { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      return m;
    }

    // One piece of furniture: legs and shelves merged into a single mesh, so a
    // desk is one draw and one prop rather than five of each.
    function furniture(name, parts, material, def, opt) {
      const settings = opt || {};
      const merged = parts.length > 1;
      const mesh = merged
        ? BABYLON.Mesh.MergeMeshes(parts, true, true, undefined, false, false)
        : parts[0];
      if (!mesh) return null;
      mesh.name = name;
      mesh.material = material || null;
      mesh.receiveShadows = true;
      meshes.push(mesh);
      mesh.computeWorldMatrix(true);

      // MergeMeshes bakes the parts in world space and leaves the origin at
      // zero, so position means nothing: carrying the piece teleported it,
      // and rotating a knocked chair swung it around the map centre. Bake the
      // geometry back into local space so position IS the object.
      // Only a merge needs this: a single box already has its geometry centred
      // on its own origin, and baking the offset in again would sink it.
      const centre = merged ? mesh.getBoundingInfo().boundingBox.centerWorld.clone() : BABYLON.Vector3.Zero();
      if (merged && centre.lengthSquared() > 1e-8) {
        mesh.bakeTransformIntoVertices(BABYLON.Matrix.Translation(-centre.x, -centre.y, -centre.z));
        mesh.position.set(centre.x, centre.y, centre.z);
        mesh.computeWorldMatrix(true);
        mesh.refreshBoundingInfo();
      }

      const bb = mesh.getBoundingInfo();
      // World bounds are only recomputed at render time, so refresh them by
      // hand: the collider and the destruction scan both read them now.
      bb.update(mesh.getWorldMatrix());
      const box = bb.boundingBox;
      let c = null;
      if (!settings.noCollider) {
        c = { min: box.minimumWorld.clone(), max: box.maximumWorld.clone(), mesh };
        colliders.push(c);
      }
      if (def) {
        const size = Math.min(
          box.maximumWorld.x - box.minimumWorld.x,
          box.maximumWorld.y - box.minimumWorld.y,
          box.maximumWorld.z - box.minimumWorld.z
        );
        registered.push({
          mesh,
          collider: c,
          def: Object.assign({ size: Math.max(0.08, size) }, def),
        });
      }
      if (settings.cast) mesh.metadata = Object.assign({}, mesh.metadata, { cast: true });
      return mesh;
    }

    // ---- furniture --------------------------------------------------------
    function desk(x, z, alongX) {
      const w = alongX ? 1.9 : 0.85;
      const d = alongX ? 0.85 : 1.9;
      furniture("desk." + (serial++), [
        raw(w, 0.07, d, x, 0.72, z),
        raw(0.06, 0.7, d - 0.12, x - w / 2 + 0.09, 0.35, z),
        raw(0.06, 0.7, d - 0.12, x + w / 2 - 0.09, 0.35, z),
        raw(w * 0.42, 0.64, d - 0.26, x + w * 0.22, 0.32, z),
      ], MAT.desk, { hp: 3, kind: "wood", pieces: 5, hex: "#c3a074" }, { cast: true });
    }

    function chair(x, z, back) {
      const s = back < 0 ? -1 : 1;
      furniture("chair." + (serial++), [
        raw(0.48, 0.07, 0.48, x, 0.44, z),
        raw(0.44, 0.5, 0.06, x, 0.72, z + s * 0.21),
        raw(0.07, 0.44, 0.07, x, 0.22, z + s * 0.16),
      ], MAT.fabric, { hp: 2, kind: "wood", pieces: 3, light: true, hex: "#333a46" });
    }

    function monitor(x, z) {
      furniture("screen." + (serial++), [
        raw(0.46, 0.3, 0.05, x, 0.93, z),
        raw(0.1, 0.14, 0.1, x, 0.79, z),
      ], MAT.screen, { hp: 1, kind: "glass", pieces: 5, hex: "#a8c8e6", light: true }, { noCollider: true });
    }

    function deskLamp(x, z) {
      furniture("lamp." + (serial++), [
        raw(0.14, 0.03, 0.14, x, 0.78, z),
        raw(0.03, 0.36, 0.03, x, 0.96, z),
        raw(0.2, 0.1, 0.2, x, 1.18, z),
      ], MAT.glow, { hp: 1, kind: "glass", pieces: 3, light: true, hex: "#ffe6bf" }, { noCollider: true });
    }

    function cabinet(x, z, alongX) {
      const w = alongX ? 1.2 : 0.5;
      const d = alongX ? 0.5 : 1.2;
      furniture("cabinet." + (serial++), [
        raw(w, 1.3, d, x, 0.65, z),
        raw(w + 0.05, 0.05, d + 0.05, x, 1.32, z),
      ], MAT.wallDark, { hp: 3, kind: "metal", pieces: 4, hex: "#a9b1ba" }, { cast: true });
    }

    function shelf(x, z, alongX) {
      const w = alongX ? 1.8 : 0.55;
      const d = alongX ? 0.55 : 1.8;
      const parts = [
        raw(w, 0.05, d, x, 0.02, z),
        raw(w, 0.05, d, x, 0.7, z),
        raw(w, 0.05, d, x, 1.4, z),
        raw(w, 0.05, d, x, 2.05, z),
        raw(0.06, 2.1, 0.06, x - w / 2 + 0.04, 1.05, z),
        raw(0.06, 2.1, 0.06, x + w / 2 - 0.04, 1.05, z),
      ];
      furniture("shelf." + (serial++), parts, MAT.metal, { hp: 3, kind: "metal", pieces: 5, hex: "#8e969e" }, { cast: true });
    }

    function table(x, z, alongX) {
      const w = alongX ? 1.7 : 0.9;
      const d = alongX ? 0.9 : 1.7;
      furniture("table." + (serial++), [
        raw(w, 0.06, d, x, 0.74, z),
        raw(0.06, 0.72, 0.06, x - w / 2 + 0.1, 0.36, z - d / 2 + 0.1),
        raw(0.06, 0.72, 0.06, x + w / 2 - 0.1, 0.36, z - d / 2 + 0.1),
        raw(0.06, 0.72, 0.06, x - w / 2 + 0.1, 0.36, z + d / 2 - 0.1),
        raw(0.06, 0.72, 0.06, x + w / 2 - 0.1, 0.36, z + d / 2 - 0.1),
      ], MAT.desk, { hp: 3, kind: "wood", pieces: 5, hex: "#c3a074" }, { cast: true });
    }

    function counter(x, z, len, alongX) {
      const w = alongX ? len : 0.72;
      const d = alongX ? 0.72 : len;
      furniture("counter." + (serial++), [
        raw(w, 0.9, d, x, 0.45, z),
        raw(w + 0.06, 0.06, d + 0.06, x, 0.93, z),
      ], MAT.wallDark, { hp: 4, kind: "stone", pieces: 6, hex: "#a9b1ba" }, { cast: true });
    }

    function vending(x, z, face) {
      furniture("vending." + (serial++), [
        raw(1.0, 1.9, 0.78, x, 0.95, z),
      ], MAT.dark, { hp: 3, kind: "metal", pieces: 6, hex: "#343943" }, { cast: true });
      box("vending.face." + (serial++), 0.8, 1.4, 0.04, x, 0.35, z + face * 0.4, MAT.led, false);
    }

    function fridge(x, z) {
      furniture("fridge." + (serial++), [
        raw(0.72, 1.85, 0.72, x, 0.92, z),
      ], MAT.wall, { hp: 3, kind: "metal", pieces: 5, hex: "#d2d7dc" }, { cast: true });
    }

    function waterCooler(x, z) {
      furniture("cooler." + (serial++), [
        raw(0.4, 0.95, 0.4, x, 0.48, z),
      ], MAT.wall, { hp: 2, kind: "metal", pieces: 3, hex: "#d2d7dc" });
      const bottle = BABYLON.MeshBuilder.CreateCylinder("coolerbottle." + (serial++), {
        diameter: 0.34, height: 0.5, tessellation: 10,
      }, scene);
      bottle.position.set(x, 1.2, z);
      bottle.material = MAT.glass;
      bottle.receiveShadows = true;
      meshes.push(bottle);
      bottle.computeWorldMatrix(true);
      const bb = bottle.getBoundingInfo().boundingBox;
      registered.push({
        mesh: bottle,
        collider: null,
        def: { hp: 1, kind: "glass", pieces: 5, hex: "#a8c8e6", size: 0.3, light: true },
      });
    }

    function plant(x, z, scale) {
      const s = scale || 1;
      furniture("plantpot." + (serial++), [
        raw(0.5 * s, 0.42 * s, 0.5 * s, x, 0.21 * s, z),
      ], MAT.pot, { hp: 2, kind: "stone", pieces: 3, hex: "#6b5647" });
      const parts = [
        raw(0.7 * s, 0.5 * s, 0.7 * s, x, 0.62 * s, z),
        raw(0.46 * s, 0.42 * s, 0.46 * s, x + 0.16 * s, 0.95 * s, z - 0.1 * s),
        raw(0.4 * s, 0.4 * s, 0.4 * s, x - 0.14 * s, 0.98 * s, z + 0.12 * s),
      ];
      furniture("plantleaf." + (serial++), parts, MAT.plant, { hp: 1, kind: "wood", pieces: 4, light: true, hex: "#3f7a52" }, { noCollider: true });
    }

    function carton(x, y, z, size) {
      const s = size || 0.5;
      furniture("box." + (serial++), [raw(s, s * 0.8, s, x, y + s * 0.4, z)], MAT.card,
        { hp: 1, kind: "wood", pieces: 4, light: true, hex: "#c2a273" });
    }

    function rack(x, z) {
      furniture("rack." + (serial++), [
        raw(0.75, 2.0, 0.95, x, 1.0, z),
        raw(0.8, 0.06, 1.0, x, 2.02, z),
      ], MAT.dark, { hp: 4, kind: "metal", pieces: 7, hex: "#343943" }, { cast: true });
      for (let i = 0; i < 5; i++) {
        box("rackled." + (serial++), 0.5, 0.03, 0.02, x, 0.5 + i * 0.3, z + 0.49, MAT.led, false);
      }
    }

    function whiteboard(x, y, z, alongX) {
      const w = alongX ? 2.4 : 0.06;
      const d = alongX ? 0.06 : 2.4;
      prop("board." + (serial++), w, 1.2, d, x, y, z, MAT.wall, { hp: 1, kind: "glass", pieces: 5, hex: "#e8eef5" });
    }

    // ---- walls ------------------------------------------------------------
    // A wall run along one axis, split into destructible panels. `doors` are
    // gaps in metres from (x0, z0); each doorway keeps a lintel above it, so a
    // broken door reads as an opening rather than a missing slab of wall.
    function wallRun(name, x0, z0, x1, z1, def, opt) {
      const settings = opt || {};
      const height = settings.height || PART_H;
      const bottom = settings.y || 0;
      const thickness = settings.thickness || 0.26;
      const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const len = alongX ? x1 - x0 : z1 - z0;
      const total = Math.abs(len);
      const sign = len >= 0 ? 1 : -1;
      const doors = (settings.doors || [])
        .map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(total, Math.max(a, b))])
        .filter(([a, b]) => b > a + 0.1)
        .sort((p, q) => p[0] - q[0]);

      const spans = [];
      let cursor = 0;
      for (const [a, b] of doors) {
        if (a > cursor) spans.push([cursor, a]);
        cursor = Math.max(cursor, b);
      }
      if (cursor < total - 0.1) spans.push([cursor, total]);

      for (const [s0, s1] of spans) {
        const run = s1 - s0;
        if (run < 0.5) continue;
        const count = Math.max(1, Math.round(run / (settings.segment || SEG)));
        const step = run / count;
        for (let i = 0; i < count; i++) {
          const t = s0 + (i + 0.5) * step;
          const px = alongX ? x0 + sign * t : x0;
          const pz = alongX ? z0 : z0 + sign * t;
          const w = alongX ? step - 0.05 : thickness;
          const d = alongX ? thickness : step - 0.05;
          prop(name + "." + (serial++), w, height, d, px, bottom, pz, settings.material || MAT.panel, def);
        }
      }

      const lintelH = height - 2.1;
      if (lintelH > 0.05 && settings.lintel !== false) {
        for (const [a, b] of doors) {
          const t = (a + b) / 2;
          const px = alongX ? x0 + sign * t : x0;
          const pz = alongX ? z0 : z0 + sign * t;
          const w = alongX ? (b - a) : thickness;
          const d = alongX ? thickness : (b - a);
          box(name + ".lintel." + (serial++), w, lintelH, d, px, bottom + 2.1, pz, settings.material || MAT.panel, false);
        }
      }
    }

    // ---- shell ------------------------------------------------------------
    // The exterior is solid at walking height: the glass band sits above knee
    // and head height, so breaking a window is a view, never a way out.
    function shellWall(name, alongX, at) {
      const w = alongX ? W : SHELL;
      const d = alongX ? SHELL : W;
      const x = alongX ? 0 : at;
      const z = alongX ? at : 0;
      box("wall.shell." + name, w, 1.5, d, x, 0, z, MAT.wall, true).mesh.metadata = { cast: true };
      box("wall.shelltop." + name, w, WALL_H - 3.2, d, x, 3.2, z, MAT.wall, true);
      // Window band: glass panels, no collider, and each one shatters.
      const run = W;
      const count = 10;
      const step = (run - 1.2) / count;
      for (let i = 0; i < count; i++) {
        const t = -run / 2 + 0.6 + (i + 0.5) * step;
        const px = alongX ? t : at;
        const pz = alongX ? at : t;
        prop("glass." + (serial++), alongX ? step - 0.16 : 0.1, 1.7, alongX ? 0.1 : step - 0.16,
          px, 1.5, pz, MAT.glass, { hp: 1, kind: "glass", pieces: 6, hex: "#a8c8e6", size: 0.4 })
          .isPickable = true;
        if (alongX) box("wall.mullion." + (serial++), 0.14, 1.7, SHELL, -run / 2 + 0.6 + i * step, 1.5, at, MAT.metal, false);
        else box("wall.mullion." + (serial++), SHELL, 1.7, 0.14, at, 1.5, -run / 2 + 0.6 + i * step, MAT.metal, false);
      }
    }

    // ---- build ------------------------------------------------------------
    box("floor", W, 1, W, 0, -1, 0, carpet, true).mesh.isPickable = true;

    shellWall("north", true, -HALF + SHELL / 2);
    shellWall("south", true, HALF - SHELL / 2);
    shellWall("west", false, -HALF + SHELL / 2);
    shellWall("east", false, HALF - SHELL / 2);

    // Corridor-side wall per room, with a door in the middle of the room.
    for (const room of ROOMS) {
      const east = room.x0 > 0;
      const x = east ? HALL : -HALL;
      const mid = (room.z0 + room.z1) / 2;
      const glass = !!room.glass;
      wallRun("wall.corridor." + room.id, x, room.z0, x, room.z1,
        glass
          ? { hp: 1, kind: "glass", pieces: 6, hex: "#a8c8e6", size: 0.6 }
          : { hp: 4, kind: "wall", pieces: 4, hex: "#c4cbd3" },
        {
          material: glass ? MAT.glass : MAT.panel,
          doors: [[mid - DOOR / 2 - room.z0, mid + DOOR / 2 - room.z0]],
        });
    }

    // Cross partitions between the bands, on both sides of the corridor.
    for (let i = 1; i < BANDS.length - 1; i++) {
      const z = BANDS[i];
      for (const side of [-1, 1]) {
        const x0 = side * HALL;
        const x1 = side * INNER;
        const mid = (x0 + x1) / 2;
        wallRun("wall.cross." + i + (side > 0 ? "e" : "w"), x0, z, x1, z,
          { hp: 4, kind: "wall", pieces: 4, hex: "#c4cbd3" },
          { doors: [[Math.abs(mid - x0) - DOOR / 2, Math.abs(mid - x0) + DOOR / 2]] });
      }
    }

    // ---- swinging doors ---------------------------------------------------
    // A real leaf in every room doorway. Non-colliding on purpose: the bots
    // walk the corridor without path-finding, and a shut door would grid them
    // against the frame. The leaf opens when the camera gets close.
    const doorLeaves = [];
    for (const room of ROOMS) {
      const east = room.x0 > 0;
      const x = east ? HALL : -HALL;
      const mid = (room.z0 + room.z1) / 2;
      const hinge = new BABYLON.TransformNode("door.hinge." + (serial++), scene);
      hinge.position.set(x, 0, mid - DOOR / 2);
      const leaf = BABYLON.MeshBuilder.CreateBox("door.leaf." + (serial++), {
        width: 0.07, height: 2.02, depth: DOOR - 0.08,
      }, scene);
      leaf.position.set(0, 1.03, (DOOR - 0.08) / 2 + 0.03);
      leaf.material = MAT.wallDark;
      leaf.parent = hinge;
      leaf.receiveShadows = true;
      meshes.push(leaf);
      doorLeaves.push({ hinge, x, z: mid, open: 0, sign: east ? -1 : 1 });
    }
    scene.onBeforeRenderObservable.add(() => {
      const cam = scene.activeCamera;
      if (!cam) return;
      const p = cam.globalPosition || cam.position;
      for (const d of doorLeaves) {
        const dx = p.x - d.x;
        const dz = p.z - d.z;
        const want = dx * dx + dz * dz < 7 ? 1 : 0;
        d.open += (want - d.open) * 0.13;
        d.hinge.rotation.y = d.sign * d.open * Math.PI * 0.48;
      }
    });

    // Columns where the partitions meet the corridor: the frame of the building.
    for (let i = 1; i < BANDS.length - 1; i++) {
      for (const side of [-1, 1]) {
        box("column." + (serial++), 0.4, WALL_H, 0.4, side * HALL, 0, BANDS[i], MAT.wall, true);
      }
    }

    // ---- room furnishing --------------------------------------------------
    function furnish(room) {
      const x0 = room.x0 + 0.9;
      const x1 = room.x1 - 0.9;
      const z0 = room.z0 + 0.9;
      const z1 = room.z1 - 0.9;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const w = x1 - x0;
      const d = z1 - z0;
      const side = room.x0 > 0 ? 1 : -1;

      if (room.kind === "cubicles") {
        const dx = Math.min(4.4, w * 0.28);
        const dz = Math.min(2.9, d * 0.26);
        for (const ox of [-dx, dx]) {
          for (const oz of [-dz, dz]) {
            desk(cx + ox, cz + oz, true);
            chair(cx + ox, cz + oz - Math.sign(oz) * 1.0, -Math.sign(oz));
            monitor(cx + ox, cz + oz + 0.1);
            if (rng() < 0.7) deskLamp(cx + ox + 0.62, cz + oz + 0.18);
          }
          // Low divider between the two desk rows.
          prop("divider." + (serial++), 3.0, 1.15, 0.08, cx + ox, 0, cz, MAT.fabric2 || MAT.fabric, { hp: 3, kind: "wood", pieces: 4, hex: "#333a46" });
        }
        cabinet(x0 + 0.35, cz - 1.2, false);
        cabinet(x0 + 0.35, cz + 1.2, false);
        carton(x1 - 0.7, 0, z1 - 0.7, 0.55);
        plant(x1 - 0.8, z0 + 0.7, 0.85);
      } else if (room.kind === "conference") {
        table(cx, cz, true);
        for (const ox of [-1.4, 0, 1.4]) {
          chair(cx + ox, cz - 1.15, -1);
          chair(cx + ox, cz + 1.15, 1);
        }
        // Flush against the shell wall, not floating a metre inside the room.
        whiteboard(cx, 1.35, room.z0 + 0.14, true);
        cabinet(x1 - 0.4, cz - 1.6, false);
        plant(x0 + 0.7, z1 - 0.8, 1);
      } else if (room.kind === "server") {
        for (let i = 0; i < 4; i++) rack(x0 + 1.0 + i * 1.5, z0 + 0.9);
        rack(cx, z1 - 1.0);
        carton(x1 - 1.0, 0, cz, 0.6);
        carton(x1 - 1.0, 0.5, cz, 0.45);
        cabinet(x0 + 0.4, z1 - 0.5, false);
      } else if (room.kind === "break") {
        counter(x1 - 0.4, cz, 3.2, false);
        fridge(x1 - 0.6, cz - 2.4);
        vending(x1 - 0.5, cz + 2.6, -1);
        waterCooler(x0 + 0.6, cz + 2.6);
        table(cx - 1.6, cz, true);
        chair(cx - 1.6, cz - 1.1, -1);
        chair(cx - 1.6, cz + 1.1, 1);
        table(cx + 1.8, cz, true);
        chair(cx + 1.8, cz - 1.1, -1);
        plant(x0 + 0.7, z1 - 0.7, 1);
        carton(x0 + 1.6, 0, z0 + 0.8, 0.5);
      } else if (room.kind === "reception") {
        counter(cx, cz + 1.2, 3.4, true);
        chair(cx - 1.0, cz + 2.2, 1);
        chair(cx + 1.0, cz + 2.2, 1);
        for (const ox of [-2.4, -0.8, 0.8, 2.4]) {
          chair(cx + ox, cz - 1.9, -1);
        }
        plant(x0 + 0.8, z1 - 0.8, 1.1);
        plant(x1 - 0.8, z1 - 0.8, 1.1);
        cabinet(x0 + 0.4, cz - 0.4, false);
      } else {
        // Storage: shelving down the room and loose boxes to knock about.
        for (const ox of [-w * 0.22, w * 0.22]) {
          for (const oz of [-d * 0.22, d * 0.22]) shelf(cx + ox, cz + oz, false);
        }
        cabinet(x0 + 0.4, cz, false);
        for (let i = 0; i < 4; i++) {
          carton(cx + (rng() - 0.5) * 5, 0, cz + (rng() - 0.5) * 3, 0.45 + rng() * 0.3);
        }
        carton(x1 - 0.6, 0, z0 + 0.6, 0.6);
        carton(x1 - 0.6, 0.48, z0 + 0.6, 0.45);
        plant(x1 - 0.7, z1 - 0.7, 0.9);
      }
      // Room flooring: a tinted patch so each room reads as its own space.
      const floorMat = room.kind === "server" || room.kind === "break" ? MAT.tile : MAT.carpet;
      box("floorpatch." + room.id, Math.abs(w) + 1.2, 0.02, Math.abs(d) + 1.2, cx, 0.005, cz, floorMat, false);
    }

    for (const room of ROOMS) furnish(room);

    // ---- corridor ---------------------------------------------------------
    // Keeping the middle clear is what lets the bots walk: they have no path
    // finding, so anything in the spine becomes a wall they grind against.
    for (const z of [-11.5, 10.5]) {
      plant(-HALL + 0.7, z, 0.95);
      plant(HALL - 0.7, z, 0.95);
      carton(HALL - 1.1, 0, z + 1.2, 0.5);
    }
    prop("noticeboard." + (serial++), 0.08, 1.1, 2.4, -HALL + 0.14, 1.5, 3.0, MAT.wall, { hp: 1, kind: "glass", pieces: 5, hex: "#e8eef5" });
    prop("noticeboard." + (serial++), 0.08, 1.1, 2.4, HALL - 0.14, 1.5, -3.0, MAT.wall, { hp: 1, kind: "glass", pieces: 5, hex: "#e8eef5" });
    // A mail cart, and a couple of office chairs left in the walkway (off the
    // spawn line at x = +-4).
    furniture("cart." + (serial++), [
      raw(0.9, 0.1, 0.6, 2.9, 0.55, -6.2),
      raw(0.08, 0.55, 0.08, 2.5, 0.28, -6.4),
      raw(0.08, 0.55, 0.08, 3.3, 0.28, -6.4),
      raw(0.08, 0.55, 0.08, 2.5, 0.28, -6.0),
      raw(0.08, 0.55, 0.08, 3.3, 0.28, -6.0),
    ], MAT.metal, { hp: 2, kind: "metal", pieces: 4, hex: "#8e969e" });
    chair(-2.6, 7.4, -1);
    chair(2.8, 12.4, 1);

    // Suspended ceiling tiles inside the rooms. The corridor stays open so the
    // chase camera has nothing to fight with, and the tiles are inert meshes:
    // js/world-juice.js drops them when a blast goes off underneath.
    for (const room of ROOMS) {
      const cx = (room.x0 + room.x1) / 2;
      const cz = (room.z0 + room.z1) / 2;
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) {
          const tile = BABYLON.MeshBuilder.CreateBox("ceilTile." + (serial++), {
            width: 1.45, height: 0.05, depth: 1.45,
          }, scene);
          tile.position.set(cx + (i - 0.5) * 1.6, 2.82, cz + (j - 0.5) * 1.6);
          tile.material = MAT.tile;
          tile.receiveShadows = true;
          meshes.push(tile);
        }
      }
    }

    // Hanging lights and beams: the building's top, kept open so the chase
    // camera never has a ceiling to fight with.
    for (let z = -19; z <= 19; z += 4.75) {
      box("beam." + (serial++), HALL * 2 + 0.6, 0.16, 0.24, 0, 3.6, z, MAT.metal, false);
      box("lightstem." + (serial++), 0.06, 0.3, 0.06, 0, 3.3, z, MAT.metal, false);
      box("lightpanel." + (serial++), 1.0, 0.08, 0.5, 0, 3.24, z, MAT.glow, false);
    }
    for (const room of ROOMS) {
      const cx = (room.x0 + room.x1) / 2;
      const cz = (room.z0 + room.z1) / 2;
      box("roomlight." + room.id, 1.6, 0.08, 0.7, cx, 3.24, cz, MAT.glow, false);
      box("exit." + room.id, 0.36, 0.16, 0.03, cx, 0.0, room.z1 - 0.16, MAT.exit, false);
    }

    // ---- interior lighting --------------------------------------------------
    // Real warm pools down the corridor instead of one flat daylight wash.
    // The glow panels above are the visual fixture; these are the light itself.
    for (const z of [-13, 0, 13]) {
      const lamp = new BABYLON.PointLight("ofLamp" + z, new BABYLON.Vector3(0, 3.05, z), scene);
      lamp.diffuse = new BABYLON.Color3(1, 0.83, 0.64);
      lamp.specular = new BABYLON.Color3(1, 0.88, 0.74);
      lamp.intensity = 16;
      lamp.range = 13;
      lamp.radius = 0.9;
    }

    // ---- destruction ------------------------------------------------------
    const destruction = window.createDestruction
      ? window.createDestruction(scene, {
        fx: o.fx || window.__fx || null,
        audio: o.audio || window.__audio || null,
        colliders,
      })
      : null;
    if (destruction) {
      for (const r of registered) destruction.add(r.mesh, r.collider, r.def);
    }

    return {
      colliders,
      slopes,
      meshes,
      spawn: new BABYLON.Vector3(0, 0, 16),
      bounds: { size: W },
      stairs: null,
      destruction,
      rooms: ROOMS.length,
      props: registered.length,
    };
  }

  window.Office = { build };
})();
