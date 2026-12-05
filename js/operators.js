// Operators, weapon skins and collections: who you play, what your gun looks
// like, and which sets you are completing. Pure data plus a small save, so the
// loadout can be read anywhere (HUD, weapon materials, lobby).
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.loadout.v1") : "shatter.loadout.v1";

  const OPERATORS = [
    {
      id: "aegis", name: "AEGIS", role: "ANCHOR", unlock: 1,
      mods: { shield: 1.15, speed: 0.96, reload: 1, damage: 1 },
      tk: { reach: 1.05, throw: 0.95, power: 1.1, carry: 0.9 },
      blurb: "Thicker core, slower feet. Holds a lane.",
    },
    {
      id: "kestrel", name: "KESTREL", role: "SCOUT", unlock: 3,
      mods: { shield: 0.92, speed: 1.07, reload: 1.05, damage: 1 },
      tk: { reach: 1.1, throw: 1.12, power: 0.9, carry: 1.15 },
      blurb: "Fast, light shield, quick hands.",
    },
    {
      id: "vane", name: "VANE", role: "BREACHER", unlock: 5,
      mods: { shield: 1, speed: 1, reload: 0.92, damage: 1.05 },
      tk: { reach: 1, throw: 1, power: 1.2, carry: 1 },
      blurb: "Hits harder, reloads slower.",
    },
    {
      id: "nomad", name: "NOMAD", role: "SUPPORT", unlock: 7,
      mods: { shield: 1.05, speed: 1.02, reload: 1.12, damage: 0.98 },
      tk: { reach: 1.12, throw: 1, power: 1, carry: 1.08 },
      blurb: "Balanced, keeps the squad topped up.",
    },
    {
      id: "halcyon", name: "HALCYON", role: "GHOST", unlock: 10,
      mods: { shield: 0.88, speed: 1.12, reload: 1.08, damage: 1.02 },
      tk: { reach: 1.15, throw: 1.15, power: 0.85, carry: 1.2 },
      blurb: "Glass cannon. Never where you aimed.",
    },
    {
      id: "obsidian", name: "OBSIDIAN", role: "JUGGERNAUT", unlock: 15,
      mods: { shield: 1.30, speed: 0.90, reload: 0.95, damage: 1 },
      tk: { reach: 0.95, throw: 0.9, power: 1.35, carry: 0.82 },
      blurb: "A wall with legs.",
    },
  ];

  // Shared palette library: every skin is a set of the same six roles, so the
  // armoury keeps one material language (see docs/WEAPON-SPEC.md).
  const SKINS = {
    rifle: [
      { id: "factory", name: "FACTORY", palette: { body: "#3c424a", accent: "#d9a53f", wear: 0.22 } },
      { id: "ember", name: "EMBER", palette: { body: "#4a2a22", accent: "#ff7a3c", wear: 0.34 } },
      { id: "tide", name: "TIDE", palette: { body: "#22434a", accent: "#57d6c6", wear: 0.18 } },
    ],
    pistol: [
      { id: "factory", name: "FACTORY", palette: { body: "#40454c", accent: "#c9d2dc", wear: 0.26 } },
      { id: "salt", name: "SALT FLATS", palette: { body: "#8d8778", accent: "#e6dcc4", wear: 0.42 } },
      { id: "void", name: "VOID", palette: { body: "#171a20", accent: "#8d6cff", wear: 0.12 } },
    ],
    knife: [
      { id: "factory", name: "FACTORY", palette: { body: "#7d8288", accent: "#d8dee6", wear: 0.30 } },
      { id: "rust", name: "RUST", palette: { body: "#6b3a24", accent: "#c98b52", wear: 0.55 } },
      { id: "gilded", name: "GILDED", palette: { body: "#8a6a2a", accent: "#f5d47a", wear: 0.10 } },
    ],
  };

  const COLLECTIONS = [
    { id: "foundry", name: "FOUNDRY SET", skins: ["rifle:factory", "pistol:factory", "knife:factory"], bonus: "RELOAD +4%" },
    { id: "outback", name: "OUTBACK SET", skins: ["rifle:ember", "pistol:salt", "knife:rust"], bonus: "SPEED +3%" },
    { id: "deep", name: "DEEP WATER SET", skins: ["rifle:tide", "pistol:void", "knife:gilded"], bonus: "SHIELD +4%" },
  ];

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    let s = { operator: "aegis", skins: { rifle: "factory", pistol: "factory", knife: "factory" }, owned: { operators: ["aegis"], skins: ["rifle:factory", "pistol:factory", "knife:factory"] } };
    try {
      const raw = store && store.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        s = Object.assign(s, saved);
        s.skins = Object.assign({ rifle: "factory", pistol: "factory", knife: "factory" }, saved.skins || {});
        s.owned = Object.assign({ operators: ["aegis"], skins: ["rifle:factory", "pistol:factory", "knife:factory"] }, saved.owned || {});
      }
    } catch (e) { /* defaults */ }

    const save = () => { try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } };

    const operator = () => OPERATORS.find((x) => x.id === s.operator) || OPERATORS[0];

    function unlockOperator(id) {
      if (!OPERATORS.some((x) => x.id === id)) return false;
      if (s.owned.operators.indexOf(id) < 0) s.owned.operators.push(id);
      save();
      return true;
    }

    function unlockSkin(slot, skinId) {
      const key = slot + ":" + skinId;
      if (s.owned.skins.indexOf(key) < 0) s.owned.skins.push(key);
      save();
      return true;
    }

    function ownsSkin(slot, skinId) {
      return s.owned.skins.indexOf(slot + ":" + skinId) >= 0;
    }

    function setOperator(id) {
      if (!s.owned.operators.includes(id)) return false;
      if (!OPERATORS.some((x) => x.id === id)) return false;
      s.operator = id;
      save();
      return true;
    }

    function setSkin(slot, skinId) {
      if (!SKINS[slot]) return false;
      if (!SKINS[slot].some((x) => x.id === skinId)) return false;
      if (!ownsSkin(slot, skinId)) return false;
      s.skins[slot] = skinId;
      save();
      return true;
    }

    function skinFor(slot) {
      const list = SKINS[slot];
      if (!list) return { id: "factory", name: "FACTORY", palette: { body: "#40454c", accent: "#c9d2dc", wear: 0.25 } };
      return list.find((x) => x.id === (s.skins[slot] || "factory")) || list[0];
    }

    // Active set bonus: all three slots of a collection equipped.
    function collection() {
      for (const c of COLLECTIONS) {
        const all = c.skins.every((ref) => {
          const [slot, id] = ref.split(":");
          return s.skins[slot] === id;
        });
        if (all) return c;
      }
      return null;
    }

    // Operator + set modifiers, multiplied into the core and weapon rules.
    // The tk block is read by js/grab.js: reach, throw speed, impact and carry
    // speed all shift per operator, so the pick changes how telekinesis feels.
    function mods() {
      const base = { shield: 1, speed: 1, reload: 1, damage: 1, tk: { reach: 1, throw: 1, power: 1, carry: 1 } };
      const op = operator();
      const m = Object.assign(base, op.mods || {});
      m.tk = Object.assign({ reach: 1, throw: 1, power: 1, carry: 1 }, op.tk || {});
      const c = collection();
      if (c) {
        if (c.id === "foundry") m.reload *= 0.96;
        if (c.id === "outback") m.speed *= 1.03;
        if (c.id === "deep") m.shield *= 1.04;
      }
      return m;
    }

    return {
      operator, operators: () => OPERATORS.slice(), setOperator, unlockOperator,
      skinsFor: (slot) => (SKINS[slot] || []).slice(), skinFor, setSkin, ownsSkin, unlockSkin,
      collections: () => COLLECTIONS.slice(), collection, mods,
      collectionProgress: () => COLLECTIONS.map((c) => ({
        id: c.id, name: c.name, bonus: c.bonus,
        have: c.skins.filter((ref) => { const [slot, id] = ref.split(":"); return s.skins[slot] === id; }).length,
        total: c.skins.length,
      })),
      state: () => JSON.parse(JSON.stringify(s)),
    };
  }

  window.createLoadout = create;
  window.SP_OPERATORS = OPERATORS;
  window.SP_SKINS = SKINS;
  window.SP_COLLECTIONS = COLLECTIONS;
})();
