// Game modes: the rules layer the match reads. One registry and a tiny session
// state machine per mode, so TDM, FFA, Gun Game, CTF, Extraction, Ranked, LTM,
// Training and a shrinking-zone Battle Royale all share the same battle loop.
(() => {
  "use strict";

  const MODES = {
    tdm: {
      id: "tdm", name: "TEAM DEATHMATCH", short: "TDM", teams: true,
      respawn: 5, target: 10, rounds: 3, desc: "Two squads, first to the score.",
    },
    ffa: {
      id: "ffa", name: "FREE FOR ALL", short: "FFA", teams: false,
      respawn: 4, target: 15, rounds: 1, desc: "Everyone is an enemy.",
    },
    gunGame: {
      id: "gunGame", name: "GUN GAME", short: "GUN", teams: true,
      respawn: 3, target: 8, rounds: 1, ladder: ["pistol", "rifle", "shotgun", "prop", "sniper", "knife"],
      desc: "Every kill upgrades your weapon. The prop rung is cleared with a throw.",
    },
    ctf: {
      id: "ctf", name: "CAPTURE THE FLAG", short: "CTF", teams: true,
      respawn: 5, target: 3, rounds: 1, flags: true,
      desc: "Carry the enemy flag back to your base.",
    },
    extraction: {
      id: "extraction", name: "EXTRACTION", short: "EXT", teams: true,
      respawn: 6, target: 2, rounds: 1, objective: true,
      desc: "Hold the case for thirty seconds, then bank it.",
    },
    ranked: {
      id: "ranked", name: "RANKED", short: "RANK", teams: true,
      respawn: 5, target: 10, rounds: 3, rated: true, tk: 0.75,
      desc: "Team deathmatch with a rating on the line. Props do 25% less.",
    },
    shatter: {
      id: "shatter", name: "SHATTER", short: "TK", teams: false,
      respawn: 4, target: 12, rounds: 1, propsOnly: true, tk: 1.35,
      desc: "No guns. Throw the room at everyone.",
    },
    ltm: {
      id: "ltm", name: "LOW GRAVITY", short: "LTM", teams: true,
      respawn: 4, target: 12, rounds: 2, gravity: 0.55, speed: 1.08,
      desc: "Rotating modifier: low gravity, faster feet.",
    },
    training: {
      id: "training", name: "TRAINING", short: "TRN", teams: true,
      respawn: 1.4, target: 0, rounds: 1, dummies: true,
      desc: "Static targets, instant respawns, no score.",
    },
    br: {
      id: "br", name: "BATTLE ROYALE", short: "BR", teams: false,
      respawn: Infinity, target: 5, rounds: 1, zone: { start: 46, end: 9, rate: 0.5 }, scavenger: 60,
      desc: "No respawns. The ring closes. The first minute is props only.",
    },
  };

  // Wired modes first; CTF and Extraction ship as rules only for now.
  const ORDER = ["tdm", "ffa", "gunGame", "shatter", "ranked", "ltm", "training", "br", "ctf", "extraction"];

  function rulesOf(id) {
    return MODES[id] || MODES.tdm;
  }

  // A session is per-match mode state; the battle owns the fighters.
  function createSession(id) {
    const rules = rulesOf(id);
    const s = {
      id: rules.id,
      rules,
      score: [0, 0],
      playerScore: 0,
      round: 1,
      gunIndex: 0,
      gun: rules.ladder ? rules.ladder[0] : null,
      over: false,
      winner: null,
      zone: rules.zone ? rules.zone.start : null,
      zoneTick: 0,
      flags: rules.flags ? [{ team: 0, carrier: null }, { team: 1, carrier: null }] : null,
      objective: rules.objective ? { holder: null, hold: 0 } : null,
    };

    function scoreTeam(team, n) {
      if (rules.dummies || s.over) return { score: s.score[team], done: false };
      s.score[team] = (s.score[team] || 0) + n;
      let done = false;
      if (rules.target > 0 && s.score[team] >= rules.target) {
        s.over = true;
        s.winner = team;
        done = true;
      }
      return { score: s.score[team], done };
    }

    // Move the ladder on when the current rung is cleared. Separate from the
    // score, so a prop kill that already scored does not score twice.
    function advance(weapon) {
      if (!rules.ladder) return { gun: s.gun, upgraded: false, index: s.gunIndex };
      const idx = rules.ladder.indexOf(weapon);
      if (idx < 0 || idx !== s.gunIndex || s.gunIndex >= rules.ladder.length - 1) {
        return { gun: s.gun, upgraded: false, index: s.gunIndex };
      }
      s.gunIndex += 1;
      s.gun = rules.ladder[s.gunIndex];
      return { gun: s.gun, upgraded: true, index: s.gunIndex };
    }

    // A player elimination: also drives the gun-game ladder.
    function playerKill(weapon) {
      if (rules.dummies || s.over) return { gun: s.gun, upgraded: false };
      s.playerScore += 1;
      const up = advance(weapon);
      scoreTeam(0, 1);
      return { gun: up.gun, upgraded: up.upgraded, index: up.index };
    }

    // Called every frame by the battle loop. Returns effects it must apply.
    function tick(dt, alive) {
      const out = { zone: null, zoneDamage: 0, over: s.over, winner: s.winner, objective: null };
      if (rules.zone) {
        s.zoneTick += dt;
        const next = Math.max(rules.zone.end, s.zone - rules.zone.rate * dt);
        s.zone = next;
        out.zone = next;
        // Outside the ring: chip damage, scaled as the ring tightens.
        if (alive && alive.radius != null && alive.radius > next) out.zoneDamage = 2.4 + (rules.zone.start - next) * 0.12;
      }
      if (rules.objective) {
        s.objective.hold = s.objective.holder == null ? 0 : s.objective.hold + dt;
        out.objective = { holder: s.objective.holder, hold: s.objective.hold };
        if (s.objective.hold >= 30) {
          scoreTeam(s.objective.holder, 1);
          s.objective.holder = null;
          s.objective.hold = 0;
          out.objective = { holder: null, hold: 0 };
          out.banked = true;
          out.over = s.over;
          out.winner = s.winner;
        }
      }
      return out;
    }

    function capture(team) {
      if (!rules.flags) return { score: s.score[team] };
      return scoreTeam(team, 1);
    }

    function setObjectiveHolder(team) {
      if (!rules.objective) return;
      if (s.objective.holder !== team) {
        s.objective.holder = team;
        s.objective.hold = 0;
      }
    }

    function lastStanding(team) {
      if (!rules.respawn || rules.respawn !== Infinity) return;
      s.over = true;
      s.winner = team;
    }

    return {
      id: rules.id,
      rules,
      state: () => JSON.parse(JSON.stringify(s)),
      playerKill, advance, scoreTeam, tick, capture, setObjectiveHolder, lastStanding,
      gun: () => s.gun,
      score: () => s.score.slice(),
    };
  }

  // Rating: wins pay, eliminations pay a little, deaths cost a little.
  function rankedDelta(win, kills, deaths) {
    const base = win ? 24 : -18;
    const swing = Math.round((kills || 0) * 0.6 - (deaths || 0) * 0.35);
    return Math.max(-40, Math.min(40, base + swing));
  }

  function rankFor(points) {
    const tiers = [
      [0, "BRONZE"], [150, "SILVER"], [400, "GOLD"], [800, "PLATINUM"], [1300, "DIAMOND"], [2000, "SHATTERED"],
    ];
    let out = tiers[0][1];
    for (const [at, name] of tiers) if (points >= at) out = name;
    return out;
  }

  window.SP_MODES = MODES;
  window.SP_MODE_ORDER = ORDER;
  window.createModeSession = createSession;
  window.rankedDelta = rankedDelta;
  window.rankFor = rankFor;
})();
