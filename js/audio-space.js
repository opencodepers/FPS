// Acoustic space: which surface a sound comes off, whether the listener is in a
// room or outdoors, how much a wall takes out of a blast, and whether a round
// passed close enough to whiz. Pure maths so it can be tested, with js/audio.js
// doing the actual WebAudio routing.
(() => {
  "use strict";

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Longest first: "sandbag" is sand, "chair_metal" is metal.
  const MATERIAL_RULES = [
    [/glass|window|pane/i, "glass"],
    [/sandbag|sand|beach|dune|terrain|ground|floor|^path$|grass|dirt/i, "sand"],
    [/grass|bush|leaf|foliage|hedge|palm/i, "grass"],
    [/water|sea|shallows|surf|puddle/i, "water"],
    [/crate|wood|plank|pallet|board|dummy|desk|chair|table|door|timber|fence/i, "wood"],
    [/metal|steel|pipe|rail|beam|vent|hatch|bin|sign|lamp|car/i, "metal"],
    [/stone|concrete|rock|boulder|cliff|wall|marble|tile/i, "concrete"],
  ];

  function materialOf(name) {
    const n = String(name || "");
    for (const [re, kind] of MATERIAL_RULES) if (re.test(n)) return kind;
    return "concrete";
  }

  // Footsteps answer the surface under the foot first, the map second.
  function stepMaterial(mapName, meshName) {
    const m = materialOf(meshName);
    if (m === "concrete" && mapName === "island") return "sand";
    return m;
  }

  // Rooms are the office and the arena's covered sections; the island is open.
  // The result drives the reverb send: a room is short and tight, outdoors is a
  // long quiet tail with nothing to bounce off.
  function zoneFor(mapName, pos) {
    const p = pos || { x: 0, y: 0, z: 0 };
    if (mapName === "island") return { kind: "outdoor", wet: 0.12, decay: 1.1, lowpass: 9000, gain: 0.7 };
    if (mapName === "office") return { kind: "room", wet: 0.3, decay: 0.42, lowpass: 6500, gain: 1 };
    const indoors = Math.abs(p.x) < 20 && Math.abs(p.z) < 20 && p.y < 4.5;
    return indoors
      ? { kind: "room", wet: 0.26, decay: 0.46, lowpass: 6800, gain: 0.95 }
      : { kind: "outdoor", wet: 0.14, decay: 0.9, lowpass: 8200, gain: 0.8 };
  }

  // Segment against an axis-aligned box: the standard slab test. Any collider
  // the line from the source to the listener crosses muffles the sound.
  function segmentHitsBox(a, b, box) {
    if (!a || !b || !box || !box.min || !box.max) return false;
    let t0 = 0;
    let t1 = 1;
    const axes = ["x", "y", "z"];
    for (const ax of axes) {
      const d = b[ax] - a[ax];
      const lo = box.min[ax];
      const hi = box.max[ax];
      if (Math.abs(d) < 1e-9) {
        if (a[ax] < lo || a[ax] > hi) return false;
      } else {
        let n = (lo - a[ax]) / d;
        let f = (hi - a[ax]) / d;
        if (n > f) { const tmp = n; n = f; f = tmp; }
        t0 = Math.max(t0, n);
        t1 = Math.min(t1, f);
        if (t0 > t1) return false;
      }
    }
    return true;
  }

  // Occlusion: each blocking surface takes a fixed slice out of the sound and
  // rolls the top end off, which is what makes a blast behind a wall read as a
  // thud instead of a bang.
  function occlusion(from, to, colliders, opts) {
    const o = opts || {};
    const per = o.per == null ? 0.55 : o.per;
    let hits = 0;
    for (const box of Array.isArray(colliders) ? colliders : []) {
      if (!box || box.noOcclude) continue;
      if (segmentHitsBox(from, to, box)) hits += 1;
      if (hits >= 3) break;
    }
    return {
      hits,
      gain: clamp(Math.pow(per, hits), 0.06, 1),
      lowpass: clamp(9000 / Math.pow(1.9, hits), 500, 9000),
      muffled: hits > 0,
    };
  }

  // A near miss: the distance from the listener to the bullet's path, and which
  // side it passed on. The weapon calls this once per shot for the whiz cue.
  function whizz(origin, dir, listener, opts) {
    const o = opts || {};
    const reach = o.reach == null ? 60 : o.reach;
    if (!origin || !dir || !listener) return { active: false, gain: 0, pan: 0, distance: Infinity };
    const dx = dir.x, dy = dir.y, dz = dir.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-9) return { active: false, gain: 0, pan: 0, distance: Infinity };
    const lx = listener.x - origin.x;
    const ly = listener.y - origin.y;
    const lz = listener.z - origin.z;
    const t = (lx * dx + ly * dy + lz * dz) / len2;
    // Only the length of the shot counts: behind the muzzle is not a whiz.
    if (t < 0 || t > reach) return { active: false, gain: 0, pan: 0, distance: Infinity };
    const cx = lx - dx * t;
    const cy = ly - dy * t;
    const cz = lz - dz * t;
    const dist = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const near = o.near == null ? 1.6 : o.near;
    const gain = clamp(1 - dist / near, 0, 1);
    // Pan by the side of the path the listener stands on, using the flat
    // cross product of the shot direction and the line to the listener.
    const cross = dx * lz - dz * lx;
    const flat = Math.hypot(dx, dz) || 1;
    return {
      active: gain > 0,
      gain: +(gain * 0.9).toFixed(3),
      pan: +clamp(cross / (flat * Math.max(0.5, Math.hypot(lx, lz))) * 0.8, -0.8, 0.8).toFixed(2),
      distance: +dist.toFixed(2),
      at: { x: origin.x + dx * t, y: origin.y + dy * t, z: origin.z + dz * t },
    };
  }

  // How far a reload sound travels: suppressed weapons are much quieter at
  // range, which is the whole point of the attachment.
  function loudness(weapon, attachments) {
    const h = window.spHandling && window.spHandling.base ? window.spHandling.base(weapon) : null;
    let out = 1;
    if (Array.isArray(attachments)) {
      for (const id of attachments) {
        if (/suppressor/i.test(id)) out *= 0.55;
        if (/compensator/i.test(id)) out *= 0.92;
      }
    }
    return { weapon: weapon || (h && h.id) || "ar", scale: +out.toFixed(2) };
  }

  window.spAudioSpace = {
    materialOf, stepMaterial, zoneFor, occlusion, whizz, loudness,
    segmentHitsBox,
    MATERIALS: ["concrete", "wood", "metal", "glass", "sand", "grass", "water"],
  };
})();
