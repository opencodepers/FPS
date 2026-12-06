// Weapon identity: what a gun feels like, as data. Every weapon has its own
// cadence, recoil pattern, reload style, aim and sprint-to-fire time, firing
// mode and sound profile, so choosing one changes how you play rather than only
// what number appears on a damage card.
//
// Pure logic, no Babylon and no DOM: js/weapon.js reads it, the armoury reads it
// for its stat sheets, and tools/test-systems.cjs runs the same numbers.
(() => {
  "use strict";

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // pattern: [pitch, yaw] multipliers per shot, in order, then it wraps. The
  // first shots are the most predictable, which is what makes a spray a skill.
  const WEAPONS = {
    ar: {
      id: "ar", name: "AR-9", slot: "rifle", fireMode: "auto",
      rpm: 522, mag: 30, damage: 26, range: 120,
      reload: { empty: 1.5, tactical: 1.04, chamber: 0.26 },
      recoil: { pitch: 0.013, yaw: 0.005, pattern: [[1, 0], [1, -0.5], [1.05, 0.7], [1.1, 1], [1.1, -0.9], [1.15, 1.2], [1.2, -1.1], [1.2, 0.6]], reset: 0.34 },
      ads: 0.18, sprintToFire: 0.14, swap: 0.4, inspect: 1.6,
      spread: { hip: 1, ads: 0.3 }, bloom: 5.5, move: 1,
      velocity: 90, dropoff: 0.55, pellets: 1, sound: "rifle", shell: "5.56",
      handling: "Balanced. The pattern climbs left, then right: hold the burst.",
      challenges: ["150 RIFLE ELIMINATIONS", "40 HEADSHOTS", "600 HITS"],
    },
    smg: {
      id: "smg", name: "VX-4", slot: "rifle", fireMode: "auto",
      rpm: 800, mag: 36, damage: 17, range: 80,
      reload: { empty: 1.3, tactical: 0.9, chamber: 0.22 },
      recoil: { pitch: 0.009, yaw: 0.008, pattern: [[1, 0], [0.9, 0.8], [0.95, -0.9], [1, 1.2], [1, -1.3], [1.05, 1.4], [1.1, -1.5], [1.1, 1.6]], reset: 0.22 },
      ads: 0.16, sprintToFire: 0.1, swap: 0.32, inspect: 1.4,
      spread: { hip: 1.45, ads: 0.42 }, bloom: 4.2, move: 1.06,
      velocity: 70, dropoff: 0.7, pellets: 1, sound: "smg", shell: "9mm",
      handling: "Fast and loose. Holds a corridor, loses the long lane.",
      challenges: ["120 SMG ELIMINATIONS", "30 HEADSHOTS", "800 HITS"],
    },
    shotgun: {
      id: "shotgun", name: "M12", slot: "rifle", fireMode: "pump",
      rpm: 97, mag: 8, damage: 64, range: 34,
      reload: { empty: 1.9, tactical: 1.5, chamber: 0.18 },
      recoil: { pitch: 0.032, yaw: 0.012, pattern: [[1, 0], [1.15, -1], [1.2, 1.1], [1.25, -1.2]], reset: 0.5 },
      ads: 0.24, sprintToFire: 0.2, swap: 0.46, inspect: 1.8,
      spread: { hip: 2.4, ads: 1.5 }, bloom: 12, move: 0.94,
      velocity: 55, dropoff: 0.9, pellets: 7, sound: "shotgun", shell: "12ga",
      handling: "Seven pellets, one room. Missing is a whole second of your life.",
      challenges: ["80 SHOTGUN ELIMINATIONS", "25 ONE-SHOT ELIMINATIONS", "300 HITS"],
    },
    sniper: {
      id: "sniper", name: "LR-7", slot: "rifle", fireMode: "bolt",
      rpm: 77, mag: 6, damage: 82, range: 160,
      reload: { empty: 2.1, tactical: 1.55, chamber: 0.42 },
      recoil: { pitch: 0.03, yaw: 0.004, pattern: [[1, 0], [1.1, 0.4], [1.2, -0.4]], reset: 0.72 },
      ads: 0.33, sprintToFire: 0.32, swap: 0.52, inspect: 2,
      spread: { hip: 2.1, ads: 0.04 }, bloom: 14, move: 0.84,
      velocity: 140, dropoff: 0.2, pellets: 1, sound: "sniper", shell: "7.62",
      handling: "One clean shot. Cycling the bolt is the whole price.",
      challenges: ["60 DMR ELIMINATIONS", "20 LONG-RANGE ELIMINATIONS", "150 HITS"],
    },
    carbine: {
      id: "carbine", name: "K-7 CARBINE", slot: "rifle", fireMode: "auto",
      rpm: 640, mag: 24, damage: 19, range: 95,
      reload: { empty: 1.35, tactical: 0.95, chamber: 0.24 },
      recoil: { pitch: 0.01, yaw: 0.006, pattern: [[1, 0], [0.95, 0.5], [1, -0.6], [1.05, 0.8], [1.05, -0.8], [1.1, 0.9]], reset: 0.26 },
      ads: 0.15, sprintToFire: 0.1, swap: 0.34, inspect: 1.4,
      spread: { hip: 1.1, ads: 0.34 }, bloom: 4.6, move: 1.02,
      velocity: 85, dropoff: 0.6, pellets: 1, sound: "smg", shell: "5.56",
      handling: "Lighter than the AR: faster hands, smaller magazine.",
      challenges: ["120 CARBINE ELIMINATIONS", "35 HEADSHOTS", "500 HITS"],
    },
    marksman: {
      id: "marksman", name: "MK-2 MARKSMAN", slot: "rifle", fireMode: "semi",
      rpm: 220, mag: 10, damage: 48, range: 150,
      reload: { empty: 1.8, tactical: 1.25, chamber: 0.35 },
      recoil: { pitch: 0.024, yaw: 0.005, pattern: [[1, 0], [1.1, 0.3], [1.15, -0.3]], reset: 0.55 },
      ads: 0.26, sprintToFire: 0.22, swap: 0.44, inspect: 1.7,
      spread: { hip: 1.8, ads: 0.12 }, bloom: 9, move: 0.9,
      velocity: 120, dropoff: 0.3, pellets: 1, sound: "sniper", shell: "7.62",
      handling: "Two shots to break a shield, one to end the argument.",
      challenges: ["70 MARKSMAN ELIMINATIONS", "25 HEADSHOTS", "250 HITS"],
    },
    revolver: {
      id: "revolver", name: "R-6", slot: "pistol", fireMode: "semi",
      rpm: 150, mag: 6, damage: 40, range: 55,
      reload: { empty: 1.9, tactical: 1.5, chamber: 0.3 },
      recoil: { pitch: 0.022, yaw: 0.008, pattern: [[1, 0], [1.2, 0.5], [1.25, -0.5]], reset: 0.45 },
      ads: 0.16, sprintToFire: 0.14, swap: 0.3, inspect: 1.3,
      spread: { hip: 1.3, ads: 0.22 }, bloom: 7, move: 1.06,
      velocity: 70, dropoff: 0.6, pellets: 1, sound: "pistol", shell: ".357",
      handling: "Six loud answers. The reload is the cost of the third one.",
      challenges: ["90 REVOLVER ELIMINATIONS", "25 HEADSHOTS", "300 HITS"],
    },
    pistol: {
      id: "pistol", name: "SIDEARM", slot: "pistol", fireMode: "semi",
      rpm: 250, mag: 12, damage: 20, range: 60,
      reload: { empty: 1.05, tactical: 0.78, chamber: 0.2 },
      recoil: { pitch: 0.012, yaw: 0.006, pattern: [[1, 0], [1.1, 0.6], [1.15, -0.7], [1.2, 0.8]], reset: 0.28 },
      ads: 0.14, sprintToFire: 0.12, swap: 0.26, inspect: 1.2,
      spread: { hip: 1.2, ads: 0.35 }, bloom: 4.5, move: 1.1,
      velocity: 60, dropoff: 0.5, pellets: 1, sound: "pistol", shell: "9mm",
      handling: "Always there, never the plan. Fast swap, honest recoil.",
      challenges: ["100 PISTOL ELIMINATIONS", "30 HEADSHOTS", "500 HITS"],
    },
    knife: {
      id: "knife", name: "SHARD BLADE", slot: "knife", fireMode: "melee",
      rpm: 130, mag: 0, damage: 44, range: 2.4,
      reload: { empty: 0, tactical: 0, chamber: 0 },
      recoil: { pitch: 0, yaw: 0, pattern: [[1, 0]], reset: 0 },
      ads: 0, sprintToFire: 0.05, swap: 0.2, inspect: 1,
      spread: { hip: 0, ads: 0 }, bloom: 4, move: 1.12,
      velocity: 0, dropoff: 0, pellets: 1, sound: "knife", shell: null,
      handling: "The only weapon that never runs dry.",
      challenges: ["50 KNIFE ELIMINATIONS", "10 BACK ELIMINATIONS", "150 HITS"],
    },
    grenade: {
      id: "grenade", name: "FRAG", slot: "grenade", fireMode: "throw",
      rpm: 67, mag: 2, damage: 0, range: 18,
      reload: { empty: 0, tactical: 0, chamber: 0 },
      recoil: { pitch: 0, yaw: 0, pattern: [[1, 0]], reset: 0 },
      ads: 0, sprintToFire: 0.15, swap: 0.3, inspect: 1,
      spread: { hip: 0, ads: 0 }, bloom: 5, move: 1,
      velocity: 11, dropoff: 0, pellets: 1, sound: "throw", shell: null,
      handling: "Splash and space, not a duel.",
      challenges: ["30 GRENADE ELIMINATIONS", "10 DOUBLE ELIMINATIONS", "80 HITS"],
    },
  };

  const IDS = ["ar", "carbine", "smg", "shotgun", "sniper", "marksman", "pistol", "revolver", "knife", "grenade"];

  function base(id) {
    return WEAPONS[id] || WEAPONS.ar;
  }

  // Seconds between rounds. The fire loop uses this rather than a constant, so a
  // variant's cadence comes from its identity and not from a hard-coded number.
  function interval(id, shotInBurst) {
    const w = base(id);
    const rpm = Math.max(30, w.rpm);
    // A burst's follow-up rounds are tighter than the next trigger pull.
    const gap = 60 / rpm;
    return shotInBurst > 0 ? gap * 0.82 : gap;
  }

  // Which reload the magazine state allows, and how long it takes.
  function reloadFor(id, ammoInMag, opts) {
    const w = base(id);
    const o = opts || {};
    const empty = o.forceEmpty || ammoInMag <= 0 || w.mag <= 0;
    const seconds = empty ? w.reload.empty : w.reload.tactical;
    return {
      kind: empty ? "empty" : "tactical",
      seconds,
      // A tactical reload keeps the chambered round: the magazine comes back
      // one fuller than its size, which is the reward for reloading early.
      to: empty ? w.mag : w.mag + 1,
      sound: empty ? "reload_empty" : "reload_tactical",
    };
  }

  // Deterministic kick for one shot of a spray. The pattern wraps, and the yaw
  // alternates sides, so a long spray traces the same shape every time.
  function recoilAt(id, shotIndex, rng) {
    const w = base(id);
    const p = w.recoil.pattern;
    const i = Math.max(0, Math.round(shotIndex || 0)) % p.length;
    const [pitchMul, yawMul] = p[i];
    const jitter = typeof rng === "function" ? (rng() - 0.5) * 0.25 : 0;
    return {
      pitch: w.recoil.pitch * pitchMul * (1 + jitter * 0.15),
      yaw: w.recoil.yaw * yawMul + jitter * w.recoil.yaw * 0.4,
    };
  }

  // How long after a sprint the trigger works. Firing earlier is refused and the
  // state reports why, so the player learns the weapon's weight.
  function canFire(id, state) {
    const w = base(id);
    const s = state || {};
    if (s.reloading) return { ok: false, reason: "reloading" };
    if (s.raised === false) return { ok: false, reason: "lowered" };
    if (s.sprintFor != null && s.sprintFor < w.sprintToFire) return { ok: false, reason: "sprinting", wait: w.sprintToFire - s.sprintFor };
    if (s.cooldown > 0) return { ok: false, reason: "cooldown", wait: s.cooldown };
    return { ok: true, reason: null };
  }

  // The stat block the armoury prints. Attachments are folded in by
  // js/attachments.js, which calls back into this base table.
  function sheet(id) {
    const w = base(id);
    return {
      id: w.id,
      name: w.name,
      slot: w.slot,
      fireMode: w.fireMode,
      rpm: w.rpm,
      mag: w.mag,
      damage: w.damage,
      range: w.range,
      reload: w.reload.empty,
      tactical: w.reload.tactical,
      recoil: {
        pitch: w.recoil.pitch,
        yaw: w.recoil.yaw,
        pattern: w.recoil.pattern.map((p) => p.slice()),
        reset: w.recoil.reset,
      },
      bloom: w.bloom,
      ads: w.ads,
      sprintToFire: w.sprintToFire,
      swap: w.swap,
      inspect: w.inspect,
      spread: w.spread,
      move: w.move,
      velocity: w.velocity,
      dropoff: w.dropoff,
      pellets: w.pellets,
      sound: w.sound,
      shell: w.shell,
      handling: w.handling,
      challenges: w.challenges.slice(),
    };
  }

  function all() {
    return IDS.map((id) => base(id));
  }

  // Resolve a slot name from the weapon module to an identity id. Slot 0 is the
  // equipped primary variant, which may be any of the rifle-class variants.
  function forSlot(slotKey, primaryId) {
    // A Shard shot leaves the equipped primary, so it inherits its identity.
    if (slotKey === "rifle" || slotKey === "shard") return base(primaryId || "ar").id;
    return WEAPONS[slotKey] ? slotKey : "ar";
  }

  window.SP_HANDLING = WEAPONS;
  window.spHandling = {
    base, interval, reloadFor, recoilAt, canFire, sheet, all, forSlot,
    ids: IDS.slice(),
    clamp,
  };
})();
