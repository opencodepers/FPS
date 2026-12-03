// Terrain reactions: boot prints in sand (depth follows the gait), craters,
// surface-specific chips and splinters, directional dirt spray, lingering dust
// and slide scuffs. Everything is a pooled quad with a generated alpha mask and
// a lifetime, so nothing is allocated during a fight and the evidence fades out
// through transparency instead of popping.
//
// Presentation only: no collider, no physics, nothing the sim reads.
(() => {
  "use strict";

  const S = 128;
  // Pools are sized by how often each kind spawns, not by what looks nice maxed
  // out: prints come every stride, dust only on impacts. ~170 quads worst case.
  const POOL = {
    print: 72, crater: 12, chip: 12, splinter: 8, scorch: 6,
    trail: 20, ripple: 14, spray: 24, dust: 10, foam: 18,
  };
  const BILLBOARD = { dust: true };
  const TAU = Math.PI * 2;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);

  // What the round does to the ground. A pistol hits slower and heavier than a
  // rifle, so it digs a wider divot; a blade only scratches the surface. Grenade
  // sizes live in js/weapon.js, which owns the blast.
  const WEAPON = {
    rifle: { crater: 0.27, spray: 5, reach: 0.95, dust: 0.9 },
    pistol: { crater: 0.36, spray: 4, reach: 1.05, dust: 0.85 },
    knife: { crater: 0.15, spray: 2, reach: 0.45, dust: 0.35 },
    shard: { crater: 0.22, spray: 3, reach: 0.75, dust: 0.6 },
    grenade: { crater: 0.9, spray: 9, reach: 1.8, dust: 1.6 },
  };

  // Quaternion that sends the quad's local +Z along the surface normal, with an
  // optional roll about that normal (so prints point where the foot pointed).
  function align(mesh, normal, roll) {
    const n = normal ? normal.clone().normalize() : BABYLON.Axis.Y.clone();
    const d = clamp(BABYLON.Vector3.Dot(BABYLON.Axis.Z, n), -1, 1);
    let q;
    if (d > 0.9999) q = BABYLON.Quaternion.Identity();
    else if (d < -0.9999) q = BABYLON.Quaternion.RotationAxis(BABYLON.Axis.X, Math.PI);
    else {
      const axis = BABYLON.Vector3.Cross(BABYLON.Axis.Z, n).normalize();
      q = BABYLON.Quaternion.RotationAxis(axis, Math.acos(d));
    }
    if (roll) q = q.multiply(BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Z, roll));
    mesh.rotationQuaternion = q;
  }

  // Same, but the quad's local +X is aimed along `dir` projected onto the
  // surface. Spray and splinters lie along the direction the shot travelled, so
  // debris landing two metres away still points back at the hole.
  function alignDir(mesh, normal, dir) {
    const n = normal.clone().normalize();
    align(mesh, n, 0);
    const q = mesh.rotationQuaternion;
    const t = dir.clone().subtract(n.scale(BABYLON.Vector3.Dot(dir, n)));
    if (t.lengthSquared() < 1e-6) return;
    t.normalize();
    // Where the base alignment put local +X (unit X rotated by q).
    const x = new BABYLON.Vector3(
      1 - 2 * (q.y * q.y + q.z * q.z),
      2 * (q.w * q.z + q.x * q.y),
      2 * (q.x * q.z - q.w * q.y),
    ).normalize();
    const ang = Math.atan2(BABYLON.Vector3.Dot(BABYLON.Vector3.Cross(x, t), n), BABYLON.Vector3.Dot(x, t));
    mesh.rotationQuaternion = q.multiply(BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Z, ang));
  }

  function create(scene) {
    // ---- textures ---------------------------------------------------------
    // Alpha comes from the canvas alpha channel, so each drawing is a white
    // shape on transparent and the tint lives in the material.
    function mask(name, draw) {
      const tex = new BABYLON.DynamicTexture(name, { width: S, height: S }, scene, false);
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, S, S);
      draw(ctx, S);
      tex.update(false);
      tex.hasAlpha = true;
      tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
      return tex;
    }

    // Two soles: the left and right boot are never quite the same print, and
    // the tread wears differently, so alternating them breaks the repeat.
    const soleA = mask("trSoleA", (ctx) => {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(S * 0.5, S * 0.28, S * 0.155, 0, TAU);
      ctx.fill();
      ctx.fillRect(S * 0.345, S * 0.3, S * 0.31, S * 0.3);
      ctx.beginPath();
      ctx.arc(S * 0.5, S * 0.68, S * 0.13, 0, TAU);
      ctx.fill();
      for (let i = 0; i < 4; i++) ctx.clearRect(S * 0.34, S * 0.22 + i * S * 0.115, S * 0.32, S * 0.026);
      ctx.clearRect(S * 0.34, S * 0.62, S * 0.32, S * 0.026);
    });

    const soleB = mask("trSoleB", (ctx) => {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(S * 0.5, S * 0.27, S * 0.148, 0, TAU);
      ctx.fill();
      ctx.fillRect(S * 0.36, S * 0.29, S * 0.28, S * 0.13);      // ball, narrower
      ctx.fillRect(S * 0.405, S * 0.41, S * 0.19, S * 0.19);     // arch, pinched
      ctx.beginPath();
      ctx.arc(S * 0.505, S * 0.665, S * 0.122, 0, TAU);
      ctx.fill();
      for (let i = 0; i < 5; i++) ctx.clearRect(S * 0.35, S * 0.305 + i * S * 0.072, S * 0.30, S * 0.021);
      ctx.clearRect(S * 0.4, S * 0.63, S * 0.2, S * 0.022);
    });

    const craterSand = mask("trCraterSand", (ctx) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      g.addColorStop(0, "rgba(255,255,255,0.16)");
      g.addColorStop(0.3, "rgba(255,255,255,0.95)");
      g.addColorStop(0.56, "rgba(255,255,255,0.8)");
      g.addColorStop(0.8, "rgba(255,255,255,0.32)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S / 2, 0, TAU);
      ctx.fill();
      // Grains thrown to the rim, so the edge is soft, not a vector circle.
      for (let i = 0; i < 110; i++) {
        const a = Math.random() * TAU;
        const r = S * (0.36 + Math.random() * 0.16);
        ctx.globalAlpha = 0.12 + Math.random() * 0.3;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 0.7 + Math.random() * 1.5, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });

    const craterDirt = mask("trCraterDirt", (ctx) => {
      // Clods, not a smooth bowl: overlapping lobes with a raised rim.
      const blobs = [[0.5, 0.52, 0.34], [0.37, 0.43, 0.22], [0.63, 0.45, 0.24], [0.45, 0.65, 0.21], [0.6, 0.63, 0.17]];
      for (const [bx, by, br] of blobs) {
        const g = ctx.createRadialGradient(S * bx, S * by, 0, S * bx, S * by, S * br);
        g.addColorStop(0, "rgba(255,255,255,0.9)");
        g.addColorStop(0.55, "rgba(255,255,255,0.8)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(S * bx, S * by, S * br, 0, TAU);
        ctx.fill();
      }
      for (let i = 0; i < 60; i++) {
        const a = Math.random() * TAU;
        const r = S * (0.34 + Math.random() * 0.2);
        ctx.globalAlpha = 0.25 + Math.random() * 0.45;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 0.8 + Math.random() * 2.2, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });

    // Hard cover: a pale scar with cracks running out of it.
    const chip = mask("trChip", (ctx) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.36);
      g.addColorStop(0, "rgba(255,255,255,0.85)");
      g.addColorStop(0.45, "rgba(255,255,255,0.5)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S * 0.36, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      for (let i = 0; i < 7; i++) {
        ctx.save();
        ctx.translate(S / 2, S / 2);
        ctx.rotate(i * 0.9 + 0.3);
        ctx.fillRect(S * 0.07, -0.9, S * (0.14 + (i % 3) * 0.06), 1.8);
        ctx.restore();
      }
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.beginPath();
      ctx.arc(S * 0.45, S * 0.45, S * 0.15, 0, TAU);
      ctx.fill();
    });

    // Wood: splintered fibres along the round's path.
    const splinter = mask("trSplinter", (ctx) => {
      const g = ctx.createLinearGradient(0, 0, S, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.12, "rgba(255,255,255,0.9)");
      g.addColorStop(0.6, "rgba(255,255,255,0.6)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(S * 0.02, S * 0.5);
      ctx.lineTo(S * 0.24, S * 0.3);
      ctx.lineTo(S, S * 0.4);
      ctx.lineTo(S, S * 0.6);
      ctx.lineTo(S * 0.24, S * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.7;
      for (const [y, h] of [[0.34, 0.03], [0.44, 0.02], [0.56, 0.03], [0.64, 0.02]]) {
        ctx.fillRect(S * 0.2, S * y, S * 0.68, S * h);
      }
      ctx.globalAlpha = 1;
    });

    // A tapered streak of thrown dirt: pile at the hole, thinning as it flies.
    const spray = mask("trSpray", (ctx) => {
      const g = ctx.createLinearGradient(0, 0, S, 0);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.35, "rgba(255,255,255,0.7)");
      g.addColorStop(0.8, "rgba(255,255,255,0.22)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, S * 0.5);
      ctx.lineTo(S * 0.26, S * 0.33);
      ctx.lineTo(S, S * 0.45);
      ctx.lineTo(S, S * 0.55);
      ctx.lineTo(S * 0.26, S * 0.67);
      ctx.closePath();
      ctx.fill();
    });

    const scorchTex = mask("trScorch", (ctx) => {
      const blobs = [[0.5, 0.5, 0.42], [0.34, 0.42, 0.24], [0.66, 0.44, 0.26], [0.46, 0.66, 0.22], [0.6, 0.62, 0.18]];
      for (const [bx, by, br] of blobs) {
        const g = ctx.createRadialGradient(S * bx, S * by, 0, S * bx, S * by, S * br);
        g.addColorStop(0, "rgba(255,255,255,0.95)");
        g.addColorStop(0.55, "rgba(255,255,255,0.6)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(S * bx, S * by, S * br, 0, TAU);
        ctx.fill();
      }
    });

    // Loose white water: the flecks a boot or a round throws up on the surface.
    const foamTex = mask("trFoam", (ctx) => {
      const lobes = [[0.5, 0.52, 0.34, 0.8], [0.38, 0.42, 0.2, 0.6], [0.62, 0.6, 0.19, 0.55]];
      for (const [bx, by, br, a] of lobes) {
        const g = ctx.createRadialGradient(S * bx, S * by, 0, S * bx, S * by, S * br);
        g.addColorStop(0, "rgba(255,255,255," + a + ")");
        g.addColorStop(0.6, "rgba(255,255,255," + a * 0.5 + ")");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(S * bx, S * by, S * br, 0, TAU);
        ctx.fill();
      }
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * TAU;
        const r = S * (0.3 + Math.random() * 0.22);
        ctx.globalAlpha = 0.4 + Math.random() * 0.5;
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 1 + Math.random() * 3, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });

    const trailTex = mask("trTrail", (ctx) => {
      const g = ctx.createLinearGradient(0, 0, S, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.18, "rgba(255,255,255,0.7)");
      g.addColorStop(0.5, "rgba(255,255,255,1)");
      g.addColorStop(0.82, "rgba(255,255,255,0.7)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(S * 0.04, S * 0.22, S * 0.92, S * 0.56);
      // two grooves, so a slide leaves a pair of scuffs rather than one smear
      ctx.clearRect(S * 0.1, S * 0.44, S * 0.8, S * 0.05);
      ctx.clearRect(S * 0.1, S * 0.56, S * 0.8, S * 0.04);
    });

    const rippleTex = mask("trRipple", (ctx) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S * 0.5);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.55, "rgba(255,255,255,0)");
      g.addColorStop(0.72, "rgba(255,255,255,0.9)");
      g.addColorStop(0.9, "rgba(255,255,255,0.35)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S / 2, 0, TAU);
      ctx.fill();
    });

    // Lingering dust: a soft, lobed puff, not a hard disc.
    const dustTex = mask("trDust", (ctx) => {
      const lobes = [[0.5, 0.5, 0.5, 0.5], [0.38, 0.44, 0.3, 0.26], [0.64, 0.56, 0.28, 0.22]];
      for (const [bx, by, br, a] of lobes) {
        const g = ctx.createRadialGradient(S * bx, S * by, 0, S * bx, S * by, S * br);
        g.addColorStop(0, "rgba(255,255,255," + a + ")");
        g.addColorStop(0.5, "rgba(255,255,255," + a * 0.55 + ")");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(S * bx, S * by, S * br, 0, TAU);
        ctx.fill();
      }
    });

    function material(name, tex, hex) {
      const m = new BABYLON.StandardMaterial(name, scene);
      // The mask is the opacity texture: the decal's alpha always comes from
      // it, whichever way this build would treat a diffuse map.
      m.opacityTexture = tex;
      m.opacityTexture.getAlphaFromRGB = false;
      m.emissiveColor = BABYLON.Color3.FromHexString(hex);
      m.diffuseColor = BABYLON.Color3.Black();
      m.specularColor = BABYLON.Color3.Black();
      m.disableLighting = true;
      m.backFaceCulling = false;
      m.zOffset = -2;
      m.freeze();
      return m;
    }

    const MATS = {
      printA: material("trPrintAMat", soleA, "#4b3f2e"),
      printB: material("trPrintBMat", soleB, "#4a3d2c"),
      craterSand: material("trCraterSandMat", craterSand, "#54452f"),
      craterDirt: material("trCraterDirtMat", craterDirt, "#463726"),
      chipStone: material("trChipStoneMat", chip, "#4a4843"),
      chipMetal: material("trChipMetalMat", chip, "#5b636b"),
      splinter: material("trSplinterMat", splinter, "#3a2a1a"),
      scorch: material("trScorchMat", scorchTex, "#14110f"),
      trail: material("trTrailMat", trailTex, "#4a3c2b"),
      ripple: material("trRippleMat", rippleTex, "#dff2f2"),
      foam: material("trFoamMat", foamTex, "#f2fffc"),
      spraySand: material("trSpraySandMat", spray, "#5c4a33"),
      sprayDirt: material("trSprayDirtMat", spray, "#4c3d2b"),
      sprayWood: material("trSprayWoodMat", spray, "#3d2c1a"),
      dustTan: material("trDustTanMat", dustTex, "#cbb895"),
      dustGrey: material("trDustGreyMat", dustTex, "#b4b6b2"),
    };

    // ---- pool -------------------------------------------------------------
    const DEFAULT_MAT = {
      print: "printA", crater: "craterSand", chip: "chipStone", splinter: "splinter",
      scorch: "scorch", trail: "trail", ripple: "ripple", spray: "spraySand", dust: "dustTan",
      foam: "foam",
    };

    const items = [];
    for (const group of Object.keys(POOL)) {
      for (let i = 0; i < POOL[group]; i++) {
        const mesh = BABYLON.MeshBuilder.CreatePlane("tr_" + group + i, { size: 1, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, scene);
        mesh.material = MATS[DEFAULT_MAT[group]];
        mesh.isPickable = false;
        mesh.receiveShadows = false;
        mesh.rotationQuaternion = BABYLON.Quaternion.Identity();
        mesh.setEnabled(false);
        items.push({ group, mesh, live: false, life: 0, max: 1, peak: 1, rise: 0, grow: 0, bloom: false });
      }
    }

    function take(group) {
      let free = null;
      let oldest = null;
      for (const it of items) {
        if (it.group !== group) continue;
        if (!it.live) { free = it; break; }
        if (!oldest || it.life < oldest.life) oldest = it;
      }
      return free || oldest;
    }

    function kill(it) {
      it.live = false;
      it.mesh.setEnabled(false);
    }

    // `w`/`h` in metres; options: life (s), alpha (peak opacity), roll about the
    // normal, or `dir` to lay the quad along a surface direction; `rise`/`grow`
    // animate a puff. Older marks are recycled, never leaked.
    function place(group, point, normal, w, h, options) {
      if (!point) return null;
      const it = take(group);
      if (!it) return null;
      const o = options || {};
      const n = normal ? normal.clone().normalize() : BABYLON.Axis.Y.clone();
      it.live = true;
      it.max = o.life || 8;
      it.life = it.max;
      it.peak = o.alpha == null ? 1 : o.alpha;
      it.rise = o.rise || 0;
      it.grow = o.grow || 0;
      it.bloom = !!o.bloom;
      it.mesh.material = MATS[o.mat || DEFAULT_MAT[group]];
      it.mesh.setEnabled(true);
      it.mesh.visibility = it.bloom ? 0 : it.peak;
      const off = o.offset == null ? 0.012 : o.offset;
      it.mesh.position.copyFrom(point).addInPlace(n.scale(off));
      it.mesh.scaling.set(w, h, 1);
      if (BILLBOARD[group]) it.mesh.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
      else if (o.dir) alignDir(it.mesh, n, o.dir);
      else align(it.mesh, n, o.roll || 0);
      return it;
    }

    // ---- callers ----------------------------------------------------------
    /**
     * A boot print. `gait` is 0 for a walk and 1 for a sprint: a sprinting foot
     * presses deeper, so it is larger, darker and stays longer. `side` is +1 for
     * the right foot and -1 for the left, which puts each foot on its own track
     * instead of leaving one line down the middle of the body.
     */
    function print(point, yaw, options) {
      if (!point) return null;
      const o = typeof options === "number" ? { scale: options } : (options || {});
      const gait = clamp(o.gait == null ? 0.3 : o.gait, 0, 1);
      const side = o.side ? (o.side > 0 ? 1 : -1) : 0;
      const s = (o.scale || 1) * rand(0.93, 1.07);
      const off = 0.12 * side;
      // Aim, splay and placement all drift a hair: no two prints are identical.
      const p = new BABYLON.Vector3(
        point.x + Math.cos(yaw) * off + rand(-0.03, 0.03),
        point.y,
        point.z - Math.sin(yaw) * off + rand(-0.035, 0.035),
      );
      const w = (0.175 + 0.055 * gait) * s;
      const h = (0.325 + 0.095 * gait) * s;
      return place("print", p, BABYLON.Axis.Y, w, h, {
        mat: Math.random() < 0.5 ? "printA" : "printB",
        life: rand(8.5, 10) + 6 * gait,
        alpha: 0.38 + 0.46 * gait,
        roll: yaw + Math.PI / 2 + side * 0.055 + rand(-0.1, 0.1),
      });
    }

    /** A slide scuff, dropped every few centimetres under the body. */
    function trail(point, yaw) {
      return place("trail", point, BABYLON.Axis.Y, rand(0.42, 0.52), rand(0.72, 0.9), {
        life: 5.5,
        alpha: 0.85,
        roll: yaw + rand(-0.05, 0.05),
      });
    }

    /** Bullet divot in sand or dirt. */
    function crater(point, normal, radius) {
      return place("crater", point, normal, radius || 0.34, radius || 0.34, {
        life: 11,
        alpha: 0.95,
        roll: Math.random() * Math.PI,
      });
    }

    /** Blast scorch on a wall or floor. */
    function scorch(point, normal, radius) {
      return place("scorch", point, normal || BABYLON.Axis.Y, radius || 1.6, radius || 1.6, {
        life: 16,
        alpha: 1,
        roll: Math.random() * Math.PI,
        offset: 0.018,
      });
    }

    /** Expanding ring where something hits water. */
    function ripple(point) {
      return place("ripple", point, BABYLON.Axis.Y, 0.7, 0.7, {
        life: 1.1,
        alpha: 0.9,
        roll: Math.random() * Math.PI,
        offset: 0.03,
      });
    }

    /**
     * Water splash on the surface: two rings running outward plus loose flecks
     * of white water. `power` is the size of the thing that went in (a footstep
     * is about 0.7, a landing 1.5); `level` is the water surface height.
     */
    function splash(point, power, level) {
      if (!point) return null;
      const p = clamp(power == null ? 1 : power, 0.3, 2.4);
      const y = level == null ? point.y : level;
      const at = new BABYLON.Vector3(point.x, y + 0.022, point.z);
      place("ripple", at, BABYLON.Axis.Y, 0.5 * p, 0.5 * p, {
        life: 0.7 + 0.2 * p, alpha: 0.95, offset: 0.02, roll: Math.random() * Math.PI,
      });
      // A slower second ring reads as the wave running on after the first.
      place("ripple", at, BABYLON.Axis.Y, 0.3 * p, 0.3 * p, {
        life: 1.05, alpha: 0.55, offset: 0.021, roll: Math.random() * Math.PI,
      });
      const flecks = Math.round(2 + 2 * p);
      for (let i = 0; i < flecks; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = (0.18 + Math.random() * 0.5) * p;
        const q = new BABYLON.Vector3(at.x + Math.cos(a) * d, y + 0.023, at.z + Math.sin(a) * d);
        const s = (0.09 + Math.random() * 0.15) * p;
        place("foam", q, BABYLON.Axis.Y, s, s, {
          life: rand(0.5, 0.9), alpha: 0.85, offset: 0.02, roll: Math.random() * Math.PI,
        });
      }
    }

    // Dirt thrown away from the hole, in the direction the round was going.
    function throwSpray(point, n, dir, count, reach, width, mat, alpha) {
      const perp = BABYLON.Vector3.Cross(n, dir).normalize();
      for (let i = 0; i < count; i++) {
        const t = 0.18 + Math.random() * reach;
        const side = (Math.random() - 0.5) * (0.16 + t * 0.55);
        const p = point.add(dir.scale(t)).add(perp.scale(side));
        place("spray", p, n, width * (0.65 + t) * rand(0.75, 1.5), width * rand(0.4, 0.7), {
          mat,
          dir,
          life: rand(4.5, 7),
          alpha: alpha * rand(0.7, 1),
          offset: 0.009,
        });
      }
    }

    // A small cloud that keeps hanging in the air for a moment after the hit.
    function puff(point, n, size, mat, alpha) {
      place("dust", point, n, 0.6 * size, 0.6 * size, {
        mat,
        life: rand(1.6, 2.4),
        alpha: alpha == null ? 0.34 : alpha,
        bloom: true,
        rise: 0.2 + 0.14 * size,
        grow: 0.95,
        offset: 0.14,
      });
    }

    /**
     * A bullet or blade landing. The weapon sets the size, the surface sets the
     * mark: sand and dirt take a divot with dirt thrown along the shot, wood
     * splinters, metal chips and concrete scars. Glass and bodies are fx's job.
     */
    function impact(point, normal, kind, options) {
      if (!point) return null;
      const o = options || {};
      const w = WEAPON[o.weapon] || WEAPON.rifle;
      const n = (normal || BABYLON.Axis.Y).clone().normalize();
      const surface = kind || "stone";
      if (surface === "body" || surface === "glass" || surface === "flesh") return null;

      // Flatten the shot direction onto the surface; if it is head-on, throw the
      // debris down whichever way the surface happens to face.
      let dir = null;
      if (o.dir) {
        dir = o.dir.clone().subtract(n.scale(BABYLON.Vector3.Dot(o.dir, n)));
        if (dir.lengthSquared() > 1e-6) dir.normalize(); else dir = null;
      }
      if (!dir) {
        const up = Math.abs(n.y) > 0.9 ? BABYLON.Axis.X : BABYLON.Axis.Y;
        dir = BABYLON.Vector3.Cross(n, up).normalize();
      }

      const sandy = surface === "sand" || surface === "beach" || surface === "path";
      const earthy = surface === "dirt" || surface === "gravel" || surface === "soil";
      const woody = surface === "wood" || surface === "plank" || surface === "timber" || surface === "crate";
      const metallic = surface === "metal" || surface === "steel";

      if (sandy || earthy) {
        place("crater", point, n, w.crater, w.crater, {
          mat: earthy ? "craterDirt" : "craterSand",
          life: 12,
          alpha: 0.95,
          roll: Math.random() * Math.PI,
        });
        throwSpray(point, n, dir, w.spray, w.reach, w.crater * 0.6, earthy ? "sprayDirt" : "spraySand", 0.5);
        puff(point, n, w.dust, "dustTan", 0.3);
        return;
      }
      if (woody) {
        place("splinter", point, n, w.crater * 2.2, w.crater * 0.8, {
          dir,
          life: 10,
          alpha: 0.9,
          offset: 0.01,
        });
        throwSpray(point, n, dir, Math.max(2, w.spray - 2), w.reach * 0.5, w.crater * 0.45, "sprayWood", 0.42);
        return;
      }
      if (metallic) {
        place("chip", point, n, w.crater * 0.95, w.crater * 0.95, {
          mat: "chipMetal",
          life: 10,
          alpha: 0.8,
          roll: Math.random() * Math.PI,
        });
        puff(point, n, w.dust * 0.6, "dustGrey", 0.2);
        return;
      }
      // Concrete, stone, plaster, anything hard: a scar with cracks, not a hole.
      place("chip", point, n, w.crater * 1.1, w.crater * 1.1, {
        mat: "chipStone",
        life: 11,
        alpha: 0.7,
        roll: Math.random() * Math.PI,
      });
      puff(point, n, w.dust * 0.8, "dustGrey", 0.22);
    }

    function update(dt) {
      for (const it of items) {
        if (!it.live) continue;
        it.life -= dt;
        if (it.life <= 0) { kill(it); continue; }
        const k = it.life / it.max;            // 1 at spawn, 0 at death
        if (it.rise) it.mesh.position.y += it.rise * dt;
        if (it.grow) {
          const g = 1 + it.grow * dt;
          it.mesh.scaling.x *= g;
          it.mesh.scaling.y *= g;
        }
        if (it.bloom) {
          // Dust blooms open and then thins out: no pop at either end.
          it.mesh.visibility = Math.sin(Math.PI * (1 - k)) * it.peak;
        } else {
          // Ground marks hold for a beat while they are fresh, then fade all the
          // way out through alpha rather than vanishing at full strength.
          it.mesh.visibility = it.peak * Math.min(1, k / 0.72);
        }
      }
    }

    function clear() {
      for (const it of items) kill(it);
    }

    return {
      print, trail, crater, scorch, ripple, splash, impact, update, clear,
      state: () => ({ live: items.filter((i) => i.live).length, total: items.length }),
    };
  }

  window.createTracks = create;
})();
