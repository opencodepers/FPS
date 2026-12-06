(() => {
  "use strict";
  const loading = document.getElementById("sp-loading");
  const lobby = document.getElementById("sp-lobby");
  const pause = document.getElementById("sp-pause");
  const start = document.getElementById("sp-start");
  const status = document.getElementById("sp-load-status");
  const percent = document.getElementById("sp-load-percent");
  const fill = document.getElementById("sp-load-fill");
  const stageEl = document.getElementById("sp-load-stage");
  const canvas = document.getElementById("renderCanvas");
  const roomsEl = document.getElementById("sp-rooms");
  const roomNote = document.getElementById("sp-room-note");
  let ready = false;
  let selectedRoom = "main";

  window.__spGameStarted = false;
  window.__spCore = "aegis";
  window.__spRoom = null;

  // The loading brief used to be fixed copy: it said THE FRACTURE whichever map
  // the URL asked for. Fill it from the map this build is loading, plus the mode
  // and core actually in play.
  const MAP_LABEL = { arena: "TEST RANGE" };
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  // One operator name for the lobby, the loading card, the party slot and the
  // net presence. There is no account system, so it lives in localStorage.
  const operatorName = () => {
    try { return (localStorage.getItem("shatter.name") || "PLAYER ONE").slice(0, 14); } catch (e) { return "PLAYER ONE"; }
  };
  // The loading operator card and the lobby account were fixed copy too: they
  // said PLAYER ONE / LEVEL 01 / RECRUIT after any amount of progress.
  function paintIdentity() {
    let line = null;
    try { line = window.__progress && window.__progress.line ? window.__progress.line() : null; } catch (e) { /* storage off */ }
    const level = line ? line.level : 1;
    const title = String((line && line.title) || "Recruit").toUpperCase();
    const name = operatorName();
    setText("sp-account-name", name);
    setText("sp-account-level", "LEVEL " + String(level).padStart(2, "0") + " · " + title);
    setText("sp-party-name", name);
    setText("sp-level-name", name);
    setText("sp-level-num", String(level).padStart(2, "0"));
    const avatar = document.querySelector("#sp-account .sp-avatar");
    if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
    setText("ld-op-badge", String(level).padStart(3, "0"));
    setText("ld-op-name", name);
    setText("ld-op-level", title + " · LEVEL " + String(level).padStart(2, "0"));
  }
  // js/account.js calls this after a sign-in, rename or sign-out so the header,
  // party slot and loading card follow the session.
  window.__spPaintIdentity = paintIdentity;

  function paintBrief() {
    const set = setText;
    const wanted = (/[?&]map=([a-z]+)/.exec(location.search) || [])[1];
    const map = "arena";
    const label = MAP_LABEL[map];
    set("ld-brief-title", label.replace(/\w\S*/g, (w) => w.charAt(0) + w.slice(1).toLowerCase()));
    set("ld-map", label);
    // The lobby's mode chips own the deploy card copy (see paintLobbyMode);
    // the brief only reports what is actually loading.
    const core = window.Shards && window.Shards.CORES && window.Shards.CORES[window.__spCore] ? window.__spCore : "aegis";
    set("ld-core", String(core).toUpperCase());
  }
  paintBrief();
  paintIdentity();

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
    syncLockerCore();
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
    if (window.__showcase && window.__showcase.setPage) window.__showcase.setPage(name);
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
    paintLobbyMode();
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
  // One Play button: the mode chips decide where it goes. Private only opens
  // the room setup, so a stray press can't drop you into an unnamed room.
  start.addEventListener("click", () => {
    if (lobbyMode === "duel") { beginGame("duel"); return; }
    if (lobbyMode === "private") {
      paintLobbyMode();
      refreshRooms();
      document.getElementById("sp-room-name")?.focus();
      return;
    }
    beginGame();
  });
  // Mode selector: TDM and Duel deploy with Play; Private reveals the room list
  // and name/rounds setup, so the lobby keeps a single primary action.
  const modeRow = document.getElementById("sp-modes");
  let lobbyMode = "tdm";
  function paintLobbyMode() {
    if (modeRow) {
      modeRow.querySelectorAll("[data-mode]").forEach((b) => {
        const on = b.dataset.mode === lobbyMode;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", String(on));
      });
    }
    const priv = document.getElementById("sp-private");
    if (priv) priv.hidden = lobbyMode !== "private";
    const name = document.getElementById("sp-mode-name");
    if (name) name.textContent = lobbyMode === "duel" ? "DUEL 1V1" : lobbyMode === "private" ? "PRIVATE ROOM" : "TEAM DEATHMATCH";
    const meta = document.getElementById("sp-deploy-meta");
    if (meta) meta.textContent = lobbyMode === "duel" ? "NO BOTS · SHIELD CORES" : lobbyMode === "private" ? "NAME A ROOM · BEST-OF ROUNDS" : "SOLO · SHIELD CORES";
  }
  modeRow?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-mode]");
    if (!chip) return;
    lobbyMode = chip.dataset.mode;
    paintLobbyMode();
    if (lobbyMode === "private") { refreshRooms(); document.getElementById("sp-room-name")?.focus(); }
  });
  paintLobbyMode();

  // Custom room: the name is the channel, the rounds ride along in presence so
  // everyone who joins plays the host's target score.
  document.getElementById("sp-create")?.addEventListener("click", () => {
    const nameEl = document.getElementById("sp-room-name");
    const roundsEl = document.getElementById("sp-rounds");
    const code = String((nameEl && nameEl.value) || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 12) || "main";
    const n = Math.max(1, Math.min(9, Math.round(Number(roundsEl && roundsEl.value) || 3)));
    window.__spRoom = code;
    window.__spRounds = n;
    beginGame();
  });
  document.getElementById("sp-resume").addEventListener("click", () => {
    pause.hidden = true;
    if (canvas.requestPointerLock) canvas.requestPointerLock();
  });
  document.getElementById("sp-main-menu").addEventListener("click", showLobby);

  // The account chip opens the profile card in the sign-in gate, where the
  // display name can be changed and the session signed out. The old inline
  // prompt is kept only as a fallback if js/account.js did not load.
  document.getElementById("sp-account")?.addEventListener("click", () => {
    if (window.__spAccount && window.__spAccount.open) {
      window.__spAccount.open("profile");
      return;
    }
    const next = window.prompt("OPERATOR NAME", operatorName());
    if (next == null) return;
    const clean = String(next).replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 14);
    if (!clean) return;
    try { localStorage.setItem("shatter.name", clean); } catch (e) { /* storage off */ }
    paintIdentity();
    if (window.__net && window.__net.setName) window.__net.setName(clean);
  });

  document.addEventListener("pointerlockchange", () => {
    if (!window.__spGameStarted) return;
    pause.hidden = document.pointerLockElement === canvas;
  });

  // ---- Toast, locker, store, clocks -------------------------------------------
  const toastEl = document.getElementById("sp-toast");
  let toastTimer = 0;
  function toast(text) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-on"), 2300);
  }

  function setEquipped(item) {
    item.parentElement.querySelectorAll(".it").forEach((el) => {
      el.classList.remove("is-eq");
      const em = el.querySelector("em");
      if (em && !el.classList.contains("is-locked")) em.textContent = "EQUIP";
    });
    item.classList.add("is-eq");
    const em = item.querySelector("em");
    if (em) em.textContent = "EQUIPPED";
  }

  // The locker's core tab mirrors the pick on the play page, tinted from the same table.
  function syncLockerCore() {
    const table = window.Shards && window.Shards.CORES;
    document.querySelectorAll(".it[data-core]").forEach((item) => {
      const core = table && table[item.dataset.core];
      if (core) item.style.setProperty("--tint", core.color);
      if (item.dataset.core === window.__spCore) setEquipped(item);
    });
  }

  document.getElementById("sp-lk-tabs")?.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-lk]");
    if (!tab) return;
    document.querySelectorAll("#sp-lk-tabs button").forEach((b) => b.classList.toggle("is-active", b === tab));
    document.querySelectorAll(".sp-items[data-lk]").forEach((g) => g.classList.toggle("is-active", g.dataset.lk === tab.dataset.lk));
  });
  document.querySelectorAll(".sp-items .it").forEach((item) => {
    item.addEventListener("click", () => {
      if (item.classList.contains("is-locked")) { toast("LOCKED · COSMETICS AREN'T LIVE YET"); return; }
      setEquipped(item);
      if (item.dataset.core) document.querySelector('#sp-cores [data-core="' + item.dataset.core + '"]')?.click();
    });
  });
  document.querySelectorAll("[data-buy]").forEach((item) => {
    item.addEventListener("click", () => toast("STORE ISN'T LIVE YET · " + item.dataset.buy));
  });
  syncLockerCore();

  const rotateEl = document.getElementById("sp-rotate");
  const resetEl = document.getElementById("sp-q-reset");
  function clock() {
    const now = new Date();
    const next = new Date(now);
    next.setHours(24, 0, 0, 0);
    const s = Math.max(0, Math.floor((next - now) / 1000));
    const text = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
    if (rotateEl) rotateEl.textContent = text;
    if (resetEl) resetEl.textContent = text;
  }
  clock();
  setInterval(clock, 1000);

  // ---- Loading screen dressing -------------------------------------------------
  const field = document.getElementById("ld-field");
  if (field) {
    const cols = ["#ff8c1a", "#ffb42b", "#fff0da", "#ff6a1f", "#e0568f"];
    for (let i = 0; i < 120; i++) {
      const y = Math.random() * 62;
      const el = document.createElement("i");
      el.className = "ld-fl";
      el.style.cssText = "--x:" + (Math.random() * 100).toFixed(1) + "%;--y:" + y.toFixed(1) + "%;--s:" +
        (8 + (1 - y / 62) * 20 + Math.random() * 6).toFixed(0) + "px;--c:" + cols[Math.floor(Math.random() * cols.length)] +
        ";--d:" + (2 + Math.random() * 3).toFixed(1) + "s;animation-delay:-" + (Math.random() * 4).toFixed(1) + "s";
      field.append(el);
    }
  }
  const shards = document.getElementById("ld-shards");
  if (shards) {
    const pt = () => Math.round(Math.random() * 100) + "% " + Math.round(Math.random() * 100) + "%";
    for (let i = 0; i < 16; i++) {
      const el = document.createElement("i");
      el.className = "ld-sh";
      el.style.cssText = "--x:" + (Math.random() * 100).toFixed(0) + "%;--s:" + (14 + Math.random() * 34).toFixed(0) + "px;--d:" +
        (9 + Math.random() * 9).toFixed(1) + "s;--w:-" + (Math.random() * 14).toFixed(1) + "s;--p1:" + pt() + ";--p2:" + pt() + ";--p3:" + pt();
      shards.append(el);
    }
  }
  const tipEl = document.getElementById("sp-load-tip");
  const tips = [
    "Hold F to raise the rifle, then left click to shoot.",
    "Press Q to fire a Shard shot.",
    "Hold R to carry props and fling them.",
    "Pick a shield core that fits how you play.",
    "Stuck? Press T to reset your operator.",
  ];
  let tipIndex = 0;
  const tipTimer = setInterval(() => {
    if (!tipEl || loading.hidden) { clearInterval(tipTimer); return; }
    tipEl.style.opacity = "0";
    setTimeout(() => {
      tipIndex = (tipIndex + 1) % tips.length;
      tipEl.textContent = tips[tipIndex];
      tipEl.style.opacity = "1";
    }, 400);
  }, 3200);
  if (tipEl) tipEl.textContent = tips[0];

  // ---- Loading --------------------------------------------------------------
  // A deploy link starts the match on its own. If the sign-in gate is still up,
  // hold that request until it closes instead of starting behind the panel.
  function autoDeploy() {
    if (!ready || window.__spGameStarted) return;
    if (document.body.classList.contains("sp-gated")) { window.__spPendingDeploy = true; return; }
    beginGame();
  }
  addEventListener("sp-gate-closed", () => {
    setReady();
    if (!window.__spPendingDeploy) return;
    window.__spPendingDeploy = false;
    setTimeout(autoDeploy, 140);
  });

  function setReady() {
    if (ready || !window.__spReady) return;
    // The gate owns the screen until a profile is chosen; the loading bar waits
    // behind it so the brief and the operator card show the signed-in player.
    if (document.body.classList.contains("sp-gated")) return;
    ready = true;
    status.textContent = "ARENA READY";
    if (stageEl) stageEl.textContent = "READY";
    percent.textContent = "100%";
    fill.style.width = "100%";
    paintBrief();
    paintIdentity();
    start.disabled = false;
    start.textContent = "PLAY!";
    setTimeout(() => {
      loading.classList.add("is-gone");
      setTimeout(() => { loading.hidden = true; }, 550);
      lobby.hidden = false;
      // A map link (?map=island&deploy=1) deploys straight into that map instead
      // of reloading into the lobby and asking for a second PLAY press.
      if (/(?:^|[?&])deploy=1(?:&|$)/.test(location.search)) {
        setTimeout(autoDeploy, 400);
      }
    }, 300);
  }

  let fakeProgress = 4;
  const progressTimer = setInterval(() => {
    if (ready) { clearInterval(progressTimer); return; }
    if (document.body.classList.contains("sp-gated")) return;
    fakeProgress = Math.min(88, fakeProgress + Math.random() * 5);
    fill.style.width = fakeProgress + "%";
    percent.textContent = Math.floor(fakeProgress) + "%";
    if (fakeProgress > 30) {
      status.textContent = "ASSEMBLING OPERATOR";
      if (stageEl) stageEl.textContent = "STAGE 02";
    }
    if (fakeProgress > 65) {
      status.textContent = "CALIBRATING SHARD ARCS";
      if (stageEl) stageEl.textContent = "STAGE 03";
    }
    setReady();
  }, 180);
  const readyTimer = setInterval(() => {
    setReady();
    if (ready) clearInterval(readyTimer);
  }, 100);
  setReady();
})();
