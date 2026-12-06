// First-run tutorial: a short briefing over the menu, a live practice drill
// that checks the player's real bindings, then a match coach that completes as
// each verb is actually used. Persisted per profile.
//
// Pure DOM. Nothing pauses or owns the game loop, and every key shown comes
// from js/keybinds.js so a remapped player is taught their own controls.
(() => {
  "use strict";

  const KEY = window.SPProfile && window.SPProfile.key
    ? window.SPProfile.key("shatter.tutorial.v1")
    : "shatter.tutorial.v1";

  const read = () => {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return { seen: false, coach: false };
      const s = JSON.parse(raw);
      return { seen: !!s.seen, coach: !!s.coach, drillBest: Number(s.drillBest) || 0 };
    } catch (e) { return { seen: false, coach: false }; }
  };
  const write = (s) => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
  };

  let saved = read();

  // Live binding label, with the shipped default only as a fallback.
  function key(action, fallback) {
    const kb = window.__keys;
    if (!kb || !kb.codes) return fallback;
    const code = kb.codes(action)[0];
    return code ? kb.label(code) : fallback;
  }

  function matches(action, e) {
    const kb = window.__keys;
    if (kb && kb.matches) return kb.matches(action, e);
    const def = { forward: "KeyW", fire: "Mouse0", grab: "KeyR", interact: "KeyE" }[action];
    return e.code === def || (action === "fire" && e.button === 0);
  }

  function style() {
    if (document.getElementById("tut-css")) return;
    const s = document.createElement("style");
    s.id = "tut-css";
    s.textContent = `
      #tut-btn { position:fixed; left:18px; bottom:18px; z-index:30;
        padding:10px 16px; clip-path:var(--cut-in); border:1px solid var(--line);
        background:rgba(37,24,69,.9); color:var(--sun); font:800 12px var(--body);
        letter-spacing:.18em; cursor:pointer; display:none; }
      #tut-btn.on { display:block; }
      body.sp-playing #tut-btn, body.sp-gated #tut-btn { display:none !important; }
      #tut { position:fixed; inset:0; z-index:80; display:none; place-items:center;
        background:rgba(12,7,24,.82); backdrop-filter:blur(4px); }
      #tut.on { display:grid; }
      .tut-card { width:min(560px,calc(100vw - 36px)); max-height:calc(100vh - 40px);
        overflow:auto; padding:26px 26px 20px; background:#251845;
        border:1px solid var(--line); clip-path:var(--cut-in);
        box-shadow:0 30px 80px rgba(0,0,0,.55); }
      .tut-kicker { color:var(--sun); font:800 12px var(--body); letter-spacing:.26em; }
      .tut-card h2 { margin:8px 0 10px; font:900 30px/1 var(--display);
        letter-spacing:.1em; color:var(--petal); }
      .tut-card p { margin:0 0 14px; color:var(--daisy); font:600 12px/1.6 var(--body); }
      .tut-body b { color:var(--sun); }
      .tut-keys { display:flex; flex-wrap:wrap; gap:7px; margin:10px 0 16px; }
      .tut-keys kbd { padding:5px 8px; border:1px solid var(--line); border-bottom-width:2px;
        background:rgba(255,255,255,.05); color:var(--petal);
        font:800 12px var(--body); letter-spacing:.12em; }
      .tut-keys span { align-self:center; color:var(--mute); font:600 12px var(--body);
        letter-spacing:.06em; }
      .tut-dots { display:flex; gap:6px; margin:4px 0 18px; }
      .tut-dots i { width:18px; height:3px; background:rgba(255,255,255,.16); }
      .tut-dots i.on { background:var(--sun); box-shadow:0 0 8px rgba(255,210,122,.6); }
      .tut-row { display:flex; gap:8px; }
      .tut-card button { padding:11px 16px; border:1px solid var(--line);
        background:var(--violet); color:#1a1030; font:800 12px var(--body);
        letter-spacing:.18em; cursor:pointer; clip-path:var(--cut-in); }
      .tut-card button.ghost { background:transparent; color:var(--mute); }
      .tut-card button[disabled] { opacity:.35; cursor:default; }
      .tut-row .grow { flex:1; }
      .tut-check { display:flex; align-items:center; gap:7px; margin-top:14px;
        color:var(--mute); font:600 12px var(--body); letter-spacing:.1em; cursor:pointer; }
      .tut-check input { accent-color:var(--sun); }
      #tut-practice { display:none; }
      #tut-practice.on { display:block; }
      #tut-practice ol { list-style:none; margin:12px 0 18px; padding:0; }
      #tut-practice li { display:flex; justify-content:space-between; gap:12px;
        padding:9px 0; border-bottom:1px solid rgba(255,255,255,.08);
        color:var(--mute); font:700 12px/1.5 var(--body); letter-spacing:.08em; }
      #tut-practice li.cur { color:var(--petal); }
      #tut-practice li.done { color:var(--ok); }
      #tut-practice li b { color:inherit; }
      #tut-practice li em { font-style:normal; color:var(--mute); }
      #tut-practice .tut-practice-actions { display:flex; gap:8px; }
      #tut-practice .tut-practice-actions .grow { flex:1; }
      #tut-result { display:none; margin:0 0 16px; padding:14px;
        border:1px solid var(--line); background:rgba(255,255,255,.04); }
      #tut-result.on { display:block; }
      #tut-result .tr-grade { font:900 26px/1 var(--display); letter-spacing:.12em;
        color:var(--sun); }
      #tut-result .tr-acc { float:right; font:800 20px var(--body); color:var(--petal); }
      #tut-result .tr-rows { display:grid; grid-template-columns:1fr 1fr; gap:4px 14px;
        margin-top:10px; color:var(--mute); font:700 12px var(--body); letter-spacing:.1em; }
      #tut-result .tr-rows b { color:var(--daisy); float:right; }

      #tut-coach { position:fixed; left:50%; bottom:112px; transform:translateX(-50%);
        z-index:40; display:none; min-width:230px; padding:10px 14px;
        background:rgba(20,12,38,.92); border:1px solid var(--line);
        clip-path:var(--cut-in); pointer-events:none; }
      #tut-coach.on { display:block; }
      #tut-coach b { display:block; color:var(--sun); font:800 12px var(--body);
        letter-spacing:.18em; }
      #tut-coach span { display:block; margin-top:4px; color:var(--daisy);
        font:600 12px/1.45 var(--body); letter-spacing:.06em; }
      #tut-coach i { display:block; margin-top:7px; height:2px;
        background:rgba(255,255,255,.12); }
      #tut-coach i u { display:block; height:100%; width:0; background:var(--sun);
        transition:width .2s; }
    `;
    document.head.appendChild(s);
  }

  const STEPS = [
    {
      kicker: "01 · THE JOB",
      title: "TAKE THE RANGE",
      body: () => "Every mechanic lives on this one range: break props, crack shields, sling shards and practise at your own pace.",
      keys: () => [],
    },
    {
      kicker: "02 · MOVE",
      title: "STAY MOVING",
      body: () => "Sprint to close distance, slide under fire, and jump to break a line. A still player is an easy target.",
      keys: () => [
        [key("forward", "W"), key("left", "A"), key("back", "S"), key("right", "D")].join(" "),
        key("sprint", "SHIFT") + " SPRINT", key("slide", "CTRL") + " SLIDE", key("jump", "SPACE") + " JUMP",
      ],
    },
    {
      kicker: "03 · FIGHT",
      title: "GUNS FIRST",
      body: () => "Fire with <b>" + key("fire", "LMB") + "</b>, aim with <b>" + key("ads", "RMB") +
        "</b>, reload with <b>" + key("reload", "Y") + "</b>. Switch weapons with <b>" +
        key("slot1", "1") + "–" + key("slot4", "4") + "</b>.",
      keys: () => [key("fire", "LMB") + " FIRE", key("ads", "RMB") + " AIM",
        key("reload", "Y") + " RELOAD", [key("slot1", "1"), key("slot2", "2"),
          key("slot3", "3"), key("slot4", "4")].join(" ") + " SWAP"],
    },
    {
      kicker: "04 · TELEKINESIS",
      title: "THE ROOM IS AMMO",
      body: () => "Look at a prop and hold <b>" + key("grab", "R") +
        "</b> to lift it. Keep holding to charge, release to throw. Release near full charge for a <b>PERFECT THROW</b>. <b>" +
        key("interact", "E") + "</b> drops it; with nothing targeted, <b>" + key("grab", "R") +
        "</b> recalls your last throw or pulls you to a prop in flight.",
      keys: () => [key("grab", "R") + " LIFT / THROW", key("interact", "E") + " DROP", "WHEEL CYCLE TARGET"],
    },
    {
      kicker: "05 · MOVEMENT TECH",
      title: "FLY WITH THE JUNK",
      body: () => "Drop a prop while airborne (<b>" + key("interact", "E") +
        "</b>) to plant a platform. Land on it and jump for a higher <b>SKYSTEP</b>. Look down with a charged prop and release to <b>SLAM</b>; the blast launches you if you are close.",
      keys: () => ["AIR + " + key("interact", "E") + " PLATFORM", "JUMP OFF IT", "LOOK DOWN + THROW"],
    },
  ];

  const PRACTICE = [
    { id: "move", label: "MOVE", type: "down", action: "forward", hint: () => "Press " + key("forward", "W") },
    { id: "fire", label: "FIRE", type: "down", action: "fire",
      hint: () => (/^MOUSE/i.test(key("fire", "LMB")) ? "Click " : "Press ") + key("fire", "LMB") },
    { id: "grab", label: "CHARGE", type: "hold", action: "grab", hold: 450,
      hint: () => "Hold " + key("grab", "R") + " for half a second, then release" },
    { id: "drop", label: "DROP", type: "down", action: "interact", hint: () => "Press " + key("interact", "E") },
  ];

  function buildModal() {
    const root = document.createElement("div");
    root.id = "tut";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.innerHTML =
      '<div class="tut-card">' +
      '<div class="tut-kicker" id="tut-kicker"></div>' +
      '<h2 id="tut-title"></h2>' +
      '<div id="tut-brief">' +
      '<p class="tut-body" id="tut-body"></p>' +
      '<div class="tut-keys" id="tut-keys"></div>' +
      '<div class="tut-dots" id="tut-dots"></div>' +
      '</div>' +
      '<div id="tut-practice">' +
      '<p class="tut-body">Use your own bindings. Each line checks off when you really do it.</p>' +
      '<ol id="tut-drill"></ol>' +
      '<div id="tut-result"></div>' +
      '<div class="tut-practice-actions">' +
      '<button type="button" class="ghost" id="tut-practice-skip">SKIP</button>' +
      '<button type="button" class="ghost" id="tut-practice-retry" style="display:none">RETRY</button>' +
      '<span class="grow"></span>' +
      '<button type="button" id="tut-practice-done" disabled>DEPLOY</button>' +
      '</div>' +
      '</div>' +
      '<div class="tut-row" id="tut-nav">' +
      '<button type="button" class="ghost" id="tut-back">BACK</button>' +
      '<span class="grow"></span>' +
      '<button type="button" class="ghost" id="tut-skip">SKIP</button>' +
      '<button type="button" id="tut-next">NEXT</button>' +
      '</div>' +
      '<label class="tut-check" id="tut-again-row"><input type="checkbox" id="tut-again" checked> DON\'T SHOW THIS AGAIN</label>' +
      '</div>';
    document.body.appendChild(root);
    return root;
  }

  function create() {
    style();
    const btn = document.createElement("button");
    btn.id = "tut-btn";
    btn.type = "button";
    btn.textContent = "HOW TO PLAY";
    // Park it in the lobby's bottom bar when that bar exists, so the tutorial
    // entry point never floats over the new bottom bar.
    (document.getElementById("sp-bottom-tools") || document.body).appendChild(btn);
    addEventListener("DOMContentLoaded", () => {
      const tools = document.getElementById("sp-bottom-tools");
      if (tools && btn.parentElement !== tools) tools.appendChild(btn);
    });

    const root = buildModal();
    const kicker = root.querySelector("#tut-kicker");
    const title = root.querySelector("#tut-title");
    const body = root.querySelector("#tut-body");
    const keys = root.querySelector("#tut-keys");
    const dots = root.querySelector("#tut-dots");
    const brief = root.querySelector("#tut-brief");
    const nav = root.querySelector("#tut-nav");
    const practiceEl = root.querySelector("#tut-practice");
    const drill = root.querySelector("#tut-drill");
    const resultEl = root.querySelector("#tut-result");
    const practiceDone = root.querySelector("#tut-practice-done");
    const practiceSkip = root.querySelector("#tut-practice-skip");
    const practiceRetry = root.querySelector("#tut-practice-retry");
    const back = root.querySelector("#tut-back");
    const next = root.querySelector("#tut-next");
    const skip = root.querySelector("#tut-skip");
    const again = root.querySelector("#tut-again");
    const againRow = root.querySelector("#tut-again-row");

    let open = false;
    let mode = "brief";
    let step = 0;
    let drillStep = 0;
    let holdAt = 0;
    let drillStats = null;
    let drillScores = [];
    let drillWrong = 0;

    function paint() {
      const s = STEPS[step];
      kicker.textContent = s.kicker;
      title.textContent = s.title;
      body.innerHTML = s.body();
      const list = s.keys();
      keys.innerHTML = list.map((k) => "<kbd>" + k + "</kbd>").join("") +
        (list.length ? '<span>YOUR BINDINGS</span>' : "");
      dots.innerHTML = STEPS.map((_, i) => '<i class="' + (i === step ? "on" : "") + '"></i>').join("");
      back.disabled = step === 0;
      next.textContent = step === STEPS.length - 1 ? "PRACTICE" : "NEXT";
    }

    function paintDrill() {
      drill.innerHTML = PRACTICE.map((p, i) => {
        const cls = i < drillStep ? "done" : (i === drillStep ? "cur" : "");
        const mark = i < drillStep ? "✓" : (i === drillStep ? "›" : "·");
        const sc = i < drillStep && drillScores[i] != null ? " +" + drillScores[i] : "";
        return '<li class="' + cls + '"><b>' + mark + " " + p.label +
          '</b><em>' + (i === drillStep ? p.hint() : sc) + '</em></li>';
      }).join("");
      practiceDone.disabled = drillStep < PRACTICE.length;
      practiceDone.textContent = drillStep >= PRACTICE.length ? "DEPLOY" : "FINISH THE DRILL";
      practiceRetry.style.display = drillStep >= PRACTICE.length ? "block" : "none";
    }

    function finishDrill() {
      const avg = drillScores.length
        ? Math.round(drillScores.reduce((a, b) => a + b, 0) / drillScores.length)
        : 0;
      const acc = Math.max(0, Math.min(100, Math.round(avg - drillWrong * 4)));
      const grade = acc >= 92 ? "CLEAN" : acc >= 75 ? "SOLID" : acc >= 55 ? "SHAKY" : "RUSTY";
      const best = Math.max(saved.drillBest || 0, acc);
      saved.drillBest = best;
      write(saved);
      const avgMs = drillStats && drillStats.times.length
        ? Math.round(drillStats.times.reduce((a, b) => a + b, 0) / drillStats.times.length)
        : 0;
      resultEl.innerHTML =
        '<div class="tr-grade">' + grade + '<span class="tr-acc">' + acc + '%</span></div>' +
        '<div class="tr-rows">' +
        '<span>AVG RESPONSE<b>' + avgMs + ' ms</b></span>' +
        '<span>MISINPUTS<b>' + drillWrong + '</b></span>' +
        '<span>CHARGE HOLD<b>' + (drillStats ? drillStats.hold : 0) + ' ms</b></span>' +
        '<span>BEST<b>' + best + '%</b></span>' +
        '</div>';
      resultEl.classList.add("on");
      if (window.__audio && window.__audio.confirm) window.__audio.confirm(acc >= 75 ? "crit" : "normal");
      return acc;
    }

    function resetDrill() {
      drillStep = 0;
      holdAt = 0;
      drillScores = [];
      drillWrong = 0;
      drillStats = { at: performance.now(), times: [], hold: 0 };
      resultEl.classList.remove("on");
      resultEl.innerHTML = "";
      paintDrill();
    }

    function startPractice() {
      mode = "practice";
      brief.style.display = "none";
      nav.style.display = "none";
      againRow.style.display = "none";
      practiceEl.classList.add("on");
      kicker.textContent = "06 · PRACTICE";
      title.textContent = "TRY THE CONTROLS";
      resetDrill();
    }

    function start() {
      open = true;
      mode = "brief";
      step = 0;
      practiceEl.classList.remove("on");
      brief.style.display = "";
      nav.style.display = "";
      againRow.style.display = "";
      paint();
      root.classList.add("on");
      if (window.__audio && window.__audio.confirm) window.__audio.confirm("normal");
    }

    function close(seen) {
      open = false;
      root.classList.remove("on");
      if (seen) { saved.seen = true; write(saved); }
    }

    next.addEventListener("click", () => {
      if (step < STEPS.length - 1) { step += 1; paint(); return; }
      startPractice();
    });
    back.addEventListener("click", () => { if (step > 0) { step -= 1; paint(); } });
    skip.addEventListener("click", () => close(again.checked));
    practiceSkip.addEventListener("click", () => close(again.checked));
    practiceRetry.addEventListener("click", () => { resetDrill(); title.textContent = "TRY THE CONTROLS"; });
    practiceDone.addEventListener("click", () => {
      close(again.checked);
      if (drillStep < PRACTICE.length) return;
      // The drill is the tutorial's last page: go straight into a match.
      const startBtn = document.getElementById("sp-start");
      if (startBtn && !startBtn.disabled) startBtn.click();
    });
    btn.addEventListener("click", start);

    function completeDrill(id, holdMs) {
      if (mode !== "practice" || drillStep >= PRACTICE.length) return;
      const p = PRACTICE[drillStep];
      if (p.id !== id) return;
      const ms = drillStats ? performance.now() - drillStats.at : 0;
      let score = 100;
      if (p.type === "hold") {
        if (drillStats) drillStats.hold = Math.round(holdMs || 0);
        // Reward a deliberate charge: close to 650 ms reads as control.
        score = 100 - Math.min(80, Math.round(Math.abs((holdMs || 0) - 650) / 9));
      } else {
        score = 100 - Math.min(80, Math.max(0, Math.round((ms - 1800) / 30)));
      }
      if (drillStats) drillStats.times.push(Math.round(ms));
      drillScores.push(Math.max(0, score));
      drillStep += 1;
      if (drillStats) drillStats.at = performance.now();
      paintDrill();
      if (window.__audio && window.__audio.confirm) window.__audio.confirm("normal");
      if (drillStep >= PRACTICE.length) finishDrill();
    }

    addEventListener("keydown", (e) => {
      if (!open) return;
      if (e.code === "Escape") { close(again.checked); return; }
      if (mode === "practice") {
        const p = PRACTICE[drillStep];
        if (!p) return;
        const hit = matches(p.action, e);
        if (!hit && !e.repeat) drillWrong += 1;
        if (p.type === "down" && hit) { completeDrill(p.id); e.preventDefault(); }
        if (p.type === "hold" && hit && !e.repeat) holdAt = performance.now();
        return;
      }
      if (e.code === "ArrowRight" || e.code === "Enter") { e.preventDefault(); next.click(); }
      if (e.code === "ArrowLeft") { e.preventDefault(); back.click(); }
    });
    addEventListener("keyup", (e) => {
      if (!open || mode !== "practice") return;
      const p = PRACTICE[drillStep];
      if (!p || p.type !== "hold" || !matches(p.action, e)) return;
      if (holdAt && performance.now() - holdAt >= p.hold) completeDrill(p.id, performance.now() - holdAt);
      holdAt = 0;
    });
    addEventListener("mousedown", (e) => {
      if (!open || mode !== "practice") return;
      const p = PRACTICE[drillStep];
      if (!p) return;
      if (p.type === "down" && matches(p.action, e)) completeDrill(p.id);
      else if (p.type === "down") drillWrong += 1;
    });

    // ---- first-match coach ------------------------------------------------
    const COACH = [
      { key: "move", label: "MOVE", text: () => key("forward", "W") + "/" + key("left", "A") + "/" + key("back", "S") + "/" + key("right", "D") + " to move. " + key("sprint", "SHIFT") + " sprint, " + key("slide", "CTRL") + " slide, " + key("jump", "SPACE") + " jump." },
      { key: "fire", label: "FIRE", text: () => key("fire", "LMB") + " fires. " + key("ads", "RMB") + " aims. " + key("reload", "Y") + " reloads." },
      { key: "grab", label: "TELEKINESIS", text: () => "Look at a prop and hold " + key("grab", "R") + " to lift and charge it." },
      { key: "throw", label: "THROW", text: () => "Release " + key("grab", "R") + " to throw. Near full charge is a perfect throw." },
      { key: "drop", label: "SKYSTEP", text: () => "Press " + key("interact", "E") + " while carrying to drop it. Air-drop it under you to land on." },
    ];
    let coach = null;
    let coachStep = 0;
    let coachTimer = 0;
    let coachShown = false;
    const coachDone = {};

    function coachPaint() {
      if (!coach) return;
      const c = COACH[coachStep];
      if (!c) { coachEnd(); return; }
      coach.innerHTML = "<b>" + c.label + " · " + (coachStep + 1) + "/" + COACH.length +
        "</b><span>" + c.text() + "</span><i><u style=\"width:" +
        Math.round((coachStep / COACH.length) * 100) + "%\"></u></i>";
      coach.classList.add("on");
      clearTimeout(coachTimer);
      coachTimer = setTimeout(() => { if (coach) { coachStep += 1; coachPaint(); } }, 12000);
    }

    function coachStart() {
      if (coachShown || saved.coach) return;
      coachShown = true;
      coach = document.createElement("div");
      coach.id = "tut-coach";
      coach.setAttribute("aria-live", "polite");
      document.body.appendChild(coach);
      coachStep = 0;
      coachDone.move = false;
      coachPaint();
    }

    function coachAdvance(action) {
      if (!coach) return;
      const cur = COACH[coachStep];
      if (!cur) { coachEnd(); return; }
      if (cur.key === action) coachDone[action] = true;
      if (coachDone[cur.key]) {
        coachStep += 1;
        if (coachStep >= COACH.length) coachEnd();
        else coachPaint();
      }
    }

    function coachEnd() {
      if (!coach) return;
      clearTimeout(coachTimer);
      coach.classList.remove("on");
      coach.remove();
      coach = null;
      saved.coach = true;
      write(saved);
    }

    addEventListener("keydown", (e) => {
      if (!coach) return;
      if (["forward", "back", "left", "right", "jump"].some((a) => matches(a, e))) coachAdvance("move");
      if (matches("grab", e) && !e.repeat) coachAdvance("grab");
      if (matches("interact", e)) coachAdvance("drop");
    });
    addEventListener("keyup", (e) => {
      if (coach && matches("grab", e)) coachAdvance("throw");
    });
    addEventListener("mousedown", (e) => {
      if (coach && matches("fire", e)) coachAdvance("fire");
    });

    // ---- lifecycle -------------------------------------------------------
    const syncBtn = () => {
      const playing = document.body.classList.contains("sp-playing");
      const gated = document.body.classList.contains("sp-gated");
      btn.classList.toggle("on", !playing && !gated);
      if (playing && open) close(false);
    };

    let autoShown = false;
    setInterval(() => {
      syncBtn();
      const playing = !!window.__spGameStarted;
      if (playing) {
        coachStart();
        return;
      }
      if (autoShown || saved.seen) return;
      if (document.body.classList.contains("sp-gated")) return;
      autoShown = true;
      setTimeout(() => { if (!open && !window.__spGameStarted) start(); }, 900);
    }, 700);
    syncBtn();

    return {
      open: start,
      close,
      state: () => ({ open, mode, step, drill: drillStep, drillScores: drillScores.slice(),
        drillWrong, coach: coachStep, coachShown, saved: Object.assign({}, saved) }),
      reset() { saved = { seen: false, coach: false, drillBest: 0 }; write(saved); },
    };
  }

  window.__tutorial = create();
})();
