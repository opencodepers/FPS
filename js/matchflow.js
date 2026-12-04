// Match flow: the shape of a match around the fight itself. Warmup, a counted
// deployment, live play, a round beat, the series card and a rematch. It owns
// timing and presentation text only; js/battle.js still owns the fighters.
//
// Plain logic with an injected clock, so tools/test-systems.cjs can run a whole
// match in a few milliseconds.
(() => {
  "use strict";

  const PHASES = ["lobby", "warmup", "countdown", "live", "roundEnd", "seriesEnd"];

  const DEFAULTS = {
    warmup: 8,        // free-fire before the first round, no score
    countdown: 3,     // seconds of DEPLOY / 3-2-1
    roundEnd: 3.2,    // the beat between rounds
    rematch: 4,       // rematch card stays up for this long if untouched
    spawns: 3,        // selectable spawn zones
  };

  function create(opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    let phase = "lobby";
    let timer = 0;
    let spawn = 0;
    let round = 1;
    let win = null;
    let series = null;

    const emit = typeof o.onPhase === "function" ? o.onPhase : () => {};

    function set(next) {
      if (phase === next) return;
      phase = next;
      emit({ phase, round, spawn, win });
    }

    // Deploy from the lobby. A warmup is only offered before the first round of a
    // session; later rounds get the countdown alone.
    function deploy(spawnIndex) {
      if (spawnIndex != null) spawn = Math.max(0, Math.min(o.spawns - 1, Math.round(spawnIndex)));
      round = 1;
      win = null;
      series = null;
      timer = round === 1 ? o.warmup : 0;
      if (o.warmup > 0) set("warmup");
      else { timer = o.countdown; set("countdown"); }
      return state();
    }

    function beginCountdown() {
      timer = o.countdown;
      set("countdown");
      return state();
    }

    function tick(dt) {
      const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
      if (phase === "warmup" || phase === "countdown" || phase === "roundEnd") {
        timer = Math.max(0, timer - step);
        if (timer <= 0) {
          if (phase === "warmup") beginCountdown();
          else if (phase === "roundEnd") beginCountdown();
          else if (phase === "countdown") set("live");
        }
      }
      return state();
    }

    // js/battle.js asks this before it starts a round: a round may only start
    // once the flow is live, which is what holds the spawns shut through warmup.
    const canStart = () => phase === "live";

    function endRound(winnerTeam) {
      win = winnerTeam;
      timer = o.roundEnd;
      set("roundEnd");
      return state();
    }

    // The series is over: freeze on the card. `won` is from the player's side.
    function endSeries(won, detail) {
      series = Object.assign({ won: !!won }, detail || {});
      timer = 0;
      set("seriesEnd");
      return state();
    }

    function rematch() {
      round = 1;
      win = null;
      series = null;
      timer = o.countdown;
      set("countdown");
      return state();
    }

    function reset() {
      phase = "lobby";
      timer = 0;
      round = 1;
      win = null;
      series = null;
      return state();
    }

    function nextRound() {
      round += 1;
      timer = o.countdown;
      set("countdown");
      return state();
    }

    function state() {
      return {
        phase,
        round,
        spawn,
        win,
        series,
        timer: +timer.toFixed(2),
        // Counts down 3, 2, 1 for the HUD; 0 while live.
        countdown: phase === "countdown" ? Math.max(1, Math.ceil(timer)) : 0,
        warmup: phase === "warmup" ? Math.max(0, Math.ceil(timer)) : 0,
        canScore: phase === "live",
        live: phase === "live",
      };
    }

    // Presentation copy lives here so the HUD, the end card and the tests all
    // say the same thing.
    function presentation() {
      if (phase === "warmup") return { tag: "WARMUP", title: "FREE FIRE", note: "NO SCORE UNTIL DEPLOY" };
      if (phase === "countdown") return { tag: "DEPLOY", title: String(Math.max(1, Math.ceil(timer))), note: "SPAWN " + (spawn + 1) };
      if (phase === "live") return { tag: "LIVE", title: "", note: "" };
      if (phase === "roundEnd") return { tag: "ROUND", title: win === 0 ? "TEAM A" : win === 1 ? "TEAM B" : "DRAW", note: "NEXT ROUND IN " + Math.ceil(timer) };
      if (phase === "seriesEnd") return {
        tag: series && series.mode ? String(series.mode).toUpperCase() : "SERIES",
        title: series && series.won ? "VICTORY" : "DEFEAT",
        note: series && series.note ? series.note : "",
      };
      return { tag: "LOBBY", title: "", note: "" };
    }

    return {
      deploy, tick, canStart, endRound, endSeries, rematch, reset, nextRound,
      state, presentation,
      phase: () => phase,
      round: () => round,
      spawn: () => spawn,
      selectSpawn: (i) => { spawn = Math.max(0, Math.min(o.spawns - 1, Math.round(i) || 0)); return spawn; },
      PHASES: PHASES.slice(),
    };
  }

  // A spawn picker's read model: three zones with the reasons a player would
  // pick each one. The battle reads spawn() to offset its team spawn points.
  const SPAWN_ZONES = [
    { id: 0, name: "FORWARD", blurb: "Close to the objective. First contact." },
    { id: 1, name: "CENTER", blurb: "Balanced. Cover on both sides." },
    { id: 2, name: "REAR", blurb: "Safe start. Longer rotation." },
  ];

  window.createMatchFlow = create;
  window.SP_MATCH_PHASES = PHASES;
  window.SP_SPAWN_ZONES = SPAWN_ZONES;
})();
