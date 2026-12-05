// Long-horizon progression: weekly challenges, career milestones and prestige.
// It reads the career's totals (js/progress.js) and never edits them, so the
// daily objective, achievements and XP curve stay one system with one owner.
//
// Pure logic plus a storage shim.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.challenges.v1") : "shatter.challenges.v1";
  const WEEKLY_XP = 220;
  const MILESTONE_XP = 120;

  // A week is picked deterministically from the ISO week key, so every device
  // shows the same three objectives without a server.
  const POOL = [
    { id: "kills", label: "30 ELIMINATIONS", goal: 30, stat: "kills" },
    { id: "heads", label: "12 HEADSHOTS", goal: 12, stat: "heads" },
    { id: "shatters", label: "15 SHIELDS BROKEN", goal: 15, stat: "shatters" },
    { id: "wins", label: "3 SERIES WINS", goal: 3, stat: "wins" },
    { id: "matches", label: "PLAY 6 MATCHES", goal: 6, stat: "matches" },
    { id: "rifle", label: "20 RIFLE ELIMINATIONS", goal: 20, stat: "rifleKills" },
    { id: "pistol", label: "12 PISTOL ELIMINATIONS", goal: 12, stat: "pistolKills" },
    { id: "knife", label: "4 KNIFE ELIMINATIONS", goal: 4, stat: "knifeKills" },
  ];

  const MILESTONES = [
    { id: "k10", label: "10 CAREER ELIMINATIONS", goal: 10, stat: "kills" },
    { id: "k50", label: "50 CAREER ELIMINATIONS", goal: 50, stat: "kills" },
    { id: "k150", label: "150 CAREER ELIMINATIONS", goal: 150, stat: "kills" },
    { id: "h25", label: "25 CAREER HEADSHOTS", goal: 25, stat: "heads" },
    { id: "h100", label: "100 CAREER HEADSHOTS", goal: 100, stat: "heads" },
    { id: "s50", label: "50 SHIELDS SHATTERED", goal: 50, stat: "shatters" },
    { id: "w10", label: "10 SERIES WINS", goal: 10, stat: "wins" },
    { id: "m25", label: "PLAY 25 MATCHES", goal: 25, stat: "matches" },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function weekKey(now) {
    const d = new Date(now == null ? Date.now() : now);
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    // ISO week: Thursday decides the year a week belongs to.
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
    return t.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // The three objectives for a week: a stable shuffle of the pool.
  function weeklyFor(key) {
    const out = [];
    const used = new Set();
    let n = hash(key);
    while (out.length < 3) {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      const i = n % POOL.length;
      if (used.has(i)) continue;
      used.add(i);
      out.push(POOL[i]);
    }
    return out;
  }

  // Flatten a career line into the counters the challenges read.
  function counters(line) {
    const l = line || {};
    const m = l.masters || {};
    const kills = (w) => (m[w] ? m[w].kills : 0);
    return {
      kills: l.kills || 0,
      heads: l.heads || 0,
      shatters: l.shatters || 0,
      wins: l.wins || 0,
      matches: l.matches || 0,
      level: l.level || 1,
      rifleKills: kills("rifle"),
      pistolKills: kills("pistol"),
      knifeKills: kills("knife"),
    };
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    const clock = o.now || (() => Date.now());

    const blank = () => ({
      week: weekKey(clock()),
      base: null,
      claimed: [],
      milestones: [],
      prestige: 0,
    });
    let s = blank();

    function load() {
      try {
        const raw = store && store.getItem(KEY);
        if (!raw) return;
        const next = Object.assign(blank(), JSON.parse(raw));
        next.claimed = Array.isArray(next.claimed) ? next.claimed : [];
        next.milestones = Array.isArray(next.milestones) ? next.milestones : [];
        next.prestige = Math.max(0, Math.round(Number(next.prestige) || 0));
        s = next;
      } catch (e) {
        s = blank();
      }
    }

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
    }

    // Take the baseline at the start of a week, or on the first read after a
    // long absence. Progress is a difference, so nothing double-counts.
    function refresh(line, now) {
      const key = weekKey(now == null ? clock() : now);
      if (s.week !== key || !s.base) {
        s.week = key;
        s.base = counters(line);
        s.claimed = [];
        save();
      }
      return weekly(line);
    }

    function weekly(line) {
      const now = counters(line);
      const base = s.base || now;
      const defs = weeklyFor(s.week);
      return defs.map((d) => {
        const progress = clamp((now[d.stat] || 0) - (base[d.stat] || 0), 0, d.goal);
        return {
          id: d.id,
          label: d.label,
          goal: d.goal,
          progress,
          done: progress >= d.goal,
          claimed: s.claimed.includes(d.id),
        };
      });
    }

    function claim(id, line, addXp) {
      const row = weekly(line).find((r) => r.id === id);
      if (!row || !row.done || row.claimed) return false;
      s.claimed.push(id);
      save();
      if (typeof addXp === "function") addXp(WEEKLY_XP);
      return { id, xp: WEEKLY_XP };
    }

    // Milestones are careers, not weeks: a claim is permanent.
    function milestones(line) {
      const now = counters(line);
      return MILESTONES.map((m) => ({
        id: m.id,
        label: m.label,
        goal: m.goal,
        progress: clamp(now[m.stat] || 0, 0, m.goal),
        done: (now[m.stat] || 0) >= m.goal,
        claimed: s.milestones.includes(m.id),
      }));
    }

    function claimMilestone(id, line, addXp) {
      const row = milestones(line).find((m) => m.id === id);
      if (!row || !row.done || row.claimed) return false;
      s.milestones.push(id);
      save();
      if (typeof addXp === "function") addXp(MILESTONE_XP);
      return { id, xp: MILESTONE_XP };
    }

    // Prestige: every ten career levels is one star. It is a badge, not a reset:
    // wiping a career without asking is not a reward.
    const prestigeGoal = () => (s.prestige + 1) * 10;
    function prestige(line) {
      return {
        count: s.prestige,
        goal: prestigeGoal(),
        level: (line && line.level) || 1,
        can: ((line && line.level) || 1) >= prestigeGoal(),
      };
    }

    function takePrestige(line) {
      const p = prestige(line);
      if (!p.can) return false;
      s.prestige += 1;
      save();
      return s.prestige;
    }

    load();
    return {
      refresh, weekly, claim,
      milestones, claimMilestone,
      prestige, takePrestige,
      weekKey, weeklyFor, POOL, MILESTONES,
      state: () => JSON.parse(JSON.stringify(s)),
    };
  }

  window.createChallenges = create;
  window.spWeekKey = weekKey;
})();
