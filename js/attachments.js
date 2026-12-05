// Armoury: attachments, saved loadouts and weapon comparison. Attachments only
// move handling numbers (recoil, spread, aim, reload, magazine, weight); damage
// and hit registration are untouched by anything here.
//
// Pure logic plus a storage shim, so the armoury and the tests read one table.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.loadout.v1") : "shatter.loadout.v1";
  const SLOTS = ["optic", "muzzle", "mag", "grip", "stock"];
  const SLOT_LABEL = { optic: "OPTIC", muzzle: "MUZZLE", mag: "MAGAZINE", grip: "GRIP", stock: "STOCK" };

  // mods are multipliers unless the key is listed in ADDITIVE.
  const ADDITIVE = new Set(["mag", "sprint"]);
  const ATTACHMENTS = [
    { id: "iron", slot: "optic", name: "IRON SIGHTS", weapons: ["ar", "smg", "shotgun", "sniper", "pistol"], mods: {} },
    { id: "reflex", slot: "optic", name: "REFLEX", weapons: ["ar", "smg", "shotgun"], mods: { ads: 0.92, spread: 0.94 } },
    { id: "holo", slot: "optic", name: "HOLO", weapons: ["ar", "smg", "pistol"], mods: { ads: 1.02, spread: 0.9 } },
    { id: "scope", slot: "optic", name: "4X SCOPE", weapons: ["ar", "sniper"], mods: { ads: 1.14, spread: 0.82 } },

    { id: "compensator", slot: "muzzle", name: "COMPENSATOR", weapons: ["ar", "smg", "pistol"], mods: { recoil: 0.86, muzzleFlash: 0.9 } },
    { id: "suppressor", slot: "muzzle", name: "SUPPRESSOR", weapons: ["ar", "smg", "pistol", "sniper"], mods: { recoil: 0.94, velocity: 0.9, loudness: 0.55 } },
    { id: "choke", slot: "muzzle", name: "CHOKE", weapons: ["shotgun"], mods: { spread: 0.82, recoil: 1.08 } },

    { id: "ext_mag", slot: "mag", name: "EXTENDED MAG", weapons: ["ar", "smg", "pistol"], mods: { mag: 12, reload: 1.12, move: 1.02 } },
    { id: "fast_mag", slot: "mag", name: "FAST MAG", weapons: ["ar", "smg", "shotgun", "sniper", "pistol"], mods: { reload: 0.84, mag: -2 } },
    { id: "drum", slot: "mag", name: "DRUM", weapons: ["ar", "smg"], mods: { mag: 24, reload: 1.32, move: 0.94 } },

    { id: "vertical", slot: "grip", name: "VERTICAL GRIP", weapons: ["ar", "smg", "shotgun"], mods: { recoil: 0.88, ads: 1.04 } },
    { id: "angled", slot: "grip", name: "ANGLED GRIP", weapons: ["ar", "smg", "pistol"], mods: { recoil: 0.94, ads: 0.94 } },
    { id: "laser", slot: "grip", name: "LASER", weapons: ["ar", "smg", "shotgun", "pistol"], mods: { spread: 0.8, visible: 1 } },
    { id: "kinetic", slot: "grip", name: "KINETIC GRIP", weapons: ["ar", "smg", "pistol"], mods: { recoil: 0.96 }, tk: { reach: 1.08, throw: 1.08 } },

    { id: "light_stock", slot: "stock", name: "LIGHT STOCK", weapons: ["ar", "smg", "sniper"], mods: { sprint: -0.04, recoil: 1.06, move: 1.03 } },
    { id: "heavy_stock", slot: "stock", name: "HEAVY STOCK", weapons: ["ar", "shotgun", "sniper"], mods: { recoil: 0.84, sprint: 0.05, move: 0.98 } },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const byId = (id) => ATTACHMENTS.find((a) => a.id === id) || null;

  function fits(weapon, attachment) {
    if (!attachment) return false;
    return Array.isArray(attachment.weapons) ? attachment.weapons.indexOf(weapon) >= 0 : true;
  }

  function catalogue(weapon, slot) {
    return ATTACHMENTS.filter((a) => (slot ? a.slot === slot : true) && fits(weapon, a));
  }

  // Fold the equipped attachments into one handling sheet. Handling comes from
  // js/handling.js so there is exactly one base table in the project.
      function statsFor(weapon, equipped) {
      // js/grab.js reads this: a kinetic grip reaches further and throws harder.
      window.__tkGrip = !!(equipped && equipped.grip === "kinetic");
    const h = window.spHandling;
    const base = h ? h.sheet(weapon) : null;
    if (!base) return null;
    const out = Object.assign({}, base, {
      spread: Object.assign({}, base.spread),
      attachments: [],
      visibleLaser: false,
      loudness: 1,
      muzzleFlash: 1,
    });
    const ids = equipped ? Object.keys(equipped).map((s) => equipped[s]).filter(Boolean) : [];
    for (const id of ids) {
      const a = byId(id);
      if (!a || !fits(weapon, a)) continue;
      out.attachments.push(a.id);
      for (const key of Object.keys(a.mods)) {
        const v = a.mods[key];
        if (key === "mag") out.mag = Math.max(0, out.mag + v);
        else if (key === "sprint") out.sprintToFire = Math.max(0.02, out.sprintToFire + v);
        else if (key === "visible") out.visibleLaser = true;
        else if (key === "recoil" && out.recoil) {
          out.recoil = Object.assign({}, out.recoil, {
            pitch: out.recoil.pitch * v,
            yaw: out.recoil.yaw * v,
          });
        }
        else if (key in out && typeof out[key] === "number") {
          if (key === "spread") continue;
          out[key] = out[key] * v;
        }
      }
      if (a.mods.spread) {
        out.spread.hip *= a.mods.spread;
        out.spread.ads *= a.mods.spread;
      }
      if (a.mods.loudness) out.loudness *= a.mods.loudness;
      if (a.mods.muzzleFlash) out.muzzleFlash *= a.mods.muzzleFlash;
    }
    out.mag = Math.max(0, Math.round(out.mag));
    out.spread.hip = clamp(out.spread.hip, 0.2, 4);
    out.spread.ads = clamp(out.spread.ads, 0.02, 3);
    out.reload = Math.max(0.3, out.reload);
    out.tactical = clamp(out.tactical, 0.2, out.reload);
    return out;
  }

  // Two weapons side by side, so the armoury can show a real comparison instead
  // of three numbers and a name.
  const COMPARE_ROWS = [
    ["rpm", "CADENCE", (v) => Math.round(v) + " RPM"],
    ["mag", "MAGAZINE", (v) => Math.round(v) + " RND"],
    ["reload", "RELOAD", (v) => Number(v).toFixed(2) + "s"],
    ["ads", "ADS", (v) => Number(v).toFixed(2) + "s"],
    ["sprintToFire", "SPRINT FIRE", (v) => Number(v).toFixed(2) + "s"],
    ["recoilPitch", "RECOIL", (v) => Number(v * 1000).toFixed(1)],
    ["range", "RANGE", (v) => Math.round(v) + "m"],
    ["move", "MOBILITY", (v) => Number(v).toFixed(2) + "x"],
  ];

  function compare(a, b) {
    if (!a || !b) return [];
    return COMPARE_ROWS.map(([key, label, fmt]) => {
      const av = key === "recoilPitch" ? (a.recoil && a.recoil.pitch) || 0 : a[key];
      const bv = key === "recoilPitch" ? (b.recoil && b.recoil.pitch) || 0 : b[key];
      const better = key === "recoilPitch" ? -1 : key === "reload" || key === "ads" || key === "sprintToFire" ? -1 : 1;
      let winner = 0;
      if (Math.abs(av - bv) > 1e-6) winner = (av > bv ? 1 : -1) * better;
      return { key, label, a: fmt(av), b: fmt(bv), winner };
    });
  }

  const blankSlot = () => ({ name: "LOADOUT", weapon: "ar", attachments: { optic: "iron" } });

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();

    let s = { active: 0, slots: [blankSlot(), blankSlot(), blankSlot()] };

    function load() {
      try {
        const raw = store && store.getItem(KEY);
        if (!raw) return;
        const next = JSON.parse(raw);
        if (!next || !Array.isArray(next.slots) || !next.slots.length) return;
        s = {
          active: clamp(Math.round(next.active || 0), 0, next.slots.length - 1),
          slots: next.slots.slice(0, 3).map((l) => ({
            name: String(l.name || "LOADOUT").slice(0, 12).toUpperCase(),
            weapon: window.spHandling && window.spHandling.base(l.weapon) ? l.weapon : "ar",
            attachments: sanitise(l.weapon || "ar", l.attachments || {}),
          })),
        };
        while (s.slots.length < 3) s.slots.push(blankSlot());
      } catch (e) {
        s = { active: 0, slots: [blankSlot(), blankSlot(), blankSlot()] };
      }
    }

    // Drop anything the weapon cannot mount, and anything unknown.
    function sanitise(weapon, attachments) {
      const out = {};
      for (const slot of SLOTS) {
        const id = attachments[slot];
        const a = byId(id);
        if (a && a.slot === slot && fits(weapon, a)) out[slot] = id;
      }
      return out;
    }

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
    }

    const slot = () => s.slots[s.active] || s.slots[0];

    function setActive(i) {
      const n = clamp(Math.round(Number(i) || 0), 0, s.slots.length - 1);
      s.active = n;
      save();
      return slot();
    }

    function setWeapon(id) {
      const w = window.spHandling && window.spHandling.base(id) ? id : "ar";
      const l = slot();
      l.weapon = w;
      l.attachments = sanitise(w, l.attachments);
      save();
      return l;
    }

    function equip(attachmentId) {
      const a = byId(attachmentId);
      const l = slot();
      if (!a || !fits(l.weapon, a)) return false;
      l.attachments[a.slot] = a.id;
      save();
      return true;
    }

    function unequip(slotName) {
      const l = slot();
      if (!SLOTS.includes(slotName) || !(slotName in l.attachments)) return false;
      delete l.attachments[slotName];
      save();
      return true;
    }

    function rename(name) {
      const l = slot();
      l.name = String(name || "").trim().slice(0, 12).toUpperCase() || "LOADOUT";
      save();
      return l.name;
    }

    function stats() {
      const l = slot();
      return statsFor(l.weapon, l.attachments);
    }

    function snapshot() {
      return {
        active: s.active,
        slots: s.slots.map((l, i) => ({
          index: i,
          name: l.name,
          weapon: l.weapon,
          attachments: Object.assign({}, l.attachments),
          stats: statsFor(l.weapon, l.attachments),
        })),
      };
    }

    // ---- hub views -------------------------------------------------------
    function listView() {
      return snapshot().slots.map((l) => ({ index: l.index, name: l.name, weapon: l.weapon, active: l.index === s.active }));
    }

    load();
    return {
      SLOTS, SLOT_LABEL, ATTACHMENTS, catalogue, fits,
      setActive, setWeapon, equip, unequip, rename, stats, slot,
      snapshot, listView, compare, statsFor, reload: load,
    };
  }

  window.createAttachments = create;
  window.SP_ATTACHMENTS = { SLOTS, SLOT_LABEL, ATTACHMENTS, statsFor, compare, catalogue, fits };
})();
