// Season pass: twenty tiers fed by career XP, each with a reward. Claiming is
// explicit (the player opens the pass), prestige rolls the season over.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.pass.v1") : "shatter.pass.v1";
  const TIER_XP = 500;
  const TIERS = 20;

  // Reward table: operators, weapon skins, titles, shards.
  const REWARDS = [
    { tier: 1, kind: "shards", id: "shards-1", label: "120 SHARDS", amount: 120 },
    { tier: 2, kind: "skin", id: "rifle-ember", label: "RIFLE — EMBER", slot: "rifle", skin: "ember" },
    { tier: 3, kind: "operator", id: "operator-kestrel", label: "OPERATOR — KESTREL", operator: "kestrel" },
    { tier: 4, kind: "title", id: "title-scrapper", label: "TITLE — SCRAPPER" },
    { tier: 5, kind: "skin", id: "pistol-salt", label: "PISTOL — SALT FLATS", slot: "pistol", skin: "salt" },
    { tier: 6, kind: "shards", id: "shards-2", label: "180 SHARDS", amount: 180 },
    { tier: 7, kind: "operator", id: "operator-vane", label: "OPERATOR — VANE", operator: "vane" },
    { tier: 8, kind: "skin", id: "knife-rust", label: "KNIFE — RUST", slot: "knife", skin: "rust" },
    { tier: 9, kind: "title", id: "title-ringwalker", label: "TITLE — RINGWALKER" },
    { tier: 10, kind: "operator", id: "operator-nomad", label: "OPERATOR — NOMAD", operator: "nomad" },
    { tier: 11, kind: "shards", id: "shards-3", label: "240 SHARDS", amount: 240 },
    { tier: 12, kind: "skin", id: "rifle-tide", label: "RIFLE — TIDE", slot: "rifle", skin: "tide" },
    { tier: 13, kind: "emote", id: "emote-shatter", label: "FINISHER — SHATTER DROP", emote: "shatterDrop" },
    { tier: 14, kind: "title", id: "title-glass", label: "TITLE — GLASS SAINT" },
    { tier: 15, kind: "operator", id: "operator-halcyon", label: "OPERATOR — HALCYON", operator: "halcyon" },
    { tier: 16, kind: "skin", id: "pistol-void", label: "PISTOL — VOID", slot: "pistol", skin: "void" },
    { tier: 17, kind: "shards", id: "shards-4", label: "320 SHARDS", amount: 320 },
    { tier: 18, kind: "emote", id: "emote-salute", label: "FINISHER — SALUTE", emote: "salute" },
    { tier: 19, kind: "skin", id: "knife-gold", label: "KNIFE — GILDED", slot: "knife", skin: "gilded" },
    { tier: 20, kind: "operator", id: "operator-obsidian", label: "OPERATOR — OBSIDIAN", operator: "obsidian" },
  ];

  function tierFor(xp) {
    return Math.max(0, Math.min(TIERS, Math.floor((xp || 0) / TIER_XP)));
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    const xp = o.xp || (() => 0);

    let s = { season: 1, claimed: [], prestige: 0, shards: 0 };
    try {
      const raw = store && store.getItem(KEY);
      if (raw) s = Object.assign(s, JSON.parse(raw));
    } catch (e) { /* fresh pass */ }
    if (!Array.isArray(s.claimed)) s.claimed = [];

    const save = () => { try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } };

    const unlockedTier = () => tierFor(xp());

    function rewardAt(tier) {
      return REWARDS.find((r) => r.tier === tier) || null;
    }

    // Everything the current tier allows that is not claimed yet.
    function claimable() {
      const max = unlockedTier();
      return REWARDS.filter((r) => r.tier <= max && s.claimed.indexOf(r.id) < 0);
    }

    function claim(id) {
      const r = REWARDS.find((x) => x.id === id);
      if (!r) return null;
      if (r.tier > unlockedTier()) return null;
      if (s.claimed.indexOf(r.id) >= 0) return null;
      s.claimed.push(r.id);
      if (r.kind === "shards") s.shards += r.amount || 0;
      save();
      return r;
    }

    function claimed() {
      return s.claimed.slice();
    }

    function progress() {
      const t = unlockedTier();
      const into = (xp() || 0) - t * TIER_XP;
      return { tier: t, max: TIERS, into: Math.min(into, TIER_XP), need: TIER_XP, prestige: s.prestige, shards: s.shards };
    }

    // Prestige at the end of the pass: keep cosmetics, reset the track, wear a
    // numeral next to the title.
    function prestige() {
      if (unlockedTier() < TIERS) return null;
      s.prestige += 1;
      s.claimed = [];
      s.season += 1;
      save();
      return { prestige: s.prestige, season: s.season };
    }

    function addShards(n) {
      s.shards += n;
      save();
      return s.shards;
    }

    return { progress, claimable, claim, claimed, prestige, addShards, tierFor, rewardAt, REWARDS, TIERS, TIER_XP, state: () => JSON.parse(JSON.stringify(s)) };
  }

  window.createSeasonPass = create;
  window.SP_PASS_TIERS = TIERS;
  window.SP_PASS_TIER_XP = TIER_XP;
})();
