// Island map: a big outdoor arena, roughly twice the arena across, built from the
// same Namaqualand scans the demo map uses (assets/nama) plus one designed resort
// building. Same contract as js/world.js and js/office.js, so the controller,
// bots, pickups and destruction do not know which map they are in.
//
// The ground is one continuous height function, shared by the walking surface
// (js/controller.js via `slopes`), the foot IK and the mesh vertices. Flat grass
// out to r = 38 m, a sand beach falling into the water after that. Nothing
// gameplay-relevant is placed on the slope: the fight happens on the flat.
(() => {
  "use strict";

  const R = 42;             // grass radius; the shore starts inside it
  const FLAT = R - 4;       // 38: the last metre of perfectly flat ground
  const SHORE = 58;         // where the sand continues under the water
  const WATER_Y = -1.7;
  const BOUND = 53.5;       // invisible wall: knee-deep water, not out to sea
  const DECK = 0.16;        // plinth the building stands on
  const GF = 3.4;           // ground floor height (slab underside)
  const F2 = 3.7;           // second floor walking surface
  const ROOF = 7.2;         // roof walking surface

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (t) => t * t * (3 - 2 * t);

  function build(scene, opts) {
    const o = opts || {};
    const colliders = [];
    const slopes = [];
    const meshes = [];
    const registered = [];
    let serial = 0;

    let seed = 20261204;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    // ---- terrain ----------------------------------------------------------
    // One height function for the whole island. The controller treats it as a
    // slope (a continuous walking surface), the foot IK probes it, and the two
    // meshes below are built from the same numbers, so nothing disagrees.
    function heightAt(x, z) {
      const r = Math.hypot(x, z);
      if (r <= FLAT) return 0;
      const t = smooth(clamp((r - FLAT) / (SHORE - FLAT), 0, 1));
      return -2.7 * t;
    }

    // `uvMode` "disc" maps the whole ring into 0..1 of the texture across its
    // diameter (a radial gradient in texture space is then a radial gradient in
    // world space), "world" tiles the texture every `uv` metres. Without it the
    // ring keeps the angular UVs the terrain uses.
    function ring(name, r0, r1, segments, rings, hFn, material, uv, uvMode) {
      const positions = [];
      const indices = [];
      const normals = [];
      const uvs = [];
      for (let j = 0; j <= rings; j++) {
        const r = r0 + (r1 - r0) * (j / rings);
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          positions.push(x, hFn(x, z), z);
          normals.push(0, 1, 0);
          if (uvMode === "disc") uvs.push(x / uv + 0.5, z / uv + 0.5);
          else if (uvMode === "world") uvs.push(x / uv, z / uv);
          else uvs.push((i / segments) * (uv || 10), (j / rings) * (uv ? uv * 0.3 : 3));
        }
      }
      for (let j = 0; j < rings; j++) {
        for (let i = 0; i < segments; i++) {
          const a = j * (segments + 1) + i;
          const b = a + 1;
          const c = a + segments + 1;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      const vd = new BABYLON.VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.normals = normals;
      vd.uvs = uvs;
      const mesh = new BABYLON.Mesh(name, scene);
      vd.applyToMesh(mesh, true);
      mesh.material = material;
      mesh.receiveShadows = true;
      // Pickable on purpose: bullets have to hit the ground (craters, dust) and
      // the footstep probe needs a surface name to read.
      mesh.isPickable = true;
      meshes.push(mesh);
      return mesh;
    }

    function texture(file, uScale, vScale) {
      try {
        const t = new BABYLON.Texture(file, scene);
        t.uScale = uScale;
        t.vScale = vScale;
        t.anisotropicFilteringLevel = 8;
        return t;
      } catch (err) {
        return null;
      }
    }

    // The scans' own sand and rock: same palette as the demo map, so the island
    // reads as the same world rather than a different art pass.
    const sandMat = new BABYLON.PBRMaterial("isSand", scene);
    sandMat.albedoTexture = texture("assets/nama/tex/gravelly_sand_diffuse.jpg", 16, 16);
    sandMat.bumpTexture = texture("assets/nama/tex/gravelly_sand_nor_gl.jpg", 20, 20);
    if (sandMat.bumpTexture) sandMat.bumpTexture.level = 0.9;
    sandMat.albedoColor = BABYLON.Color3.FromHexString(sandMat.albedoTexture ? "#ffffff" : "#d8c6a6");
    sandMat.metallic = 0;
    sandMat.roughness = 0.97;
    sandMat.environmentIntensity = 0;

    // Grass: generated noise rather than a scan, because the collection has no
    // grass. Two tones of dry green with a little straw, tiled tight.
    const grassTex = new BABYLON.DynamicTexture("isGrassTex", { width: 256, height: 256 }, scene, false);
    {
      const ctx = grassTex.getContext();
      ctx.fillStyle = "#6f7f4a";
      ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        const g = 90 + rng() * 60;
        ctx.fillStyle = "rgba(" + Math.round(g * 0.72) + "," + Math.round(g) + "," + Math.round(g * 0.52) + "," + (0.18 + rng() * 0.4) + ")";
        const s = 1 + rng() * 3.2;
        ctx.fillRect(rng() * 256, rng() * 256, s, s);
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = "rgba(186,170,110," + (0.10 + rng() * 0.25) + ")";
        ctx.fillRect(rng() * 256, rng() * 256, 1.6 + rng() * 2.4, 1);
      }
      grassTex.update(false);
    }
    grassTex.uScale = 26;
    grassTex.vScale = 26;

    const grassMat = new BABYLON.PBRMaterial("isGrass", scene);
    grassMat.albedoTexture = grassTex;
    grassMat.albedoColor = BABYLON.Color3.FromHexString("#ffffff");
    grassMat.metallic = 0;
    grassMat.roughness = 0.96;
    grassMat.environmentIntensity = 0;

    ring("islandGrass", 0, FLAT + 0.5, 96, 6, heightAt, grassMat, 1);
    ring("islandBeach", FLAT, SHORE, 96, 14, heightAt, sandMat, 4);
    // The seabed carries on past the beach: the water is translucent, so it needs
    // a floor all the way out to the horizon instead of a hole into the void.
    ring("islandSeabed", SHORE - 0.4, 300, 96, 4, () => -2.85, sandMat, 6);
    slopes.push({
      name: "islandTerrain",
      height: heightAt,
      contains: (x, z) => x * x + z * z < SHORE * SHORE,
      mesh: null,
    });

    // Wild grass tufts: a few thousand instanced blades would be cheap but read
    // as a rug. Sparse clumps around the rock bases give the flat grass scale.
    const tuftMat = new BABYLON.PBRMaterial("isTuft", scene);
    tuftMat.albedoColor = BABYLON.Color3.FromHexString("#8b9455");
    tuftMat.metallic = 0;
    tuftMat.roughness = 0.95;
    tuftMat.environmentIntensity = 0;
    const tuft = BABYLON.MeshBuilder.CreateCylinder("isTuft", { diameterTop: 0.02, diameterBottom: 0.16, height: 0.42, tessellation: 4 }, scene);
    tuft.material = tuftMat;
    tuft.isPickable = false;
    tuft.receiveShadows = true;
    const tufts = [];
    for (let i = 0; i < 260; i++) {
      const a = rng() * Math.PI * 2;
      const r = 14 + rng() * 24;
      const t = tuft.createInstance("tuft" + i);
      t.position.set(Math.cos(a) * r, 0.19, Math.sin(a) * r);
      t.rotation.y = rng() * Math.PI;
      t.scaling.set(0.7 + rng() * 0.9, 0.6 + rng() * 1.2, 0.7 + rng() * 0.9);
      // Per-tuft wind and spring: different phases and rates stop the field from
      // pulsing in unison, and different stiffness means each blade recovers from
      // a shove at its own speed. Cos/sin of the yaw converts a world-space lean
      // into this instance's rotated frame.
      t.__wind = {
        phase: rng() * Math.PI * 2,
        rate: 0.7 + rng() * 0.9,
        amp: 0.055 + rng() * 0.085,
        stiff: 14 + rng() * 26,
        c: Math.cos(t.rotation.y),
        s: Math.sin(t.rotation.y),
        bx: 0, bz: 0, vx: 0, vz: 0,
      };
      tufts.push(t);
    }

    // ---- water ------------------------------------------------------------
    // A lit surface, not a blue disc. One radial gradient carries the colour and
    // the transparency (clear turquoise shallows over the sand, steel blue when
    // it deepens), and a tiled water normal map scrolls underneath it, so the
    // sky probe reflects off moving ripples and the sun breaks into sparkle.
    // `assets/water/waterbump.png` is Babylon's own water bump map (Apache-2.0).
    function waterGradient(name, stops) {
      const px = 512;
      const tex = new BABYLON.DynamicTexture(name, { width: px, height: px }, scene, false);
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, px, px);
      const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
      for (const [at, color] of stops) g.addColorStop(at, color);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, px, px);
      tex.update(false);
      tex.hasAlpha = true;
      tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
      return tex;
    }

    // Gradient stops run 0..1 from the centre to the 280 m edge, so 0.176 is the
    // ~49 m waterline. The shallow end is almost clear (you read the sand and the
    // caustics straight through it), then it saturates to turquoise, teal and
    // finally a deep blue-green that the distance fog lifts again at the horizon.
    const waterColor = waterGradient("isWaterColor", [
      [0.00, "#c8f6e6"], [0.14, "#a9efdc"], [0.176, "#7ce4d2"],
      [0.22, "#4ed3c4"], [0.28, "#2bbcb6"], [0.38, "#159aa4"],
      [0.55, "#0f7590"], [1.0, "#0d5c78"],
    ]);
    const waterAlpha = waterGradient("isWaterAlpha", [
      [0.00, "rgba(255,255,255,0.22)"], [0.14, "rgba(255,255,255,0.26)"],
      [0.176, "rgba(255,255,255,0.32)"], [0.22, "rgba(255,255,255,0.45)"],
      [0.28, "rgba(255,255,255,0.6)"], [0.38, "rgba(255,255,255,0.76)"],
      [0.55, "rgba(255,255,255,0.88)"], [1.0, "rgba(255,255,255,0.95)"],
    ]);

    const bumpTex = texture("assets/water/waterbump.png", 60, 60);
    if (bumpTex) {
      bumpTex.level = 0.62;
      bumpTex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
      bumpTex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    }

    const waterMat = new BABYLON.PBRMaterial("isWater", scene);
    waterMat.albedoTexture = waterColor;
    waterMat.albedoColor = BABYLON.Color3.White();
    waterMat.opacityTexture = waterAlpha;
    waterMat.opacityTexture.getAlphaFromRGB = false;
    waterMat.bumpTexture = bumpTex;
    waterMat.metallic = 0;
    waterMat.roughness = 0.06;
    waterMat.indexOfRefraction = 1.333;
    waterMat.environmentIntensity = 1.15;
    // Water is the one material that wants the full reflection probe even when
    // the profile dims the fill for everything else (see js/quality.js).
    waterMat.metadata = { keepEnv: true };
    waterMat.clearCoat.isEnabled = true;
    waterMat.clearCoat.intensity = 0.5;
    waterMat.clearCoat.roughness = 0.07;
    waterMat.backFaceCulling = false;

    const waterMesh = ring("isWater", 26, 280, 160, 30, () => WATER_Y, waterMat, 560, "disc");
    waterMesh.isPickable = false;
    waterMesh.receiveShadows = false;
    // Transparent draw order: the sea first, then the surf on top of it.
    waterMesh.alphaIndex = 0;

    // Sea foam: a tileable lace of soft blobs and bubbles, drawn wrapped so the
    // texture repeats without a seam. The bands sit at a fixed height, so the
    // rising beach buries their inner edge and the foam stops exactly at the
    // waterline, wherever the sand happens to be.
    function foamMask(name) {
      const px = 512;
      const tex = new BABYLON.DynamicTexture(name, { width: px, height: px }, scene, false);
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, px, px);
      let seed = 0x9e3779b9;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const blob = (x, y, r, a) => {
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const cx = x + ox * px;
            const cy = y + oy * px;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, "rgba(255,255,255," + a + ")");
            g.addColorStop(0.55, "rgba(255,255,255," + a * 0.55 + ")");
            g.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      };
      for (let i = 0; i < 220; i++) blob(rnd() * px, rnd() * px, 20 + rnd() * 54, 0.07 + rnd() * 0.14);
      for (let i = 0; i < 380; i++) blob(rnd() * px, rnd() * px, 7 + rnd() * 15, 0.14 + rnd() * 0.2);
      for (let i = 0; i < 720; i++) blob(rnd() * px, rnd() * px, 1.6 + rnd() * 5, 0.28 + rnd() * 0.5);
      // Erode round holes so the lace breaks up and the water shows through.
      ctx.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 240; i++) {
        const x = rnd() * px;
        const y = rnd() * px;
        const r = 3 + rnd() * 17;
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const cx = x + ox * px;
            const cy = y + oy * px;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, "rgba(0,0,0,0.85)");
            g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
      tex.update(false);
      tex.hasAlpha = true;
      tex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
      tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
      return tex;
    }

    // Caustics: the net of light the sun throws through the ripples onto the
    // sand. Every wave number is an integer, so the mask tiles; additive blending
    // brightens the sand rather than painting a pattern on top of it.
    function causticsMask(name) {
      const px = 512;
      const tex = new BABYLON.DynamicTexture(name, { width: px, height: px }, scene, false);
      const ctx = tex.getContext();
      const img = ctx.createImageData(px, px);
      const data = img.data;
      const T = Math.PI * 2;
      for (let y = 0; y < px; y++) {
        const v = y / px;
        const wob = Math.sin(T * v) * 0.2 + Math.sin(T * 2 * v + 1.1) * 0.11;
        for (let x = 0; x < px; x++) {
          const u = x / px;
          const a = Math.sin(T * (2 * u + v) + 0.7);
          const b = Math.sin(T * (u - 2 * v) + 2.1);
          const c = Math.sin(T * (3 * u + 2 * v + wob) + 1.3);
          const h = a * 0.5 + b * 0.5 + c * 0.3;
          // Bright ridges where the waves cancel: a net of thin veins.
          let k = 1 - Math.min(1, Math.abs(h) * 0.9);
          k *= k * k * k;
          const i = (y * px + x) * 4;
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
          data[i + 3] = Math.round(k * 235);
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.update(false);
      tex.hasAlpha = true;
      tex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
      tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
      return tex;
    }

    const causticsTex = causticsMask("isCausticsTex");
    const causticsMat = new BABYLON.StandardMaterial("isCaustics", scene);
    causticsMat.diffuseColor = BABYLON.Color3.Black();
    causticsMat.emissiveColor = BABYLON.Color3.FromHexString("#a8f2e2");
    causticsMat.specularColor = BABYLON.Color3.Black();
    causticsMat.disableLighting = true;
    causticsMat.backFaceCulling = false;
    causticsMat.alpha = 0.4;
    causticsMat.alphaMode = BABYLON.Engine.ALPHA_ADD;
    causticsMat.opacityTexture = causticsTex;
    causticsMat.opacityTexture.getAlphaFromRGB = false;
    causticsMat.zOffset = -1;
    // Starts just past the waterline (the beach is dry before that) and fades
    // out where the water gets deep enough to hide its own floor.
    const seabedAt = (x, z) => (Math.hypot(x, z) < SHORE - 0.6 ? heightAt(x, z) : -2.85);
    const causticsMesh = ring("isCaustics", 50.5, 96, 128, 8, (x, z) => seabedAt(x, z) + 0.015, causticsMat, 7, "world");
    causticsMesh.isPickable = false;
    causticsMesh.receiveShadows = false;
    causticsMesh.alphaIndex = -1;      // under the water, before the surface blends

    const foamTex = foamMask("isFoamTex");
    const foamBands = [];
    function foamBand(name, r0, r1, tile, base, amp, speed, swell, phase, hex) {
      const mat = new BABYLON.StandardMaterial(name + "Mat", scene);
      mat.diffuseColor = BABYLON.Color3.Black();
      mat.emissiveColor = BABYLON.Color3.FromHexString(hex);
      mat.specularColor = BABYLON.Color3.Black();
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.alpha = base;
      mat.opacityTexture = foamTex;
      mat.opacityTexture.getAlphaFromRGB = false;
      mat.zOffset = -1;
      const mesh = ring(name, r0, r1, 128, 3, () => WATER_Y + 0.02, mat, tile, "world");
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      // The swell animates the scale, so this mesh must not be frozen with the
      // other static scenery (js/main.js honours metadata.movable).
      mesh.metadata = { movable: true };
      mesh.alphaIndex = 1;
      foamBands.push({ mesh, mat, base, amp, speed, swell, phase, rate: 0.55 + Math.random() * 0.3 });
    }
    foamBand("isFoamEdge", 47.2, 52.5, 6.5, 0.72, 0.18, 0.55, 0.006, 0.0, "#ffffff");
    foamBand("isFoamSurf", 50.12, 58, 9, 0.38, 0.12, 0.32, 0.01, 1.9, "#eafaf8");

    // Water and surf move on their own clock, driven from js/main.js with the
    // same dt the rest of the frame uses.
    let waterTime = 0;
    const water = {
      update(dt) {
        waterTime += Math.min(dt, 0.05);
        if (bumpTex) {
          // One map, two drift rates: the ripples crawl and also wander, so the
          // surface never repeats the same motion.
          bumpTex.uOffset = waterTime * 0.00075 + Math.sin(waterTime * 0.05) * 0.0004;
          bumpTex.vOffset = waterTime * 0.00045 + Math.cos(waterTime * 0.04) * 0.0003;
        }
        foamTex.uOffset = waterTime * 0.016;
        foamTex.vOffset = waterTime * 0.009;
        // Caustics shimmer in place: the net wanders on a Lissajous path rather
        // than sliding across the sand like a decal.
        causticsTex.uOffset = 0.32 + Math.sin(waterTime * 0.21) * 0.055;
        causticsTex.vOffset = 0.61 + Math.cos(waterTime * 0.17) * 0.045;
        causticsMat.alpha = 0.34 + 0.08 * Math.sin(waterTime * 0.55);
        for (const band of foamBands) {
          band.mat.alpha = band.base + band.amp * Math.sin(waterTime * band.rate + band.phase);
          // The swash runs in and out: the band breathes a few centimetres.
          const s = 1 + band.swell * Math.sin(waterTime * band.rate * 0.7 + band.phase);
          band.mesh.scaling.set(s, 1, s);
        }
      },
    };

    // ---- invisible ring so the water stays scenery -------------------------
    const wallMat = new BABYLON.StandardMaterial("isBoundMat", scene);
    wallMat.alpha = 0;
    const SEGMENTS = 16;
    const segLen = 2 * (BOUND + 0.6) * Math.tan(Math.PI / SEGMENTS);
    for (let i = 0; i < SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const wall = BABYLON.MeshBuilder.CreateBox("isBound" + i, { width: segLen, height: 12, depth: 1.2 }, scene);
      wall.position.set(Math.sin(a) * (BOUND + 0.6), 6, Math.cos(a) * (BOUND + 0.6));
      wall.rotation.y = a;
      wall.material = wallMat;
      wall.isVisible = false;
      wall.computeWorldMatrix(true);
      const info = wall.getBoundingInfo();
      info.update(wall.getWorldMatrix());
      colliders.push({ min: info.boundingBox.minimumWorld.clone(), max: info.boundingBox.maximumWorld.clone(), mesh: null });
    }

    // ---- palette ----------------------------------------------------------
    const pbr = (name, hex, roughness, metallic) => {
      const m = new BABYLON.PBRMaterial(name, scene);
      m.albedoColor = BABYLON.Color3.FromHexString(hex);
      m.metallic = metallic == null ? 0 : metallic;
      m.roughness = roughness == null ? 0.9 : roughness;
      m.environmentIntensity = 0;
      return m;
    };

    const glassMat = new BABYLON.StandardMaterial("isGlass", scene);
    glassMat.diffuseColor = BABYLON.Color3.FromHexString("#a9cbdf");
    glassMat.specularColor = new BABYLON.Color3(0.9, 0.96, 1);
    glassMat.specularPower = 110;
    glassMat.alpha = 0.24;
    glassMat.backFaceCulling = false;

    const MAT = {
      concrete: pbr("isConcrete", "#d6d0c3", 0.93),
      concreteDark: pbr("isConcreteDark", "#b4ada0", 0.9),
      deck: pbr("isDeck", "#9c8062", 0.88),
      plank: pbr("isPlank", "#8a6a48", 0.85),
      roof: pbr("isRoof", "#a8a49b", 0.94),
      wood: pbr("isWood", "#7b5636", 0.8),
      dark: pbr("isDark", "#33373d", 0.55),
      metal: pbr("isMetal", "#7c848c", 0.4, 0.55),
      rail: pbr("isRail", "#8d959d", 0.35, 0.6),
      fabric: pbr("isFabric", "#2f3b45", 0.95),
      canvas: pbr("isCanvas", "#d8cbb4", 0.95),
      plant: pbr("isPlant", "#3f7a52", 0.92),
      pot: pbr("isPot", "#6b5647", 0.95),
      crate: pbr("isCrate", "#c9a26a", 0.8),
      barrel: pbr("isBarrel", "#3f6b73", 0.55, 0.3),
      glass: glassMat,
    };

    // ---- helpers ----------------------------------------------------------
    // y is the BOTTOM of the box, like the arena and the office.
    function box(name, w, h, d, x, y, z, material, collideIt) {
      const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y + h / 2, z);
      m.material = material || null;
      m.receiveShadows = true;
      meshes.push(m);
      let c = null;
      if (collideIt !== false) {
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        c = { min: bb.minimumWorld.clone(), max: bb.maximumWorld.clone(), mesh: m };
        colliders.push(c);
      }
      if (w * h * d > 0.8) m.metadata = Object.assign({}, m.metadata, { cast: true });
      return { mesh: m, collider: c };
    }

    function prop(name, w, h, d, x, y, z, material, def) {
      const r = box(name, w, h, d, x, y, z, material, true);
      registered.push({
        mesh: r.mesh,
        collider: r.collider,
        def: Object.assign({ size: Math.max(0.1, Math.min(w, h, d)) }, def || {}),
      });
      return r.mesh;
    }

    function raw(w, h, d, x, y, z) {
      const m = BABYLON.MeshBuilder.CreateBox("isPart" + (serial++), { width: w, height: h, depth: d }, scene);
      m.position.set(x, y + h / 2, z);
      return m;
    }

    // Merged furniture, with the geometry baked back to the object's own origin
    // so carrying or knocking it moves it instead of swinging it about the map.
    function furniture(name, parts, material, def, opt) {
      const settings = opt || {};
      const merged = parts.length > 1;
      const mesh = merged ? BABYLON.Mesh.MergeMeshes(parts, true, true, undefined, false, false) : parts[0];
      if (!mesh) return null;
      mesh.name = name;
      mesh.material = material || null;
      mesh.receiveShadows = true;
      meshes.push(mesh);
      mesh.computeWorldMatrix(true);
      const centre = merged ? mesh.getBoundingInfo().boundingBox.centerWorld.clone() : BABYLON.Vector3.Zero();
      if (merged && centre.lengthSquared() > 1e-8) {
        mesh.bakeTransformIntoVertices(BABYLON.Matrix.Translation(-centre.x, -centre.y, -centre.z));
        mesh.position.set(centre.x, centre.y, centre.z);
        mesh.computeWorldMatrix(true);
        mesh.refreshBoundingInfo();
      }
      const bb = mesh.getBoundingInfo();
      bb.update(mesh.getWorldMatrix());
      const world = bb.boundingBox;
      let c = null;
      if (!settings.noCollider) {
        c = { min: world.minimumWorld.clone(), max: world.maximumWorld.clone(), mesh };
        colliders.push(c);
      }
      if (def) {
        const s = Math.min(
          world.maximumWorld.x - world.minimumWorld.x,
          world.maximumWorld.y - world.minimumWorld.y,
          world.maximumWorld.z - world.minimumWorld.z
        );
        registered.push({ mesh, collider: c, def: Object.assign({ size: Math.max(0.1, s) }, def) });
      }
      return mesh;
    }

    // ---- spawn, deck and path ---------------------------------------------
    const SPAWN = new BABYLON.Vector3(0, 0, 30);

    // A plinth under the building: a 16 cm step reads as a threshold and keeps
    // the interior floor clear of the grass.
    box("deck", 31.6, DECK, 17.6, 0, 0, -14, MAT.deck);
    // Path from spawn to the front steps, sand instead of grass.
    const path = BABYLON.MeshBuilder.CreateGround("path", { width: 4.4, height: 34, subdivisions: 1 }, scene);
    path.position.set(0, 0.012, 11);
    path.material = sandMat;
    path.receiveShadows = true;
    path.isPickable = true;
    meshes.push(path);

    // ---- building ---------------------------------------------------------
    const X0 = -15.2;
    const X1 = 15.2;
    const Z0 = -22;
    const Z1 = -6;

    // Panels along one axis, so a wall is a run of breakable pieces rather than
    // one indestructible slab.
    function panelRun(name, x0, z0, x1, z1, y, h, mat, def, thickness) {
      const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const len = alongX ? x1 - x0 : z1 - z0;
      const total = Math.abs(len);
      const sign = len >= 0 ? 1 : -1;
      const n = Math.max(1, Math.round(total / 3));
      const step = total / n;
      const t = thickness || 0.28;
      for (let i = 0; i < n; i++) {
        const d = (i + 0.5) * step;
        const px = alongX ? x0 + sign * d : x0;
        const pz = alongX ? z0 : z0 + sign * d;
        const w = alongX ? step - 0.04 : t;
        const dd = alongX ? t : step - 0.04;
        prop(name + "." + (serial++), w, h, dd, px, y, pz, mat, def);
      }
    }

    function glassRun(name, x0, z0, x1, z1, y, h) {
      const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const len = alongX ? x1 - x0 : z1 - z0;
      const total = Math.abs(len);
      const sign = len >= 0 ? 1 : -1;
      const n = Math.max(1, Math.round(total / 2.4));
      const step = total / n;
      for (let i = 0; i < n; i++) {
        const d = (i + 0.5) * step;
        const px = alongX ? x0 + sign * d : x0;
        const pz = alongX ? z0 : z0 + sign * d;
        prop(name + "." + (serial++), alongX ? step - 0.12 : 0.08, h, alongX ? 0.08 : step - 0.12,
          px, y, pz, MAT.glass, { hp: 1, kind: "glass", pieces: 6, hex: "#a9cbdf", size: 0.4 })
          .isPickable = true;
        // Mullion between panes.
        box(name + ".mull." + (serial++), alongX ? 0.1 : 0.14, h, alongX ? 0.14 : 0.1,
          px + (alongX ? step / 2 : 0), y, pz + (alongX ? 0 : step / 2), MAT.metal, false);
      }
    }

    // Ground floor: back wall solid with a window band, sides with window bands,
    // front open on columns. The open front is what makes it read as a resort
    // lobby from the spawn, and it gives the chase camera room.
    panelRun("wall.back", X0, Z0, X1, Z0, DECK, 1.05, MAT.concrete,
      { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
    glassRun("glass.back", X0 + 0.4, Z0, X1 - 0.4, Z0, DECK + 1.05, 1.6);
    panelRun("wall.backtop", X0, Z0, X1, Z0, DECK + 2.65, GF - DECK - 2.65, MAT.concrete,
      { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });

    for (const side of [-1, 1]) {
      const x = side > 0 ? X1 : X0;
      panelRun("wall.side" + side, x, Z0 + 0.4, x, Z1 - 0.4, DECK, 1.05, MAT.concrete,
        { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
      glassRun("glass.side" + side, x, Z0 + 0.4, x, Z1 - 0.4, DECK + 1.05, 1.6);
      panelRun("wall.sidetop" + side, x, Z0 + 0.4, x, Z1 - 0.4, DECK + 2.65, GF - DECK - 2.65, MAT.concrete,
        { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
      // Corner piers.
      for (const z of [Z0, Z1]) {
        box("pier." + side + "." + serial++, 0.65, GF, 0.65, x, DECK, z, MAT.concreteDark);
      }
    }

    // Front colonnade: six square columns, no glass, always walkable.
    for (const x of [X0, -9, -3, 3, 9, X1]) {
      box("column." + serial++, 0.6, GF - DECK, 0.6, x, DECK, Z1, MAT.concreteDark);
      // Beam across the top of the columns, tying the facade together.
    }
    box("facadeBeam", X1 - X0 + 0.6, 0.45, 0.7, 0, F2 - 0.45, Z1, MAT.concreteDark);

    // Second floor slab, in four pieces around the east stair opening.
    const SLAB = 0.3;
    const HOLE_X0 = 10.4;
    const HOLE_X1 = 13.6;
    const HOLE_Z0 = -13.2;
    const HOLE_Z1 = -6.6;
    const SY = GF;
    box("slab.w", HOLE_X0 - X0, SLAB, Z1 - Z0 + 0.6, (X0 + HOLE_X0) / 2, SY, (Z0 + Z1) / 2, MAT.concrete);
    box("slab.e", X1 - HOLE_X1, SLAB, Z1 - Z0 + 0.6, (HOLE_X1 + X1) / 2, SY, (Z0 + Z1) / 2, MAT.concrete);
    box("slab.n", HOLE_X1 - HOLE_X0, SLAB, HOLE_Z0 - Z0, (HOLE_X0 + HOLE_X1) / 2, SY, (Z0 + HOLE_Z0) / 2, MAT.concrete);
    box("slab.s", HOLE_X1 - HOLE_X0, SLAB, Z1 - HOLE_Z1 + 0.6, (HOLE_X0 + HOLE_X1) / 2, SY, (HOLE_Z1 + Z1) / 2 + 0.3, MAT.concrete);

    // Balcony: 3.4 m of deck hanging over the front, on four columns, so the
    // building has a silhouette instead of being a box with a lid.
    box("balcony", X1 - X0, SLAB, 3.6, 0, SY, Z1 + 1.8, MAT.deck);
    for (const x of [X0 + 0.9, -7.2, 7.2, X1 - 0.9]) {
      box("balconyPost." + serial++, 0.32, SY, 0.32, x, DECK, Z1 + 2.9, MAT.concreteDark);
    }
    // Balcony rail: a solid knee rail plus posts, collidable so nobody walks off
    // by accident (you can still jump it).
    box("balconyRail", X1 - X0, 1.05, 0.1, 0, F2, Z1 + 3.5, MAT.rail);
    for (let x = X0 + 0.6; x <= X1 - 0.4; x += 2.1) {
      box("balRailPost." + serial++, 0.07, 2.9, 0.07, x, F2, Z1 + 3.45, MAT.rail, false);
    }

    // Second floor walls: same window bands, but the front is the open balcony.
    panelRun("wall.f2back", X0, Z0, X1, Z0, F2, 1.0, MAT.concrete,
      { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
    glassRun("glass.f2back", X0 + 0.4, Z0, X1 - 0.4, Z0, F2 + 1.0, 1.85);
    panelRun("wall.f2backtop", X0, Z0, X1, Z0, F2 + 2.85, ROOF - SLAB - (F2 + 2.85), MAT.concrete,
      { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
    for (const side of [-1, 1]) {
      const x = side > 0 ? X1 : X0;
      panelRun("wall.f2side" + side, x, Z0 + 0.4, x, Z1 - 0.4, F2, 1.0, MAT.concrete,
        { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
      glassRun("glass.f2side" + side, x, Z0 + 0.4, x, Z1 - 0.4, F2 + 1.0, 1.85);
      panelRun("wall.f2sidetop" + side, x, Z0 + 0.4, x, Z1 - 0.4, F2 + 2.85, ROOF - SLAB - (F2 + 2.85), MAT.concrete,
        { hp: 5, kind: "wall", pieces: 5, hex: "#d6d0c3" });
    }

    // Roof, in four pieces around the west stair hatch.
    const RH_X0 = -13.6;
    const RH_X1 = -10.4;
    const RH_Z0 = -14.3;
    const RH_Z1 = -8.1;
    const RY = ROOF - 0.25;
    box("roof.w", RH_X0 - X0, 0.25, Z1 - Z0 + 0.5, (X0 + RH_X0) / 2, RY, (Z0 + Z1) / 2, MAT.roof);
    box("roof.e", X1 - RH_X1, 0.25, Z1 - Z0 + 0.5, (RH_X1 + X1) / 2, RY, (Z0 + Z1) / 2, MAT.roof);
    box("roof.n", RH_X1 - RH_X0, 0.25, RH_Z0 - Z0, (RH_X0 + RH_X1) / 2, RY, (Z0 + RH_Z0) / 2, MAT.roof);
    box("roof.s", RH_X1 - RH_X0, 0.25, Z1 - RH_Z1 + 0.5, (RH_X0 + RH_X1) / 2, RY, (RH_Z1 + Z1) / 2 + 0.25, MAT.roof);

    // Parapet and the hatch railing.
    box("parapetN", X1 - X0 + 0.4, 1.0, 0.25, 0, ROOF, Z0, MAT.concreteDark);
    for (const side of [-1, 1]) {
      box("parapet" + side, 0.25, 1.0, Z1 - Z0, side > 0 ? X1 : X0, ROOF, (Z0 + Z1) / 2, MAT.concreteDark);
    }
    box("parapetS", X1 - X0 + 0.4, 1.0, 0.25, 0, ROOF, Z1, MAT.concreteDark);
    box("hatchRail.n", RH_X1 - RH_X0 + 0.2, 0.5, 0.1, (RH_X0 + RH_X1) / 2, ROOF, RH_Z0, MAT.rail);
    box("hatchRail.s", RH_X1 - RH_X0 + 0.2, 0.5, 0.1, (RH_X0 + RH_X1) / 2, ROOF, RH_Z1, MAT.rail);
    box("hatchRail.w", 0.1, 0.5, RH_Z1 - RH_Z0, RH_X0, ROOF, (RH_Z0 + RH_Z1) / 2, MAT.rail, false);

    // Roof furniture: vents, a water tank on legs, a few loungers.
    for (const [x, z] of [[8, -19], [2.5, -20.5], [-6, -19.5]]) {
      box("vent." + serial++, 0.9, 0.7, 0.9, x, ROOF, z, MAT.metal);
      box("ventTop." + serial++, 1.05, 0.12, 1.05, x, ROOF + 0.7, z, MAT.metal, false);
    }
    box("tank", 2.2, 1.8, 2.2, 6, ROOF + 0.9, -9.5, MAT.metal);
    for (const [dx, dz] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) {
      box("tankLeg." + serial++, 0.14, 0.9, 0.14, 6 + dx, ROOF, -9.5 + dz, MAT.metal, false);
    }

    // ---- stairs -----------------------------------------------------------
    const RISE = 0.176;
    const TREAD = 0.2794;

    function stair(name, x, width, zBottom, zTop, y0, y1) {
      const n = Math.max(2, Math.round((y1 - y0) / RISE));
      const r = (y1 - y0) / n;
      const tread = Math.abs(zTop - zBottom) / n;
      const sign = Math.sign(zTop - zBottom);
      for (let k = 1; k <= n; k++) {
        box(name + k, width, r * k, tread, x, y0, zBottom + sign * (k - 0.5) * tread, MAT.concrete);
      }
      // Handrails: sloped boxes on both sides, aligned to the flight.
      const run = Math.abs(zTop - zBottom);
      const angle = Math.atan2(y1 - y0, run) * -sign;
      for (const s of [-1, 1]) {
        const rail = box(name + "rail" + s, 0.08, 0.08, Math.hypot(run, y1 - y0), x + s * (width / 2 + 0.06),
          (y0 + y1) / 2 + 0.95, (zBottom + zTop) / 2, MAT.rail, false);
        rail.mesh.rotation.x = angle;
      }
      return n;
    }

    const STAIR_X = 12;
    stair("stairUp", STAIR_X, 2.4, Z1 - 0.7, HOLE_Z0 + 0.1, DECK, F2);
    stair("stairRoof", -12, 2.2, -8.6, -14.1, F2, ROOF);

    // ---- interior --------------------------------------------------------
    const D = DECK;

    // Bar: counter island, back shelving, stools.
    furniture("bar.counter", [
      raw(6.2, 0.95, 0.72, -10.4, D, -16.6),
      raw(6.4, 0.08, 0.9, -10.4, D + 0.95, -16.6),
      raw(0.1, 0.95, 1.9, -13.55, D, -17.6),
    ], MAT.wood, { hp: 5, kind: "wood", pieces: 6, hex: "#7b5636" });
    furniture("bar.shelf", [
      raw(6.0, 0.08, 0.5, -10.4, D + 0.4, -21.4),
      raw(6.0, 0.08, 0.5, -10.4, D + 1.2, -21.4),
      raw(6.0, 0.08, 0.5, -10.4, D + 2.0, -21.4),
      raw(0.08, 2.2, 0.5, -13.3, D + 1.1, -21.4),
      raw(0.08, 2.2, 0.5, -7.5, D + 1.1, -21.4),
    ], MAT.metal, { hp: 4, kind: "metal", pieces: 6, hex: "#7c848c" }, { cast: true });

    function stool(x, z) {
      furniture("stool." + (serial++), [
        raw(0.42, 0.06, 0.42, x, D + 0.62, z),
        raw(0.07, 0.62, 0.07, x, D + 0.31, z),
        raw(0.34, 0.05, 0.34, x, D + 0.03, z),
      ], MAT.metal, { hp: 2, kind: "metal", pieces: 3, light: true, hex: "#7c848c" });
    }
    for (const x of [-12.6, -11.2, -9.8, -8.4]) stool(x, -15.6);

    function table(x, z, base) {
      const y = base || D;
      furniture("table." + (serial++), [
        raw(1.5, 0.07, 0.95, x, y + 0.74, z),
        raw(0.09, 0.74, 0.09, x - 0.62, y + 0.37, z - 0.36),
        raw(0.09, 0.74, 0.09, x + 0.62, y + 0.37, z - 0.36),
        raw(0.09, 0.74, 0.09, x - 0.62, y + 0.37, z + 0.36),
        raw(0.09, 0.74, 0.09, x + 0.62, y + 0.37, z + 0.36),
      ], MAT.wood, { hp: 3, kind: "wood", pieces: 5, hex: "#7b5636" }, { cast: true });
    }

    function chair(x, z, face, base) {
      const y = base || D;
      furniture("chair." + (serial++), [
        raw(0.46, 0.06, 0.46, x, y + 0.44, z),
        raw(0.44, 0.52, 0.06, x, y + 0.72, z + face * 0.2),
        raw(0.06, 0.44, 0.06, x - 0.17, y + 0.22, z + face * 0.15),
        raw(0.06, 0.44, 0.06, x + 0.17, y + 0.22, z + face * 0.15),
      ], MAT.fabric, { hp: 2, kind: "wood", pieces: 4, light: true, hex: "#2f3b45" });
    }

    for (const [x, z] of [[-1.5, -10.5], [2.6, -16.8], [-4.6, -19.2]]) {
      table(x, z);
      chair(x - 1.1, z, 1);
      chair(x + 1.1, z, 1);
      chair(x, z + 1.1, -1);
    }

    // Reception desk by the front east, with a monitor.
    furniture("reception", [
      raw(2.8, 1.0, 0.8, 8.6, D, -8.4),
      raw(3.0, 0.07, 0.95, 8.6, D + 1.0, -8.4),
    ], MAT.wood, { hp: 4, kind: "wood", pieces: 6, hex: "#7b5636" }, { cast: true });
    furniture("monitor", [
      raw(0.5, 0.32, 0.05, 8.6, D + 1.07, -8.55),
      raw(0.1, 0.12, 0.1, 8.6, D + 0.95, -8.55),
    ], MAT.dark, { hp: 1, kind: "glass", pieces: 5, hex: "#a9cbdf", light: true }, { noCollider: true });

    // Loose loot: crates and barrels inside and on the deck.
    function crate(x, y, z, s) {
      const size = s || 0.6;
      furniture("crate." + (serial++), [raw(size, size * 0.86, size, x, y + size * 0.43, z)], MAT.crate,
        { hp: 2, kind: "wood", pieces: 5, light: true, hex: "#c9a26a" });
    }

    function barrel(x, y, z) {
      const m = BABYLON.MeshBuilder.CreateCylinder("barrel." + (serial++), { diameter: 0.62, height: 0.9, tessellation: 14 }, scene);
      m.position.set(x, y + 0.45, z);
      m.material = MAT.barrel;
      m.receiveShadows = true;
      meshes.push(m);
      m.computeWorldMatrix(true);
      const info = m.getBoundingInfo();
      info.update(m.getWorldMatrix());
      const bb = info.boundingBox;
      const c = { min: bb.minimumWorld.clone(), max: bb.maximumWorld.clone(), mesh: m };
      colliders.push(c);
      registered.push({ mesh: m, collider: c, def: { hp: 3, kind: "metal", pieces: 5, light: true, hex: "#3f6b73", size: 0.5 } });
    }

    crate(12.6, D, -20.4, 0.75);
    crate(12.6, D + 0.65, -20.4, 0.6);
    crate(11.6, D, -19.6, 0.6);
    crate(-14, D, -9.2, 0.7);
    crate(-13.1, D, -9.4, 0.55);
    crate(4.4, D, -20.6, 0.65);
    barrel(13.6, D, -10.2);
    barrel(13.2, D, -9.2);

    // Outside: deck furniture, planters, and cover on the lawn.
    crate(6.2, 0, -3.6, 0.7);
    crate(7.0, 0, -4.4, 0.55);
    barrel(-7.4, 0, -3.2);
    barrel(-8.1, 0, -4.0);

    function planter(x, z) {
      prop("planter." + (serial++), 1.0, 0.7, 1.0, x, D, z, MAT.pot,
        { hp: 3, kind: "stone", pieces: 3, hex: "#6b5647" });
      furniture("planterleaf." + (serial++), [
        raw(1.0, 0.55, 1.0, x, D + 0.95, z),
        raw(0.7, 0.45, 0.7, x + 0.2, D + 1.35, z - 0.15),
        raw(0.6, 0.4, 0.6, x - 0.2, D + 1.4, z + 0.2),
      ], MAT.plant, { hp: 1, kind: "wood", pieces: 4, light: true, hex: "#3f7a52" }, { noCollider: true });
    }
    planter(-13.4, -6.8);
    planter(13.4, -6.8);

    // Second floor: a couple of tables looking over the balcony.
    table(-3.4, -4.4, F2);
    chair(-4.5, -4.4, 1, F2);
    chair(-2.3, -4.4, 1, F2);
    crate(-8.6, F2, -20.8, 0.6);
    barrel(8.8, F2, -20.2);

    // Sandbag cover on the lawn: stacked low walls, four pieces each, so the
    // open approach has hard cover without a maze.
    function sandbags(x, z, alongX) {
      const w = alongX ? 3.2 : 0.7;
      const d = alongX ? 0.7 : 3.2;
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 4; i++) {
          const off = (i - 1.5) * (alongX ? 0.78 : 0.78);
          prop("bag." + (serial++), alongX ? 0.74 : w, 0.34, alongX ? d : 0.74,
            x + (alongX ? off : 0), 0.34 * row, z + (alongX ? 0 : off), MAT.canvas,
            { hp: 3, kind: "stone", pieces: 4, hex: "#d8cbb4" });
        }
      }
    }
    sandbags(-11, 12, true);
    sandbags(11, 12, true);
    sandbags(-19, -1, false);
    sandbags(19, -1, false);

    // ---- street furniture -------------------------------------------------
    // The small stuff a firefight should wreck: fences, signs and bins. Each is
    // one merged prop, so a burst knocks it apart into the usual debris.
    function fence(x, z, len, alongX) {
      const parts = [];
      const n = Math.max(2, Math.round(len / 1.9));
      for (let i = 0; i <= n; i++) {
        const t = (i / n - 0.5) * len;
        parts.push(raw(0.14, 1.2, 0.14, x + (alongX ? t : 0), 0.6, z + (alongX ? 0 : t)));
      }
      for (const y of [0.45, 0.95]) {
        parts.push(raw(alongX ? len : 0.09, 0.12, alongX ? 0.09 : len, x, y, z));
      }
      furniture("fence." + (serial++), parts, MAT.plank,
        { hp: 2, kind: "wood", pieces: 6, hex: "#8a6a48" }, { cast: true });
    }

    function sign(x, z) {
      furniture("sign." + (serial++), [
        raw(0.12, 2.4, 0.12, x, 1.2, z),
        raw(1.3, 0.75, 0.1, x, 2.55, z),
        raw(1.45, 0.12, 0.14, x, 2.98, z),
      ], MAT.plank, { hp: 2, kind: "wood", pieces: 5, hex: "#8a6a48" }, { cast: true });
    }

    function bin(x, z) {
      const m = BABYLON.MeshBuilder.CreateCylinder("bin." + (serial++), {
        diameterTop: 0.58, diameterBottom: 0.48, height: 0.95, tessellation: 16,
      }, scene);
      m.position.set(x, 0.48, z);
      m.material = MAT.metal;
      m.receiveShadows = true;
      meshes.push(m);
      m.computeWorldMatrix(true);
      const info = m.getBoundingInfo();
      info.update(m.getWorldMatrix());
      const bb = info.boundingBox;
      const c = { min: bb.minimumWorld.clone(), max: bb.maximumWorld.clone(), mesh: m };
      colliders.push(c);
      registered.push({ mesh: m, collider: c, def: { hp: 2, kind: "metal", pieces: 4, light: true, hex: "#7c848c", size: 0.4 } });
    }

    fence(-8, 6, 7, true);
    fence(9, -0.5, 5, false);
    fence(-4, 21, 5, true);
    sign(-3.4, 26.5);
    sign(15.5, 30.5);
    bin(4.6, 27.5);
    bin(-12.4, -4.6);

    // ---- jetty ------------------------------------------------------------
    // A plank walkway out over the shallows: something to stand on, and a
    // landmark from spawn.
    const jettyZ = 37;
    box("jettyDeck", 3.0, 0.22, 11, 16, 0.45, jettyZ, MAT.plank);
    // Two treads at the landward end, so the walkway is a step up from the sand.
    box("jettyStep1", 3.0, 0.22, 0.7, 16, 0.08, 31.2, MAT.plank);
    box("jettyStep2", 3.0, 0.22, 0.7, 16, 0.24, 30.7, MAT.plank);
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        box("jettyPost." + i + s, 0.22, 1.9, 0.22, 16 + s * 1.25, -1.0, jettyZ - 5 + i * 2, MAT.plank, false);
      }
    }
    for (const s of [-1, 1]) {
      box("jettyRail." + s, 0.1, 0.95, 10, 16 + s * 1.42, 0.67, jettyZ, MAT.plank);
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

    // ---- scans ------------------------------------------------------------
    // Trees and rocks come from the same CC0 Namaqualand collection as the demo
    // map. They are heavy, so they stream in after the map is playable: the
    // fight does not wait for them, and their colliders are appended to the
    // shared list (the controller and the bots read it live).
    const SCANS = [
      { slug: "quiver_tree_01", height: 7.4, maxWidth: 4.6, solid: 0.34, shadow: true },
      { slug: "namaqualand_boulder_02", height: 2.6, maxWidth: 5.2, solid: 1.1, shadow: true },
      { slug: "namaqualand_boulders_01", height: 3.2, maxWidth: 9.0, solid: 1.5, shadow: true },
      { slug: "wild_rooibos_bush", height: 1.25, maxWidth: 2.8, solid: 0, shadow: true },
      { slug: "namaqualand_cliff_01", height: 9, maxWidth: 17, solid: 0, shadow: false },
    ];

    // Hand-placed, mirrored-ish coverage: the building owns the north, the spawn
    // the south, and these fill the flanks without walling the middle off.
    const PLAN = {
      quiver_tree_01: [
        [-25, 8, 1.0], [-31, 21, 1.05], [-18, 28, 0.9], [-33, -3, 1.0],
        [-26, -20, 0.95], [-13, -30, 0.9], [8, -32, 1.0], [20, -28, 0.95],
        [30, -15, 1.05], [34, 3, 1.0], [28, 17, 0.9], [21, 29, 0.95],
        [-8, 35, 0.9], [38, 25, 0.85], [13, 36, 0.8], [-38, -15, 1.0],
        [40, -7, 0.9], [-35, 32, 0.85],
      ],
      namaqualand_boulder_02: [
        [-9, 16, 1.0], [9, 17, 1.05], [-20, 3, 1.0], [19, 5, 1.0],
        [0, 23, 0.9], [-16, 22, 1.0], [16, 24, 0.95], [-30, 12, 1.05],
        [31, 12, 1.0], [-24, -9, 1.0], [24, -12, 0.95], [0, -3, 0.85],
      ],
      namaqualand_boulders_01: [
        [-27, 25, 1.0], [27, 27, 1.0], [-33, -22, 0.9], [33, -20, 0.95],
        [2, 33, 0.9], [-6, 6, 0.8],
      ],
      wild_rooibos_bush: [
        [-22, 6, 1.0], [-28, 19, 0.9], [22, 9, 1.0], [30, 20, 0.9],
        [-12, 24, 0.85], [12, 26, 0.9], [-30, -14, 0.9], [33, 0, 0.85],
        [-5, 34, 0.8], [18, -25, 0.9], [-19, -24, 0.85], [6, 28, 0.8],
        [36, 16, 0.8], [-36, 26, 0.85],
      ],
      namaqualand_cliff_01: [
        [0, -60, 1.0], [34, -50, 1.1], [56, -20, 1.0], [58, 12, 1.1],
        [40, 44, 1.0], [8, 63, 1.1], [-30, 52, 1.0], [-56, 24, 1.1],
        [-58, -10, 1.0], [-40, -46, 1.1], [-14, -62, 1.0], [24, 56, 1.0],
      ],
    };

    const sun = scene.getLightByName ? scene.getLightByName("sun") : null;
    const shadows = sun && sun.getShadowGenerator ? sun.getShadowGenerator() : null;
    const placed = [];
    const branches = [];      // scan trees and bushes that sway (see placeScan)
    let loadedScans = 0;

    // Foliage moves, rock does not. A tree only flexes at the trunk; a bush takes
    // a gust, a shoulder and a blast much more visibly.
    const SWAY = {
      quiver_tree_01: { amp: 0.008, rate: 0.55, stiff: 2.6, reach: 1.6, push: 0.05 },
      wild_rooibos_bush: { amp: 0.03, rate: 0.85, stiff: 7, reach: 2.2, push: 0.22 },
    };

    // Position-hashed jitter, so per-tree variation does not disturb the shared
    // rng stream the rest of the map is laid out with.
    const hash = (x, z) => {
      const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };

    function prepareScan(task, def) {
      const root = task.loadedMeshes[0];
      root.computeWorldMatrix(true);
      const bb = root.getHierarchyBoundingVectors(true);
      const native = Math.max(bb.max.y - bb.min.y, 1e-3);
      const footprint = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z, 1e-3);
      const s = Math.min(def.height / native, def.maxWidth / footprint);
      root.scaling.scaleInPlace(s);
      root.computeWorldMatrix(true);
      const bb2 = root.getHierarchyBoundingVectors(true);

      const wrap = new BABYLON.TransformNode("isProto_" + def.slug, scene);
      root.parent = wrap;
      root.position.y -= bb2.min.y;
      for (const mesh of root.getChildMeshes(false)) {
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        const mat = mesh.material;
        const foliage = mat && ((mat.needAlphaTesting && mat.needAlphaTesting()) || (mat.needAlphaBlending && mat.needAlphaBlending()));
        if (foliage) {
          mat.backFaceCulling = false;
          mat.twoSidedLighting = true;
          mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
          mat.useAlphaFromAlbedoTexture = true;
          mat.alphaCutOff = 0.4;
          if (mat.albedoTexture) mat.albedoTexture.hasAlpha = true;
        }
        if (!foliage && mesh.getTotalVertices() > 40000) {
          try { mesh.simplify([{ quality: 0.24, distance: 90 }], false); } catch (err) { /* keep full detail */ }
        }
        if (def.shadow && shadows) shadows.addShadowCaster(mesh, false);
      }
      const radius = Math.max(bb2.max.x - bb2.min.x, bb2.max.z - bb2.min.z) / 2;
      return { wrap, radius, height: bb2.max.y - bb2.min.y };
    }

    function placeScan(slug, proto, def, x, z, mul) {
      const k = (0.86 + rng() * 0.3) * (mul || 1);
      // false = clone the children too (true leaves an empty instance).
      const node = proto.wrap.clone("isScan" + (serial++) + "_" + slug, null, false);
      const y = heightAt(x, z);
      node.position.set(x, y, z);
      node.rotation.y = rng() * Math.PI * 2;
      node.scaling.setAll(k);
      node.setEnabled(!!window.__spGameStarted || window.__spGameStarted === undefined);
      node.computeWorldMatrix(true);
      const sway = SWAY[slug];
      for (const mesh of node.getChildMeshes(false)) {
        mesh.refreshBoundingInfo();
        // A swaying tree recomputes its children every frame; rock stays frozen.
        if (!sway) mesh.freezeWorldMatrix();
        mesh.doNotSyncBoundingInfo = true;
      }
      if (sway) {
        const j = hash(x, z);
        const j2 = hash(z + 3.1, x - 1.7);
        branches.push({
          node,
          c: Math.cos(node.rotation.y), s: Math.sin(node.rotation.y),
          amp: sway.amp * (0.7 + j * 0.7),
          rate: sway.rate * (0.85 + j2 * 0.4),
          phase: j2 * Math.PI * 2,
          stiff: sway.stiff * (0.85 + j * 0.3),
          reach: sway.reach, push: sway.push,
          bx: 0, bz: 0, vx: 0, vz: 0,
        });
      }
      placed.push(node);
      if (def.solid) {
        const half = proto.radius * k * 0.62;
        const h = proto.height * k;
        colliders.push({
          min: new BABYLON.Vector3(x - half, y, z - half),
          max: new BABYLON.Vector3(x + half, y + h, z + half),
          mesh: null,
        });
      }
    }

    function loadScans() {
      for (const def of SCANS) {
        BABYLON.SceneLoader.ImportMeshAsync("", "assets/nama/" + def.slug + "/", def.slug + ".gltf", scene)
          .then((task) => {
            const proto = prepareScan(task, def);
            proto.wrap.setEnabled(false);
            for (const [x, z, mul] of (PLAN[def.slug] || [])) placeScan(def.slug, proto, def, x, z, mul);
            loadedScans++;
          })
          .catch((err) => {
            console.warn("island scan failed:", def.slug, err && err.message);
          });
      }
    }

    if (!o.noAssets) loadScans();

    // Scans stream in after the lobby may already be up: hide them until the
    // deploy, then hand them to the showcase pass like any other map mesh.
    if (!window.__spGameStarted) {
      const wait = scene.onBeforeRenderObservable.add(() => {
        if (!window.__spGameStarted) return;
        for (const node of placed) node.setEnabled(true);
        scene.onBeforeRenderObservable.remove(wait);
      });
    }

    // Wind, legs and recovery. Bending is a per-tuft spring, so a blade shoved
    // by a boot springs back while its neighbour is still leaning; the 2.4 m
    // radius means you part a clump instead of only touching the two at your
    // feet, and the body's velocity drags the grass along with a sprint.
    let windTime = 0;
    const wind = {
      update(dt, pos, vel) {
        windTime += Math.min(dt, 0.05);
        const px = pos ? pos.x : 1e9;
        const pz = pos ? pos.z : 1e9;
        const vx = vel ? vel.x : 0;
        const vz = vel ? vel.z : 0;
        const drive = Math.min(1, Math.sqrt(vx * vx + vz * vz) / 7.2);
        const gust = 0.78 + 0.28 * Math.sin(windTime * 0.23);
        for (const t of tufts) {
          const w = t.__wind;
          const p = t.position;
          const dx = p.x - px;
          const dz = p.z - pz;
          const d2 = dx * dx + dz * dz;
          const near = d2 < 5.8 ? 1 - d2 / 5.8 : 0;
          const push = near * near * (0.14 + 0.55 * drive);
          const d = Math.sqrt(d2) || 1;

          // Lean away from the legs, plus a drag toward the direction of travel.
          let ux = (dx / d) * push + vx * 0.035 * drive * near;
          let uz = (dz / d) * push + vz * 0.035 * drive * near;
          // Idle sway: own phase, own rate, own amplitude, under a slow gust.
          ux += Math.sin(windTime * w.rate * 1.5 + w.phase + p.x * 0.7 + p.z * 0.5) * w.amp * gust;
          uz += Math.cos(windTime * w.rate * 1.15 + w.phase * 1.7 + p.x * 0.4) * w.amp * gust * 0.85;

          // World-space lean into the instance's own yaw/pitch frame.
          const wantX = w.s * ux + w.c * uz;
          const wantZ = -w.c * ux + w.s * uz;
          const k = w.stiff;
          const damp = 2 * Math.sqrt(k) * 0.6;
          w.vx += ((wantX - w.bx) * k - w.vx * damp) * dt;
          w.vz += ((wantZ - w.bz) * k - w.vz * damp) * dt;
          w.bx += w.vx * dt;
          w.bz += w.vz * dt;
          t.rotation.x = w.bx;
          t.rotation.z = w.bz;
        }

        // Trees sway at the trunk and bushes lean away from a passing body; both
        // spring back at their own rate instead of snapping to the wind value.
        for (const b of branches) {
          const node = b.node;
          const p = node.position;
          const dx = p.x - px;
          const dz = p.z - pz;
          const d2 = dx * dx + dz * dz;
          const near = d2 < b.reach * b.reach ? 1 - d2 / (b.reach * b.reach) : 0;
          const push = near * near * b.push * (0.45 + 0.55 * drive);
          const d = Math.sqrt(d2) || 1;
          let ux = (dx / d) * push + vx * 0.01 * drive * near;
          let uz = (dz / d) * push + vz * 0.01 * drive * near;
          ux += Math.sin(windTime * b.rate + b.phase) * b.amp * gust;
          uz += Math.cos(windTime * b.rate * 0.83 + b.phase * 1.7) * b.amp * gust * 0.9;
          const wantX = b.s * ux + b.c * uz;
          const wantZ = -b.c * ux + b.s * uz;
          const k = b.stiff;
          const damp = 2 * Math.sqrt(k) * 0.55;
          b.vx += ((wantX - b.bx) * k - b.vx * damp) * dt;
          b.vz += ((wantZ - b.bz) * k - b.vz * damp) * dt;
          b.bx += b.vx * dt;
          b.bz += b.vz * dt;
          node.rotation.x = b.bx;
          node.rotation.z = b.bz;
        }
      },

      /** An explosion nearby: foliage is thrown away from the point and springs
       *  back. Presentation only, and deliberately not physical. */
      blast(point, radius, power) {
        if (!point) return;
        const r = radius || 8;
        const k = power == null ? 1 : power;
        for (const b of branches) {
          const d = b.node.position.subtract(point);
          const dist = d.length();
          if (dist > r) continue;
          const f = (1 - dist / r) * (1 - dist / r) * k;
          if (dist < 1e-4) d.set(1, 0, 0);
          const inv = 1 / (dist || 1);
          b.vx += d.x * inv * f * b.amp * 28;
          b.vz += d.z * inv * f * b.amp * 28;
        }
      },
    };

    window.__island = {
      state: () => ({
        colliders: colliders.length,
        slopes: slopes.length,
        meshes: meshes.length,
        props: registered.length,
        scans: loadedScans,
        placed: placed.length,
        branches: branches.length,
      }),
      heightAt,
    };

    // Wet sand: a splash or a blast darkens and glosses the beach, then it
    // dries over a few seconds. Roughness variation is what sells the change.
    const DRY_ROUGH = 0.97;
    const DRY_ALBEDO = sandMat.albedoColor.clone();
    let wetness = 0;
    function wet(amount) {
      wetness = Math.min(1, wetness + (amount == null ? 0.35 : amount));
    }
    scene.onBeforeRenderObservable.add(() => {
      if (wetness <= 0) return;
      const dt = scene.getEngine().getDeltaTime() / 1000;
      wetness = Math.max(0, wetness - dt * 0.12);
      sandMat.roughness = DRY_ROUGH - 0.55 * wetness;
      sandMat.albedoColor = DRY_ALBEDO.scale(1 - 0.22 * wetness);
    });

    return {
      colliders,
      slopes,
      meshes,
      spawn: SPAWN,
      ground: "sand",
      wind,
      wet,
      water: { update: water.update, y: WATER_Y },
      bounds: { size: 80 },
      spawns: {
        0: [[-5, 0, 30], [5, 0, 30]],
        1: [[-8, 0, -3.6], [0, 0, -3.6], [8, 0, -3.6]],
      },
      stairs: { rise: RISE, tread: TREAD },
      destruction,
      props: registered.length,
    };
  }

  window.Island = { build };
})();
