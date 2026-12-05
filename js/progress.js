// Career progression: XP and levels, per-weapon mastery, a daily challenge,
// achievements and titles. Pure logic plus a small storage shim, so the same
// rules run in the game, in the HUD and in tools/test-progress.cjs.
//
// Nothing here touches Babylon or the DOM: js/main.js reads `line()` for the HUD,
// js/weapon.js reports shots/hits/kills and js/battle.js reports matches.
(() => {
  "use strict";

  // One career per profile (js/profile.js scopes the key).
  const KEY = window.SPProfile ? window.SPProfile.key("shatter.progress.v1") : "shatter.progress.v1";
  const WEAPONS = ["rifle", "pistol", "knife", "grenade", "shard", "smg", "shotgun", "sniper"];

  // One rotating objective a day. The id doubles as the stat it counts.
  const DAILY = [
    { id: "rifle", label: "20 RIFLE KILLS", goal: 20, stat: "rifleKills" },
    { id: "heads", label: "6 HEADSHOTS", goal: 6, stat: "heads" },
    { id: "win", label: "WIN A MATCH", goal: 1, stat: "wins" },
    { id: "pistol", label: "12 PISTOL HITS", goal: 12, stat: "pistolHits" },
    { id: "shatter", label: "30 SHIELDS BROKEN", goal: 30, stat: "shatters" },
  ];

  const ACHIEVEMENTS = [
    { id: "first", label: "FIRST BLOOD", test: (s) => s.kills >= 1 },
    { id: "ten", label: "BREAKER", test: (s) => s.kills >= 10 },
    { id: "fifty", label: "ROOM CLEARER", test: (s) => s.kills >= 50 },
    { id: "heads", label: "HEADHUNTER", test: (s) => s.heads >= 10 },
    { id: "win", label: "SERIES WON", test: (s) => s.wins >= 1 },
    { id: "master", label: "WEAPON MASTER", test: (s) => WEAPONS.some((w) => s.masters[w].kills >= 25) },
    { id: "daily", label: "DAILY COMPLETE", test: (s) => !!(s.daily && s.daily.done) },
  ];

  const TITLES = [[12, "MYTHIC"], [8, "SHATTERER"], [5, "BREAKER"], [3, "SLINGER"], [1, "ROOKIE"]];

  const XP_KILL = 40;
  const XP_HEAD = 15;
  const XP_HIT = 2;
  const XP_WIN = 120;
  const XP_LOSS = 45;
  const XP_DAILY = 150;
  const XP_ACHIEVEMENT = 80;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // XP needed to go from `level` to the next one.
  const need = (level) => 150 + 70 * (level - 1);

  function levelFor(xp) {
    let level = 1;
    let into = xp;
    while (into >= need(level) && level < 99) {
      into -= need(level);
      level += 1;
    }
    return { level, into, need: need(level) };
  }

  function titleFor(level) {
    for (const [at, name] of TITLES) if (level >= at) return name;
    return "ROOKIE";
  }

  function dayKey(now) {
    const d = new Date(now == null ? Date.now() : now);
    return d.getUTCFullYear() + "-" + (d.getUTCMonth() + 1) + "-" + d.getUTCDate();
  }

  function dailyFor(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return DAILY[(h >>> 0) % DAILY.length];
  }

  function blank() {
    const masters = {};
    for (const w of WEAPONS) masters[w] = { kills: 0, heads: 0, shots: 0, hits: 0 };
    const key = dayKey();
    return {
      xp: 0,
      kills: 0,
      heads: 0,
      matches: 0,
      wins: 0,
      shatters: 0,
      masters,
      daily: { key, id: dailyFor(key).id, progress: 0, done: false },
      achievements: [],
      title: "ROOKIE",
    };
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    const clock = o.now || (() => Date.now());

    let s = blank();
    const listeners = { level: [], achievement: [] };

    function load() {
      try {
        const raw = store && store.getItem(KEY);
        const next = raw ? Object.assign(blank(), JSON.parse(raw)) : blank();
        // A save from an older build may miss whole branches.
        next.masters = Object.assign(blank().masters, next.masters || {});
        next.daily = Object.assign({ key: dayKey(), id: dailyFor(dayKey()).id, progress: 0, done: false }, next.daily || {});
        next.achievements = Array.isArray(next.achievements) ? next.achievements : [];
        s = next;
      } catch (e) {
        s = blank();
      }
    }

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* quota or private mode */ }
    }

    function emit(kind, value) {
      for (const fn of listeners[kind] || []) {
        try { fn(value); } catch (e) { /* a HUD listener must not break the career */ }
      }
    }

    // A new day resets the objective, keeping nothing from the old one.
    function ensureDaily() {
      const key = dayKey(clock());
      if (!s.daily || s.daily.key !== key) {
        s.daily = { key, id: dailyFor(key).id, progress: 0, done: false };
      }
      return DAILY.find((d) => d.id === s.daily.id) || DAILY[0];
    }

    function addXp(amount) {
      const before = levelFor(s.xp).level;
      s.xp = Math.max(0, s.xp + amount);
      const after = levelFor(s.xp).level;
      if (after > before) {
        s.title = titleFor(after);
        emit("level", { level: after, title: s.title });
      }
      return s.xp;
    }

    function grant(stat, n) {
      const def = ensureDaily();
      if (def.stat !== stat) return false;
      if (s.daily.done) return false;
      s.daily.progress = clamp(s.daily.progress + n, 0, def.goal);
      if (s.daily.progress >= def.goal) {
        s.daily.done = true;
        addXp(XP_DAILY);
        check();
      }
      return true;
    }

    function check() {
      for (const a of ACHIEVEMENTS) {
        if (s.achievements.indexOf(a.id) >= 0) continue;
        if (!a.test(s)) continue;
        s.achievements.push(a.id);
        addXp(XP_ACHIEVEMENT);
        emit("achievement", { id: a.id, label: a.label });
      }
    }

    function masteryOf(weapon) {
      const key = WEAPONS.indexOf(weapon) >= 0 ? weapon : "rifle";
      return s.masters[key];
    }

    // ---- the match reports ------------------------------------------------
    function shot(weapon) {
      masteryOf(weapon).shots += 1;
    }

    function hit(weapon, head) {
      const m = masteryOf(weapon);
      m.hits += 1;
      if (head) m.heads += 1;
      addXp(XP_HIT);
      grant("pistolHits", weapon === "pistol" ? 1 : 0);
      if (head) grant("heads", 1);
      check();
      save();
    }

    function kill(weapon, head) {
      const m = masteryOf(weapon);
      m.kills += 1;
      if (head) m.heads += 1;
      s.kills += 1;
      if (head) s.heads += 1;
      addXp(XP_KILL + (head ? XP_HEAD : 0));
      grant("heads", head ? 1 : 0);
      grant("rifleKills", weapon === "rifle" ? 1 : 0);
      check();
      save();
      return { level: levelFor(s.xp).level, mastery: m.kills };
    }

    function shatter() {
      s.shatters += 1;
      grant("shatters", 1);
      check();
      save();
    }

    function match(win) {
      s.matches += 1;
      if (win) s.wins += 1;
      addXp(win ? XP_WIN : XP_LOSS);
      grant("wins", win ? 1 : 0);
      check();
      save();
    }

    // ---- read -------------------------------------------------------------
    function line() {
      const def = ensureDaily();
      const lv = levelFor(s.xp);
      return {
        level: lv.level,
        into: lv.into,
        need: lv.need,
        xp: s.xp,
        title: s.title || titleFor(lv.level),
        kills: s.kills,
        heads: s.heads,
        matches: s.matches,
        wins: s.wins,
        shatters: s.shatters,
        daily: {
          id: s.daily.id,
          label: def.label,
          progress: s.daily.progress,
          goal: def.goal,
          done: s.daily.done,
        },
        achievements: s.achievements.slice(),
        masters: Object.keys(s.masters).reduce((acc, w) => {
          acc[w] = Object.assign({}, s.masters[w]);
          return acc;
        }, {}),
      };
    }

    // Development/testing hooks: pick the objective and wipe the career.
    function setDaily(id) {
      const def = DAILY.find((d) => d.id === id);
      if (!def) return false;
      s.daily = { key: dayKey(clock()), id: def.id, progress: 0, done: false };
      save();
      return true;
    }

    function reset() {
      s = blank();
      save();
      return line();
    }

    load();
    ensureDaily();

    return {
      line, shot, hit, kill, shatter, match,
      on: (kind, fn) => {
        if (!listeners[kind]) listeners[kind] = [];
        listeners[kind].push(fn);
      },
      addXp,
      setDaily,
      reset,
      levelFor,
      need,
      titleFor,
      DAILY,
      ACHIEVEMENTS,
      state: () => JSON.parse(JSON.stringify(s)),
    };
  }

  window.createProgress = create;
})();
