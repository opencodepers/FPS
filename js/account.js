// Player accounts for the sign-in gate.
//
// There is no server behind this: an account is a row in localStorage, keyed by
// a lowercased username and protected by a salted PBKDF2-SHA256 hash (60k
// rounds) so the password is never written in clear text. Where crypto.subtle is
// missing (some file:// builds) a salted, iterated FNV hash stands in. Guest
// play needs no account and still gets a name the rest of the UI can read.
//
// The gate blocks the loading screen, so by the time the lobby appears there is
// always a session and `shatter.name` is set.
(() => {
  "use strict";
  const ACCOUNTS = "shatter.accounts.v1";
  const SESSION = "shatter.session.v1";
  const NAME = "shatter.name";
  const ROUNDS = 60000;

  // Storage can be blocked (private mode, some file:// settings). Keep the same
  // values in memory so the gate can still be passed instead of dead-ending.
  const mem = { accounts: null, session: null };
  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* unreadable or off */ }
    if (key === ACCOUNTS) return mem.accounts || fallback;
    if (key === SESSION) return mem.session || fallback;
    return fallback;
  }
  function write(key, value) {
    if (key === ACCOUNTS) mem.accounts = value;
    if (key === SESSION) mem.session = value;
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  const cleanName = (raw) => String(raw || "").replace(/[^A-Za-z0-9 _-]/g, "").replace(/\s+/g, " ").trim();
  const nameKey = (user) => String(user || "").trim().toLowerCase();

  // ---- hashing -------------------------------------------------------------
  const encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
  const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

  function salt() {
    const bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return toHex(bytes);
  }

  function fallbackHash(password, saltHex) {
    const input = saltHex + "|" + password + "|" + saltHex;
    let a = 0x811c9dc5;
    let b = 0x9e3779b9;
    for (let round = 0; round < 20000; round++) {
      for (let i = 0; i < input.length; i++) {
        const c = input.charCodeAt(i) + round;
        a = Math.imul(a ^ c, 16777619) >>> 0;
        b = Math.imul(b + c, 2246822519) >>> 0;
      }
    }
    return "fnv1a:" + a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  }

  async function digest(password, saltHex) {
    const subtle = window.crypto && crypto.subtle;
    if (!subtle || !encoder) return fallbackHash(password, saltHex);
    try {
      const key = await subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bytes = Uint8Array.from(saltHex.match(/../g) || [], (h) => parseInt(h, 16));
      const bits = await subtle.deriveBits(
        { name: "PBKDF2", salt: bytes, iterations: ROUNDS, hash: "SHA-256" }, key, 256);
      return "pbkdf2:" + toHex(new Uint8Array(bits));
    } catch (e) {
      return fallbackHash(password, saltHex);
    }
  }

  // Length-independent compare, so a failed sign-in does not leak progress.
  function same(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  // ---- sessions ------------------------------------------------------------
  function session() {
    const s = read(SESSION, null);
    if (!s || !s.type) return null;
    if (s.type === "guest") return s.name ? { type: "guest", display: s.name } : null;
    const row = read(ACCOUNTS, {})[nameKey(s.user)];
    if (!row) return null;
    return { type: "account", user: row.user, display: row.display || row.user };
  }

  function setDisplay(name) {
    try { localStorage.setItem(NAME, name); } catch (e) { /* off */ }
    try { if (window.__net && window.__net.setName) window.__net.setName(name); } catch (e) { /* stub */ }
    try { if (typeof window.__spPaintIdentity === "function") window.__spPaintIdentity(); } catch (e) { /* not up yet */ }
    document.dispatchEvent(new CustomEvent("sp-profile", { detail: session(), bubbles: true }));
  }

  function list() {
    const rows = read(ACCOUNTS, {});
    return Object.keys(rows).map((k) => rows[k]).sort((a, b) => (a.created || 0) - (b.created || 0));
  }

  // A guest who makes an account keeps the guest save instead of starting over.
  function carryGuestSave(user) {
    const bases = window.SPProfile && window.SPProfile.scoped ? window.SPProfile.scoped : [];
    const dest = "u:" + nameKey(user);
    for (const base of bases) {
      try {
        const guest = localStorage.getItem(base + "::guest");
        if (guest == null || localStorage.getItem(base + "::" + dest) != null) continue;
        localStorage.setItem(base + "::" + dest, guest);
      } catch (e) { /* storage off */ }
    }
  }

  async function create(rawUser, rawPass) {
    const user = cleanName(rawUser);
    if (user.length < 3) return { ok: false, field: "user", error: "USERNAME NEEDS 3 CHARACTERS." };
    if (/^guest\b/i.test(user)) return { ok: false, field: "user", error: "THAT PREFIX IS RESERVED FOR GUESTS." };
    const accounts = read(ACCOUNTS, {});
    if (accounts[nameKey(user)]) return { ok: false, field: "user", error: "THAT USERNAME IS TAKEN ON THIS DEVICE." };
    if (String(rawPass).length < 6) return { ok: false, field: "pass", error: "PASSWORD NEEDS 6 CHARACTERS." };
    const wasGuest = (read(SESSION, null) || {}).type === "guest";
    const s = salt();
    const hash = await digest(String(rawPass), s);
    accounts[nameKey(user)] = { user, salt: s, hash, created: Date.now() };
    write(ACCOUNTS, accounts);
    if (wasGuest) carryGuestSave(user);
    write(SESSION, { type: "account", user });
    setDisplay(user);
    return { ok: true, session: session() };
  }

  async function signIn(rawUser, rawPass) {
    const row = read(ACCOUNTS, {})[nameKey(cleanName(rawUser))];
    if (!row) return { ok: false, error: "WRONG USERNAME OR PASSWORD." };
    const hash = await digest(String(rawPass), row.salt);
    if (!same(hash, row.hash)) return { ok: false, error: "WRONG USERNAME OR PASSWORD." };
    write(SESSION, { type: "account", user: row.user });
    setDisplay(row.display || row.user);
    return { ok: true, session: session() };
  }

  function guest() {
    const name = "GUEST " + Math.floor(1000 + Math.random() * 9000);
    write(SESSION, { type: "guest", name });
    setDisplay(name);
    return session();
  }

  function signOut() {
    mem.session = null;
    try { localStorage.removeItem(SESSION); } catch (e) { /* off */ }
    document.dispatchEvent(new CustomEvent("sp-profile", { detail: null, bubbles: true }));
  }

  function rename(raw) {
    const s = session();
    if (!s) return { ok: false, error: "SIGN IN FIRST." };
    const clean = cleanName(raw);
    if (clean.length < 3) return { ok: false, error: "NAME NEEDS 3 CHARACTERS." };
    if (s.type === "account") {
      const accounts = read(ACCOUNTS, {});
      const row = accounts[nameKey(s.user)];
      if (row) {
        row.display = clean;
        write(ACCOUNTS, accounts);
      }
    } else {
      write(SESSION, { type: "guest", name: clean });
    }
    setDisplay(clean);
    return { ok: true, name: clean };
  }

  async function changePassword(current, next) {
    const s = session();
    if (!s || s.type !== "account") return { ok: false, error: "ONLY ACCOUNTS HAVE A PASSWORD." };
    const accounts = read(ACCOUNTS, {});
    const row = accounts[nameKey(s.user)];
    if (!row) return { ok: false, error: "PROFILE NOT FOUND." };
    if (!same(await digest(String(current), row.salt), row.hash)) {
      return { ok: false, field: "current", error: "CURRENT PASSWORD IS WRONG." };
    }
    if (String(next).length < 6) return { ok: false, field: "next", error: "NEW PASSWORD NEEDS 6 CHARACTERS." };
    row.salt = salt();
    row.hash = await digest(String(next), row.salt);
    write(ACCOUNTS, accounts);
    return { ok: true };
  }

  // Deleting a profile removes its saves too, otherwise the next account with
  // the same name would inherit a career that was supposed to be deleted.
  function wipeSave(who) {
    const bases = window.SPProfile && window.SPProfile.scoped ? window.SPProfile.scoped : [];
    try {
      for (const base of bases) localStorage.removeItem(base + "::" + who);
    } catch (e) { /* storage off */ }
  }

  function remove() {
    const s = session();
    if (!s) return { ok: false, error: "SIGN IN FIRST." };
    if (s.type === "account") {
      const accounts = read(ACCOUNTS, {});
      delete accounts[nameKey(s.user)];
      write(ACCOUNTS, accounts);
      wipeSave("u:" + nameKey(s.user));
    } else {
      wipeSave("guest");
    }
    signOut();
    return { ok: true };
  }

  // The rules are separated from the gate so tools/test-account.cjs can run them
  // in Node with a storage and document stub.
  const core = {
    session, list, create, signIn, guest, signOut, rename, changePassword, remove,
    display: () => (session() || {}).display || "",
  };
  window.SPAccountCore = core;

  // ---- gate UI -------------------------------------------------------------
  const gate = document.getElementById("sp-gate");
  if (!gate) return;

  const panel = document.getElementById("g-panel");
  const form = document.getElementById("g-form");
  const signed = document.getElementById("g-signed");
  const tabs = Array.from(gate.querySelectorAll(".g-tabs button"));
  const heading = document.getElementById("g-heading");
  const userIn = document.getElementById("g-user");
  const passIn = document.getElementById("g-pass");
  const pass2In = document.getElementById("g-pass2");
  const confirmField = document.getElementById("g-confirm");
  const userHint = document.getElementById("g-user-hint");
  const passHint = document.getElementById("g-pass-hint");
  const reveal = document.getElementById("g-reveal");
  const submit = document.getElementById("g-submit");
  const submitLabel = document.getElementById("g-submit-label");
  const guestBtn = document.getElementById("g-guest");
  const errorEl = document.getElementById("g-error");
  const profiles = document.getElementById("g-profiles");
  const closeBtn = document.getElementById("g-close");
  const whoName = document.getElementById("g-name");
  const whoKind = document.getElementById("g-kind");
  const whoAvatar = document.getElementById("g-avatar");
  const renameIn = document.getElementById("g-rename");
  const saveName = document.getElementById("g-save-name");
  const signOutBtn = document.getElementById("g-signout");
  const signedError = document.getElementById("g-signed-error");
  const userRow = document.getElementById("g-user-row");
  const userNameOut = document.getElementById("g-username");
  const sinceOut = document.getElementById("g-since");
  const passToggle = document.getElementById("g-pass-toggle");
  const passChange = document.getElementById("g-pass-change");
  const curIn = document.getElementById("g-cur");
  const newIn = document.getElementById("g-new");
  const new2In = document.getElementById("g-new2");
  const passError = document.getElementById("g-pass-error");
  const passSave = document.getElementById("g-pass-save");
  const deleteToggle = document.getElementById("g-delete-toggle");
  const deleteBox = document.getElementById("g-delete");
  const deleteInput = document.getElementById("g-delete-input");
  const deleteError = document.getElementById("g-delete-error");
  const deleteConfirm = document.getElementById("g-delete-confirm");
  const deleteCancel = document.getElementById("g-delete-cancel");
  const deleteName = document.getElementById("g-delete-name");
  const keepBtn = document.getElementById("g-keep");
  const guestNote = document.getElementById("g-guest-note");

  let mode = "in";        // "in" | "up" among the auth tabs
  let view = "auth";      // "auth" | "profile"
  let busy = false;
  let closeTimer = 0;

  function fail(message, field) {
    errorEl.textContent = message;
    errorEl.classList.add("is-on");
    [userIn, passIn, pass2In].forEach((el) => el.classList.toggle("is-bad", el === field));
    panel.classList.remove("shake");
    void panel.offsetWidth;
    panel.classList.add("shake");
    if (field) field.focus();
  }

  function clearError() {
    errorEl.textContent = "";
    errorEl.classList.remove("is-on");
    [userIn, passIn, pass2In].forEach((el) => el.classList.remove("is-bad"));
  }

  function setBusy(on) {
    busy = on;
    submit.disabled = on;
    submitLabel.textContent = on ? "CHECKING…" : (mode === "up" ? "CREATE & PLAY" : "SIGN IN & PLAY");
  }

  function paintProfiles() {
    const rows = view === "auth" && mode === "in" ? list() : [];
    profiles.hidden = rows.length === 0;
    profiles.replaceChildren();
    if (!rows.length) return;
    const label = document.createElement("small");
    label.textContent = "PROFILES ON THIS DEVICE";
    profiles.append(label);
    for (const row of rows) {
      const button = document.createElement("button");
      button.type = "button";
      const avatar = document.createElement("i");
      avatar.textContent = (row.display || row.user).charAt(0).toUpperCase();
      const name = document.createElement("span");
      name.textContent = row.display || row.user;
      button.append(avatar, name);
      button.addEventListener("click", () => {
        userIn.value = row.user;
        passIn.value = "";
        clearError();
        passIn.focus();
      });
      profiles.append(button);
    }
  }

  function setMode(next) {
    mode = next;
    clearError();
    tabs.forEach((tab) => {
      const on = tab.dataset.tab === mode;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    const creating = mode === "up";
    confirmField.hidden = !creating;
    userHint.hidden = !creating;
    passHint.hidden = !creating;
    passIn.setAttribute("autocomplete", creating ? "new-password" : "current-password");
    heading.textContent = creating ? "MAKE A PROFILE FOR THIS BROWSER" : "SIGN IN TO YOUR PROFILE";
    if (busy) setBusy(true);
    else submitLabel.textContent = creating ? "CREATE & PLAY" : "SIGN IN & PLAY";
    if (guestNote) {
      const s = session();
      guestNote.hidden = !(creating && s && s.type === "guest");
    }
    paintProfiles();
  }

  function passMessage(text, ok) {
    passError.textContent = text;
    passError.classList.toggle("is-ok", !!ok);
    passError.classList.add("is-on");
  }

  function showAuth(tab) {
    view = "auth";
    form.hidden = false;
    signed.hidden = true;
    closeBtn.hidden = true;
    tabs[0].parentElement.hidden = false;
    setMode(tab || "in");
    requestAnimationFrame(() => { try { userIn.focus({ preventScroll: true }); } catch (e) { /* old browser */ } });
  }

  function showProfile() {
    const s = session();
    if (!s) return showAuth("in");
    view = "profile";
    form.hidden = true;
    signed.hidden = false;
    closeBtn.hidden = false;
    tabs[0].parentElement.hidden = true;
    heading.textContent = "SIGNED IN";
    whoName.textContent = s.display;
    whoKind.textContent = s.type === "guest" ? "GUEST SESSION" : "ACCOUNT · " + s.user;
    whoAvatar.textContent = s.display.charAt(0).toUpperCase();
    renameIn.value = s.display;
    signedError.textContent = "";
    signedError.classList.remove("is-on", "is-ok");

    const guest = s.type === "guest";
    const row = guest ? null : list().find((account) => account.user === s.user);
    userRow.hidden = guest;
    userNameOut.textContent = guest ? "GUEST" : s.user;
    sinceOut.textContent = row && row.created
      ? new Date(row.created).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }).toUpperCase()
      : "THIS SESSION";
    passToggle.hidden = guest;
    deleteToggle.hidden = guest;
    keepBtn.hidden = !guest;

    // Every profile visit starts with the extra panels closed.
    passChange.hidden = true;
    deleteBox.hidden = true;
    passToggle.setAttribute("aria-expanded", "false");
    deleteToggle.setAttribute("aria-expanded", "false");
    passError.textContent = "";
    passError.classList.remove("is-on", "is-ok");
    deleteError.textContent = "";
    deleteError.classList.remove("is-on");
    deleteName.textContent = s.display;
    deleteInput.value = "";
    [curIn, newIn, new2In].forEach((el) => { el.value = ""; });

    requestAnimationFrame(() => { try { renameIn.focus({ preventScroll: true }); renameIn.select(); } catch (e) { /* old browser */ } });
  }

  function open(next) {
    clearTimeout(closeTimer);
    document.exitPointerLock?.();
    gate.hidden = false;
    gate.classList.remove("is-out");
    document.body.classList.add("sp-gated");
    if (next === "profile") showProfile();
    else showAuth("in");
    paintProfiles();
  }

  function close() {
    if (gate.hidden) return;
    clearTimeout(closeTimer);
    document.body.classList.remove("sp-gated");
    gate.classList.add("is-out");
    closeTimer = setTimeout(() => {
      gate.hidden = true;
      gate.classList.remove("is-out");
    }, 220);
    document.dispatchEvent(new CustomEvent("sp-gate-closed", { bubbles: true }));
  }

  tabs.forEach((tab) => tab.addEventListener("click", () => { if (!busy) setMode(tab.dataset.tab); }));

  // Each profile has its own save, and the saving modules read their keys once
  // on load. Switching profile therefore reloads the page into the loading
  // screen instead of leaving the previous profile's career in memory.
  const bootProfile = window.SPProfile ? window.SPProfile.id() : "";
  function enterGame() {
    const next = window.SPProfile ? window.SPProfile.id() : "";
    if (window.SPProfile && next !== bootProfile) {
      window.SPProfile.adopt();
      close();
      setTimeout(() => location.reload(), 90);
      return;
    }
    close();
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    if (mode === "up" && passIn.value !== pass2In.value) {
      return fail("THE PASSWORDS DON'T MATCH.", pass2In);
    }
    setBusy(true);
    const result = mode === "up" ? await create(userIn.value, passIn.value) : await signIn(userIn.value, passIn.value);
    setBusy(false);
    if (!result.ok) return fail(result.error, result.field === "user" ? userIn : result.field === "pass" ? passIn : null);
    passIn.value = "";
    pass2In.value = "";
    clearError();
    enterGame();
  });

  guestBtn.addEventListener("click", () => {
    if (busy) return;
    guest();
    enterGame();
  });

  reveal.addEventListener("click", () => {
    const shown = passIn.type === "text";
    passIn.type = shown ? "password" : "text";
    reveal.textContent = shown ? "SHOW" : "HIDE";
    reveal.setAttribute("aria-label", shown ? "Show password" : "Hide password");
    passIn.focus();
  });

  closeBtn.addEventListener("click", () => { if (view === "profile") close(); });

  passToggle.addEventListener("click", () => {
    const opening = passChange.hidden;
    passChange.hidden = !opening;
    passToggle.setAttribute("aria-expanded", String(opening));
    if (!opening) return;
    requestAnimationFrame(() => { try { curIn.focus({ preventScroll: true }); } catch (e) { /* old browser */ } });
  });

  passSave.addEventListener("click", async () => {
    if (passSave.disabled) return;
    if (newIn.value !== new2In.value) return passMessage("THE NEW PASSWORDS DON'T MATCH.");
    passSave.disabled = true;
    const result = await changePassword(curIn.value, newIn.value);
    passSave.disabled = false;
    if (!result.ok) return passMessage(result.error);
    [curIn, newIn, new2In].forEach((el) => { el.value = ""; });
    passMessage("PASSWORD UPDATED.", true);
  });

  deleteToggle.addEventListener("click", () => {
    const opening = deleteBox.hidden;
    deleteBox.hidden = !opening;
    deleteToggle.setAttribute("aria-expanded", String(opening));
    if (!opening) return;
    requestAnimationFrame(() => { try { deleteInput.focus({ preventScroll: true }); } catch (e) { /* old browser */ } });
  });

  deleteCancel.addEventListener("click", () => {
    deleteBox.hidden = true;
    deleteToggle.setAttribute("aria-expanded", "false");
    deleteInput.value = "";
    deleteError.textContent = "";
    deleteError.classList.remove("is-on");
  });

  deleteConfirm.addEventListener("click", () => {
    const s = session();
    if (!s || s.type !== "account") return;
    if (deleteInput.value.trim().toLowerCase() !== s.user.toLowerCase()) {
      deleteError.textContent = "TYPE THE USERNAME TO CONFIRM.";
      deleteError.classList.add("is-on");
      deleteInput.focus();
      return;
    }
    remove();
    // Reload so the game drops the deleted profile's career from memory and the
    // gate comes back with whatever profiles are left.
    location.reload();
  });

  keepBtn.addEventListener("click", () => showAuth("up"));

  saveName.addEventListener("click", () => {
    const result = rename(renameIn.value);
    if (!result.ok) {
      signedError.textContent = result.error;
      signedError.classList.remove("is-ok");
      signedError.classList.add("is-on");
      return;
    }
    signedError.textContent = "NAME SAVED.";
    signedError.classList.add("is-on", "is-ok");
    showProfile();
    signedError.textContent = "NAME SAVED.";
  });

  signOutBtn.addEventListener("click", () => {
    signOut();
    showAuth("in");
  });

  // The game listens for keys on window; while the gate is up its fields must
  // keep their own keystrokes, or typing a name would reset the player.
  gate.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (view === "profile") { e.preventDefault(); close(); }
      return;
    }
    e.stopPropagation();
  });

  const chip = document.getElementById("sp-account");
  if (chip) {
    chip.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chip.click(); }
    });
  }

  window.__spAccount = { open, close, session, list, create, signIn, guest, signOut, rename, display: core.display };

  // Boot: an existing session goes straight through; everyone else sees the gate.
  const existing = session();
  if (existing) {
    setDisplay(existing.display);
    gate.hidden = true;
    document.body.classList.remove("sp-gated");
  } else {
    open("auth");
  }
})();
