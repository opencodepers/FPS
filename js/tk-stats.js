// Telekinesis career: the numbers the profile card and the guide read. One
// profile-scoped save, counters only, no Babylon and no DOM, so it can be read
// anywhere and tested headless.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.tk.v1") : "shatter.tk.v1";
  const DAY = 86400000;
  const WEIGHT_LABEL = { light: "LIGHT", medium: "MEDIUM", heavy: "HEAVY" };

  // Three objectives a day, drawn from the same counters. They reset at the
  // same local midnight the daily career objective uses.
  const DAILY = [
    { id: "throw", label: "THROW 6 PROPS", goal: 6 },
    { id: "kill", label: "2 PROP KILLS", goal: 2 },
    { id: "break", label: "BREAK 4 THINGS", goal: 4 },
  ];

  function blank() {
    return {
      thrown: 0, kills: 0, catches: 0, breaks: 0,
      perfect: 0, slams: 0, skysteps: 0, airPulls: 0, launches: 0, chainBest: 0,
      galleryBest: 0,
      bestPower: 0, bestLabel: "",
      fav: null, favN: 0,
      mastery: { light: 0, medium: 0, heavy: 0 },
      badge: false,
      day: null,
      d: { throw: 0, kill: 0, break: 0 },
    };
  }

  function dayKey() {
    const d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function create(storage) {
    const store = storage !== undefined ? storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    let s = blank();
    try {
      const raw = store && store.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        s = Object.assign(blank(), saved);
        s.d = Object.assign({ throw: 0, kill: 0, break: 0 }, saved.d || {});
        s.mastery = Object.assign({ light: 0, medium: 0, heavy: 0 }, saved.mastery || {});
      }
    } catch (e) { s = blank(); }

    const save = () => { try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* quota */ } };

    function ensureDay() {
      const key = dayKey();
      if (s.day === key) return;
      s.day = key;
      s.d = { throw: 0, kill: 0, break: 0 };
      save();
    }

    function record(kind, data) {
      ensureDay();
      const d = data || {};
      if (kind === "throw") {
        s.thrown += 1;
        s.d.throw += 1;
        const p = Number(d.power) || 0;
        if (p >= s.bestPower) { s.bestPower = p; s.bestLabel = d.label || ""; }
        if (d.label) {
          s.favN = (s.favN || 0) + 1;
          s.fav = d.label;
        }
        if (d.weight && s.mastery[d.weight] != null) s.mastery[d.weight] += 1;
      } else if (kind === "kill") {
        s.kills += 1;
        s.d.kill += 1;
        if (d.weight && s.mastery[d.weight] != null) s.mastery[d.weight] += 3;
        const mode = window.__battle && window.__battle.mode ? window.__battle.mode() : null;
        if (mode && mode.id === "ranked") s.badge = true;
      } else if (kind === "catch") {
        s.catches += 1;
      } else if (kind === "gallery") {
        s.galleryBest = Math.max(s.galleryBest || 0, Number(d.score) || 0);
      } else if (kind === "hit") {
        if (d.broke) { s.breaks += 1; s.d.break += 1; }
      } else if (kind === "perfect") {
        s.perfect = (s.perfect || 0) + 1;
      } else if (kind === "slam") {
        s.slams = (s.slams || 0) + 1;
      } else if (kind === "skystep") {
        s.skysteps = (s.skysteps || 0) + 1;
      } else if (kind === "airpull") {
        s.airPulls = (s.airPulls || 0) + 1;
      } else if (kind === "launch") {
        s.launches = (s.launches || 0) + 1;
      } else if (kind === "chain") {
        s.chainBest = Math.max(s.chainBest || 0, Number(d.n) || 0);
      }
      save();
      return line();
    }

    const masteryLevel = (xp) => Math.floor((Number(xp) || 0) / 12) + 1;

    function challenges() {
      ensureDay();
      return DAILY.map((c) => {
        const progress = Math.min(c.goal, s.d[c.id] || 0);
        return { id: c.id, label: c.label, goal: c.goal, progress, done: progress >= c.goal };
      });
    }

    // The season tier is a simple read of prop kills, so the pass can print a
    // number without owning telekinesis state.
    const seasonTier = () => 1 + Math.floor(s.kills / 4);

    function line() {
      ensureDay();
      return {
        thrown: s.thrown, kills: s.kills, catches: s.catches, breaks: s.breaks,
        perfect: s.perfect || 0, slams: s.slams || 0, skysteps: s.skysteps || 0,
        airPulls: s.airPulls || 0, launches: s.launches || 0, chainBest: s.chainBest || 0,
        galleryBest: s.galleryBest || 0,
        favourite: s.fav, bestPower: +s.bestPower.toFixed(2), bestLabel: s.bestLabel,
        badge: s.badge, seasonTier: seasonTier(),
        mastery: Object.keys(s.mastery).map((k) => ({ id: k, label: WEIGHT_LABEL[k] || k, xp: s.mastery[k], level: masteryLevel(s.mastery[k]) })),
        challenges: challenges(),
        dailyDone: challenges().filter((c) => c.done).length,
      };
    }

    ensureDay();
    return {
      record, line, challenges,
      levelFor: masteryLevel,
      reset() { s = blank(); s.day = dayKey(); save(); return line(); },
      KEY,
    };
  }

  window.createTKStats = create;
  window.SP_TK_DAILY = DAILY;
})();
