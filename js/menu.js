(() => {
  "use strict";
  const loading = document.getElementById("sp-loading");
  const lobby = document.getElementById("sp-lobby");
  const pause = document.getElementById("sp-pause");
  const start = document.getElementById("sp-start");
  const status = document.getElementById("sp-load-status");
  const percent = document.getElementById("sp-load-percent");
  const fill = document.getElementById("sp-load-fill");
  const canvas = document.getElementById("renderCanvas");
  let ready = false;

  window.__spGameStarted = false;
  window.__spCore = "aegis";

  // ---- Shield core pick -----------------------------------------------------
  // Each card is tinted with its core colour and the stat block reads straight
  // from js/shields.js, so the lobby never quotes a number the match does not use.
  const cores = document.getElementById("sp-cores");
  const stats = {
    shield: document.getElementById("sp-stat-shield"),
    rebuild: document.getElementById("sp-stat-rebuild"),
    shards: document.getElementById("sp-stat-shards"),
    damage: document.getElementById("sp-stat-dmg"),
  };

  function paintCore(button) {
    const table = window.Shards && window.Shards.CORES;
    const core = table && table[button.dataset.core];
    window.__spCore = button.dataset.core;
    cores.querySelectorAll("[data-core]").forEach((el) => {
      el.classList.toggle("is-active", el === button);
    });
    const readout = document.getElementById("sp-core-readout");
    if (readout) readout.textContent = button.querySelector("b").textContent;
    const blurb = document.getElementById("sp-core-blurb");
    if (blurb && button.dataset.blurb) blurb.textContent = button.dataset.blurb;
    if (!core) return;
    if (stats.shield) stats.shield.textContent = String(core.capacity);
    if (stats.rebuild) stats.rebuild.textContent = core.regen === false ? "LEECH" : core.rate + "/s";
    if (stats.shards) stats.shards.textContent = core.siphonHalf ? "1 + 1" : String(core.shots);
    if (stats.damage) {
      stats.damage.textContent = String(Math.round(window.Shards.SHARD_BASE * core.power));
    }
  }

  if (cores) {
    const table = window.Shards && window.Shards.CORES;
    cores.querySelectorAll("[data-core]").forEach((button) => {
      const core = table && table[button.dataset.core];
      if (core) button.style.setProperty("--tint", core.color);
    });
    cores.addEventListener("click", (e) => {
      const button = e.target.closest("[data-core]");
      if (button) paintCore(button);
    });
    const active = cores.querySelector(".sp-core.is-active") || cores.querySelector("[data-core]");
    if (active) paintCore(active);
  }

  // ---- Pages ----------------------------------------------------------------
  function showPage(name) {
    document.querySelectorAll(".sp-page").forEach(el => {
      el.classList.toggle("is-active", el.dataset.page === name);
    });
    document.querySelectorAll(".sp-nav [data-tab]").forEach(el => {
      el.classList.toggle("is-active", el.dataset.tab === name);
    });
  }

  function showLobby() {
    window.__spGameStarted = false;
    document.body.classList.remove("sp-playing");
    document.exitPointerLock?.();
    pause.hidden = true;
    lobby.hidden = false;
    showPage("play");
  }

  function beginGame() {
    if (!ready) return;
    window.__spGameStarted = true;
    document.body.classList.add("sp-playing");
    lobby.hidden = true;
    pause.hidden = true;
    canvas.focus?.();
    if (canvas.requestPointerLock) canvas.requestPointerLock();
  }

  document.querySelectorAll(".sp-nav [data-tab]").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.tab));
  });
  document.getElementById("sp-quests")?.addEventListener("click", () => showPage("quests"));
  document.querySelectorAll(".sp-back").forEach(button => button.addEventListener("click", () => showPage("play")));
  start.addEventListener("click", beginGame);
  document.getElementById("sp-resume").addEventListener("click", () => {
    pause.hidden = true;
    if (canvas.requestPointerLock) canvas.requestPointerLock();
  });
  document.getElementById("sp-main-menu").addEventListener("click", showLobby);

  document.addEventListener("pointerlockchange", () => {
    if (!window.__spGameStarted) return;
    pause.hidden = document.pointerLockElement === canvas;
  });

  // ---- Loading --------------------------------------------------------------
  function setReady() {
    if (ready || !window.__spReady) return;
    ready = true;
    status.textContent = "GAME READY";
    percent.textContent = "100%";
    fill.style.width = "100%";
    start.disabled = false;
    start.textContent = "PLAY!";
    setTimeout(() => {
      loading.classList.add("is-gone");
      setTimeout(() => { loading.hidden = true; }, 550);
      lobby.hidden = false;
    }, 300);
  }

  let fakeProgress = 4;
  const progressTimer = setInterval(() => {
    if (ready) { clearInterval(progressTimer); return; }
    fakeProgress = Math.min(88, fakeProgress + Math.random() * 5);
    fill.style.width = fakeProgress + "%";
    percent.textContent = Math.floor(fakeProgress) + "%";
    if (fakeProgress > 30) status.textContent = "LOADING OPERATOR";
    if (fakeProgress > 65) status.textContent = "PREPARING ARENA";
    setReady();
  }, 180);
  const readyTimer = setInterval(() => {
    setReady();
    if (ready) clearInterval(readyTimer);
  }, 100);
  setReady();
})();
