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
  let page = "play";

  window.__spGameStarted = false;

  function showPage(name) {
    page = name;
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
    document.querySelectorAll("#hud,#crosshair,#hitmark,#toast,#gunhint,#hint").forEach(el => {
      if (el.id === "hud") el.style.display = "";
    });
    canvas.focus?.();
    if (canvas.requestPointerLock) canvas.requestPointerLock();
  }

  document.querySelectorAll(".sp-nav [data-tab]").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.tab));
  });
  document.getElementById("sp-modes").addEventListener("click", () => showPage("modes"));
  document.querySelectorAll(".sp-back").forEach(button => button.addEventListener("click", () => showPage("play")));
  document.querySelectorAll(".sp-mode").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".sp-mode").forEach(el => el.classList.remove("selected"));
      button.classList.add("selected");
      const label = button.querySelector("b");
      start.textContent = "PLAY " + (label ? label.textContent : button.dataset.mode).toUpperCase();
      showPage("play");
    });
  });
  start.addEventListener("click", beginGame);
  document.getElementById("sp-resume").addEventListener("click", () => {
    pause.hidden = true;
    if (canvas.requestPointerLock) canvas.requestPointerLock();
  });
  document.getElementById("sp-main-menu").addEventListener("click", showLobby);

  document.addEventListener("pointerlockchange", () => {
    if (!window.__spGameStarted) return;
    if (document.pointerLockElement !== canvas) pause.hidden = false;
    else pause.hidden = true;
  });

  function setReady() {
    if (ready || !window.__spReady) return;
    ready = true;
    status.textContent = "GAME READY";
    percent.textContent = "100%";
    fill.style.width = "100%";
    start.disabled = false;
    start.textContent = "DEPLOY / PLAY";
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
