// Lobby gallery: a small timing minigame for the menu, so telekinesis has
// something to do while a match is being found. Five throws at a moving power
// meter; the closer the stop sits to the middle, the more the throw scores.
// Pure DOM, no Babylon. Best score lives in js/tk-stats.js.
(() => {
  "use strict";

  const THROWS = 5;
  const BEST_KEY = "shatter.tk.gallery.v1";

  function best() {
    const tk = window.__tkStats;
    if (tk && tk.line) return Number(tk.line().galleryBest) || 0;
    try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { return 0; }
  }

  function saveBest(score) {
    const tk = window.__tkStats;
    if (tk && tk.record) { tk.record("gallery", { score }); return; }
    try { localStorage.setItem(BEST_KEY, String(score)); } catch (e) { /* storage off */ }
  }

  function style() {
    if (document.getElementById("tk-gallery-css")) return;
    const s = document.createElement("style");
    s.id = "tk-gallery-css";
    s.textContent = `
      #tk-gallery-btn { position:fixed; right:18px; bottom:18px; z-index:30;
        padding:10px 16px; clip-path:var(--cut-in); border:1px solid var(--line);
        background:rgba(37,24,69,.9); color:var(--sun); font:800 12px var(--body);
        letter-spacing:.18em; cursor:pointer; display:none; }
      #tk-gallery-btn.on { display:block; }
      body.sp-playing #tk-gallery-btn, body.sp-gated #tk-gallery-btn { display:none !important; }
      #tk-gallery { position:fixed; inset:0; z-index:60; display:none; place-items:center;
        background:rgba(16,10,30,.72); backdrop-filter:blur(3px); }
      #tk-gallery.on { display:grid; }
      .tkg-panel { width:min(420px,calc(100vw - 40px)); padding:22px 22px 20px;
        background:#251845; border:1px solid var(--line); clip-path:var(--cut-in);
        box-shadow:0 24px 60px rgba(0,0,0,.45); }
      .tkg-panel h2 { margin:0 0 4px; font:900 24px/1 var(--display); letter-spacing:.14em; color:var(--petal); }
      .tkg-panel p { margin:0 0 16px; color:var(--mute); font:600 12px/1.5 var(--body); letter-spacing:.06em; }
      .tkg-meter { position:relative; height:22px; margin:6px 0 18px; background:rgba(255,255,255,.08);
        border:1px solid var(--line); overflow:hidden; }
      .tkg-meter i { position:absolute; top:0; bottom:0; left:50%; width:2px; margin-left:-1px;
        background:var(--ok); box-shadow:0 0 10px var(--ok); }
      .tkg-meter b { position:absolute; top:0; bottom:0; width:3px; background:var(--sun);
        box-shadow:0 0 12px var(--sun); transform:translateX(-50%); }
      .tkg-score { display:flex; justify-content:space-between; gap:12px;
        color:var(--daisy); font:800 12px var(--body); letter-spacing:.14em; }
      .tkg-score em { color:var(--sun); font-style:normal; }
      .tkg-moves { display:grid; grid-template-columns:1fr 1fr; gap:5px 14px;
        margin:14px 0 0; padding-top:12px; border-top:1px solid var(--line); }
      .tkg-moves span { display:flex; justify-content:space-between; gap:8px;
        color:var(--mute); font:700 12px var(--body); letter-spacing:.11em; }
      .tkg-moves b { color:var(--sun); font:800 12px var(--body); letter-spacing:.08em; }
      .tkg-panel button { margin-top:18px; width:100%; padding:11px; border:1px solid var(--line);
        background:var(--violet); color:#1a1030; font:800 12px var(--body); letter-spacing:.18em;
        cursor:pointer; clip-path:var(--cut-in); }
      .tkg-panel button.ghost { background:transparent; color:var(--mute); margin-top:8px; }
    `;
    document.head.appendChild(s);
  }

  function create() {
    style();
    const btn = document.createElement("button");
    btn.id = "tk-gallery-btn";
    btn.type = "button";
    btn.textContent = "TK GALLERY";
    // Same as the tutorial button: sit in the bottom bar, not on top of it.
    (document.getElementById("sp-bottom-tools") || document.body).appendChild(btn);
    addEventListener("DOMContentLoaded", () => {
      const tools = document.getElementById("sp-bottom-tools");
      if (tools && btn.parentElement !== tools) tools.appendChild(btn);
    });

    const root = document.createElement("div");
    root.id = "tk-gallery";
    root.innerHTML = '<div class="tkg-panel"><h2>PROP TOSS</h2>' +
      '<p>Stop the meter in the middle. Five throws. The bar is the arc, the middle is the money.</p>' +
      '<div class="tkg-meter"><i></i><b></b></div>' +
      '<div class="tkg-score"><span>THROW <em>1</em>/' + THROWS + '</span><span>SCORE <em id="tkg-total">0</em></span><span>BEST <em id="tkg-best">0</em></span></div>' +
      '<div class="tkg-moves">' +
      '<span>PERFECT THROW <b id="tkg-perfect">0</b></span>' +
      '<span>SLAM <b id="tkg-slam">0</b></span>' +
      '<span>SKYSTEP <b id="tkg-sky">0</b></span>' +
      '<span>AIR PULL <b id="tkg-air">0</b></span>' +
      '<span>SLAM LAUNCH <b id="tkg-launch">0</b></span>' +
      '<span>BEST CHAIN <b id="tkg-chain">0</b></span>' +
      '</div>' +
      '<button type="button" id="tkg-throw">THROW</button>' +
      '<button type="button" class="ghost" id="tkg-close">CLOSE</button></div>';
    document.body.appendChild(root);

    const meter = root.querySelector(".tkg-meter b");
    const totalEl = root.querySelector("#tkg-total");
    const bestEl = root.querySelector("#tkg-best");
    const throwEl = root.querySelector("#tkg-throw");
    const stepEl = root.querySelector(".tkg-score span");
    let open = false;
    let value = 0;
    let dir = 1;
    let throws = 0;
    let score = 0;
    let raf = 0;
    let last = 0;

    bestEl.textContent = String(best());

    // The gallery doubles as the move log: every TK verb in one place, so a
    // new player can see what the system can do before a match.
    function paintMoves() {
      const tk = window.__tkStats;
      const l = tk && tk.line ? tk.line() : null;
      const put = (id, n) => {
        const el = root.querySelector("#" + id);
        if (el) el.textContent = String(n || 0);
      };
      if (!l) return;
      put("tkg-perfect", l.perfect);
      put("tkg-slam", l.slams);
      put("tkg-sky", l.skysteps);
      put("tkg-air", l.airPulls);
      put("tkg-launch", l.launches);
      put("tkg-chain", l.chainBest);
    }

    function frame(now) {
      if (!open) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      value += dir * dt * 1.15;
      if (value > 1) { value = 1; dir = -1; }
      if (value < 0) { value = 0; dir = 1; }
      meter.style.left = (value * 100) + "%";
      raf = requestAnimationFrame(frame);
    }

    function start() {
      open = true;
      throws = 0;
      score = 0;
      value = 0;
      dir = 1;
      totalEl.textContent = "0";
      throwEl.textContent = "THROW";
      stepEl.innerHTML = "THROW <em>1</em>/" + THROWS;
      bestEl.textContent = String(best());
      paintMoves();
      root.classList.add("on");
      last = 0;
      raf = requestAnimationFrame(frame);
    }

    function close() {
      open = false;
      root.classList.remove("on");
      cancelAnimationFrame(raf);
    }

    function toss() {
      if (!open) return;
      if (throws >= THROWS) { start(); return; }
      const accuracy = 1 - Math.abs(value - 0.5) * 2;
      score += Math.max(0, Math.round(accuracy * 100));
      throws += 1;
      totalEl.textContent = String(score);
      if (throws >= THROWS) {
        saveBest(score);
        bestEl.textContent = String(best());
        stepEl.innerHTML = "DONE \\u00b7 <em>" + score + "</em> PTS";
        throwEl.textContent = "PLAY AGAIN";
        if (window.__audio && window.__audio.confirm) window.__audio.confirm(score >= 300 ? "crit" : "normal");
        return;
      }
      stepEl.innerHTML = "THROW <em>" + (throws + 1) + "</em>/" + THROWS;
      if (window.__audio && window.__audio.impact) window.__audio.impact("wood", null);
    }

    btn.addEventListener("click", start);
    throwEl.addEventListener("click", toss);
    root.querySelector("#tkg-close").addEventListener("click", close);
    addEventListener("keydown", (e) => {
      if (!open) return;
      if (e.code === "Escape") { close(); return; }
      if (e.code === "Space" || e.code === "Enter") { e.preventDefault(); toss(); }
    });

    // The gallery is a menu toy: hide it in a match or behind the sign-in gate.
    function sync() {
      const playing = document.body.classList.contains("sp-playing");
      const gated = document.body.classList.contains("sp-gated");
      btn.classList.toggle("on", !playing && !gated);
      if (playing && open) close();
    }
    setInterval(sync, 700);
    sync();
    return { open: start, close, state: () => ({ open, throws, score }) };
  }

  window.__tkGallery = create();
})();
