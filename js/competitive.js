// Competitive: the ladder behind RANKED. MMR with placement, divisions inside
// each tier, seasonal soft resets, win streaks, match history and a leaderboard
// built from local results plus whoever the room has seen.
//
// Pure logic plus a storage shim. No network: a leaderboard is a sort of the
// entries this device knows about.
(() => {
  "use strict";

  const KEY = window.SPProfile ? window.SPProfile.key("shatter.competitive.v1") : "shatter.competitive.v1";
  const K = 28;
  const PLACEMENT_K = 44;
  const PLACEMENT_MATCHES = 5;
  const HISTORY_MAX = 40;

  const TIERS = [
    { at: 0, name: "BRONZE", color: "#b06a3b" },
    { at: 600, name: "SILVER", color: "#b9c2cc" },
    { at: 900, name: "GOLD", color: "#e8b64c" },
    { at: 1200, name: "PLATINUM", color: "#62d6c9" },
    { at: 1500, name: "DIAMOND", color: "#7fa8ff" },
    { at: 1800, name: "SHATTERED", color: "#c58aff" },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function blank() {
    return {
      rating: 1000,
      peak: 1000,
      placement: 0,
      season: 1,
      wins: 0,
      losses: 0,
      streak: 0,
      bestStreak: 0,
      ties: 0,
      history: [],
      seasonStart: 1000,
    };
  }

  // Elo expectation: the chance the player beats an opponent of `opp` rating.
  function expected(self, opp) {
    return 1 / (1 + Math.pow(10, (opp - self) / 400));
  }

  // Rank and division. Bronze and Silver have three divisions; the top tier has
  // one, so SHATTERED reads as a single achievement.
  function rankFor(points) {
    const r = Math.max(0, Number(points) || 0);
    let tier = TIERS[0];
    for (const t of TIERS) if (r >= t.at) tier = t;
    const idx = TIERS.indexOf(tier);
    const next = TIERS[idx + 1] ? TIERS[idx + 1].at : tier.at + 600;
    const span = Math.max(1, next - tier.at);
    const into = r - tier.at;
    const divisions = idx >= TIERS.length - 1 ? 1 : 3;
    const division = Math.max(1, divisions - Math.floor((into / span) * divisions));
    return {
      name: tier.name,
      color: tier.color,
      division,
      divisions,
      points: Math.round(r),
      label: divisions > 1 ? tier.name + " " + ["", "III", "II", "I"][division] : tier.name,
      next: next,
      into,
      need: next - tier.at,
    };
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();
    const clock = o.now || (() => Date.now());

    let s = blank();

    function load() {
      try {
        const raw = store && store.getItem(KEY);
        if (!raw) return;
        const next = Object.assign(blank(), JSON.parse(raw));
        next.history = Array.isArray(next.history) ? next.history.slice(-HISTORY_MAX) : [];
        next.rating = clamp(Number(next.rating) || 1000, 0, 5000);
        next.peak = Math.max(next.rating, Number(next.peak) || next.rating);
        s = next;
      } catch (e) {
        s = blank();
      }
    }

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
    }

    // One series result. `opp` defaults to the player's rating, so a practice
    // result against the field is a small step rather than a free climb.
    function record(result) {
      const r = result || {};
      const win = !!r.win;
      const draw = !!r.draw;
      const before = s.rating;
      const opp = Number.isFinite(Number(r.opp)) ? Number(r.opp) : before;
      const placement = s.placement < PLACEMENT_MATCHES;
      const k = placement ? PLACEMENT_K : K;
      const score = draw ? 0.5 : win ? 1 : 0;
      let delta = Math.round(k * (score - expected(before, opp)));
      // A win always pays something and a loss always costs something: a ladder
      // that can pay zero for a win reads as broken.
      if (win) delta = Math.max(8, delta);
      if (!win && !draw) delta = Math.min(-6, delta);
      if (draw) delta = Math.round(delta * 0.5);
      const after = clamp(before + delta, 0, 5000);

      if (placement) s.placement += 1;
      if (win) { s.wins += 1; s.streak = Math.max(0, s.streak) + 1; }
      else if (draw) { s.ties += 1; }
      else { s.losses += 1; s.streak = 0; }
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.rating = after;
      s.peak = Math.max(s.peak, after);

      const entry = {
        at: clock(),
        win,
        draw,
        mode: r.mode || "ranked",
        kills: Math.max(0, Number(r.kills) || 0),
        deaths: Math.max(0, Number(r.deaths) || 0),
        opponent: r.opponent ? String(r.opponent).slice(0, 18) : "FIELD",
        before,
        after,
        delta,
        rank: rankFor(after).label,
      };
      s.history.push(entry);
      while (s.history.length > HISTORY_MAX) s.history.shift();
      save();

      return Object.assign({}, entry, {
        placement: s.placement < PLACEMENT_MATCHES,
        placementLeft: Math.max(0, PLACEMENT_MATCHES - s.placement),
        streak: s.streak,
        bestStreak: s.bestStreak,
        rank: rankFor(after),
        promoted: rankFor(before).name !== rankFor(after).name && after > before,
        demoted: rankFor(before).name !== rankFor(after).name && after < before,
      });
    }

    // Seasonal reset: a soft reset keeps most of last season's climb, and the
    // placement matches are re-run so the first five games move you fastest.
    function newSeason(now) {
      const at = now == null ? clock() : now;
      if (s.seasonStart && at - s.seasonStart < 0) return { started: false, season: s.season };
      const reset = Math.round(1000 + (s.rating - 1000) * 0.35);
      s.season += 1;
      s.seasonStart = at;
      s.rating = reset;
      s.peak = reset;
      s.placement = 0;
      s.streak = 0;
      s.wins = 0;
      s.losses = 0;
      s.ties = 0;
      s.history = [];
      save();
      return { started: true, season: s.season, rating: reset };
    }

    function line() {
      const rank = rankFor(s.rating);
      return {
        rating: Math.round(s.rating),
        peak: Math.round(s.peak),
        season: s.season,
        placement: s.placement,
        placed: s.placement >= PLACEMENT_MATCHES,
        placementLeft: Math.max(0, PLACEMENT_MATCHES - s.placement),
        wins: s.wins,
        losses: s.losses,
        ties: s.ties,
        winRate: s.wins + s.losses + s.ties ? Math.round((s.wins / (s.wins + s.losses + s.ties)) * 100) : 0,
        streak: s.streak,
        bestStreak: s.bestStreak,
        rank,
        history: s.history.slice().reverse(),
        nextAt: rank.next,
      };
    }

    function personal() {
      const h = s.history;
      if (!h.length) return { matches: 0, kd: 0, avgDelta: 0, accuracy: null };
      const kills = h.reduce((a, e) => a + e.kills, 0);
      const deaths = h.reduce((a, e) => a + e.deaths, 0);
      const deltas = h.reduce((a, e) => a + e.delta, 0);
      return {
        matches: h.length,
        kills,
        deaths,
        kd: deaths ? +(kills / deaths).toFixed(2) : kills,
        avgDelta: Math.round(deltas / h.length),
        form: h.slice(-5).map((e) => (e.win ? "W" : e.draw ? "D" : "L")).join(""),
      };
    }

    // Local leaderboard: this player plus any entries the lobby hands in (from
    // the room's presence). Ties break on wins, then on name.
    function leaderboard(remote) {
      const rows = [{ name: "YOU", rating: Math.round(s.rating), wins: s.wins, self: true }];
      for (const r of Array.isArray(remote) ? remote : []) {
        if (!r || !r.name) continue;
        rows.push({
          name: String(r.name).slice(0, 18),
          rating: Math.round(Number(r.rating) || 1000),
          wins: Math.max(0, Number(r.wins) || 0),
          self: false,
        });
      }
      rows.sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.name.localeCompare(b.name));
      return rows.map((r, i) => Object.assign({ place: i + 1, rank: rankFor(r.rating).label }, r));
    }

    load();
    return { record, line, personal, leaderboard, newSeason, rankFor, expected, state: () => JSON.parse(JSON.stringify(s)) };
  }

  window.createCompetitive = create;
  window.competitiveRank = rankFor;
  window.competitiveExpected = expected;
  window.SP_TIERS = TIERS;
})();
