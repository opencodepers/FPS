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
  const roomsEl = document.getElementById("sp-rooms");
  const roomNote = document.getElementById("sp-room-note");
  let ready = false;
  let selectedRoom = "main";

  window.__spGameStarted = false;
  window.__spCore = "aegis";
  window.__spRoom = null;

  // ---- Server list ----------------------------------------------------------
  // Read from the relay itself (GET /rooms), which never lists a full room. The
  // rows are built with textContent, so a hostile room name is just text.
  function setNote(label, value) {
    if (!roomNote) return;
    roomNote.textContent = label;
    const b = document.createElement("b");
    b.textContent = value;
    roomNote.append(b);
  }

  function paintRooms(list) {
    if (!roomsEl) return;
    if (!Array.isArray(list)) {
      roomsEl.hidden = true;
      setNote("SERVERS ", "OFFLINE · SOLO");
      return;
    }
    const codes = list.map((r) => r.code);
    if (!codes.includes(selectedRoom)) selectedRoom = codes[0] || "main";
    window.__spRoom = selectedRoom;

    roomsEl.hidden = false;
    roomsEl.replaceChildren();
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "sp-room is-empty";
      empty.textContent = "NO OPEN SERVERS — PLAY STARTS ONE";
      roomsEl.append(empty);
    }
    for (const room of list) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "sp-room" + (room.code === selectedRoom ? " is-active" : "");
      const name = document.createElement("b");
      name.textContent = String(room.code).toUpperCase();
      const count = document.createElement("span");
      count.textContent = room.players + " / " + room.max + (room.rounds ? " · " + room.rounds + " R" : "");
      row.append(name, count);
      row.addEventListener("click", () => {
        selectedRoom = room.code;
        paintRooms(list);
      });
      roomsEl.append(row);
    }
    setNote("PLAYING ON ", selectedRoom.toUpperCase());
  }

  function refreshRooms() {
    if (location.protocol === "file:") return;
    const net = window.__net;
    if (!net || !net.list || !net.state || net.state().transport !== "supabase") {
      paintRooms(null);
      return;
    }
    paintRooms(net.list());
  }
  refreshRooms();
  setInterval(() => { if (!lobby.hidden) refreshRooms(); }, 3000);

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
    refreshRooms();
  }

  function beginGame(mode) {
    if (!ready) return;
    // Duel: one opponent, no bots, 3-2-1 handled by js/net.js. Otherwise join the
    // server picked in the lobby list and let bots fill the spare seats.
    if (window.__net && window.__net.join) {
      if (mode === "duel") window.__net.join("duel", "duel");
      else window.__net.join(window.__spRoom || selectedRoom, "arena", { rounds: window.__spRounds || 0 });
    }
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
  start.addEventListener("click", () => beginGame());
  document.getElementById("sp-duel")?.addEventListener("click", () => beginGame("duel"));

  // Custom room: the name is the channel, the rounds ride along in presence so
  // everyone who joins plays the host's target score.
  document.getElementById("sp-create")?.addEventListener("click", () => {
    const nameEl = document.getElementById("sp-room-name");
    const roundsEl = document.getElementById("sp-rounds");
    const code = String((nameEl && nameEl.value) || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 12) || "main";
    const n = Math.max(1, Math.min(99, Math.round(Number(roundsEl && roundsEl.value) || 15)));
    window.__spRoom = code;
    window.__spRounds = n;
    beginGame();
  });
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
    const duel = document.getElementById("sp-duel");
    if (duel) duel.disabled = false;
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
