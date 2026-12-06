// Keybinds: one action table, saved per device, read by the controller, the
// weapon, the battle HUD and the menus. Codes are KeyboardEvent.code values, so
// a binding is layout-independent.
(() => {
  "use strict";

  const KEY = "shatter.keys.v1";
  // A mis-click can be taken back for a minute (Ctrl+Z).
  const UNDO_MS = 60000;

  const ACTIONS = [
    { id: "forward", label: "MOVE FORWARD", group: "MOVEMENT", def: "KeyW" },
    { id: "back", label: "MOVE BACK", group: "MOVEMENT", def: "KeyS" },
    { id: "left", label: "STRAFE LEFT", group: "MOVEMENT", def: "KeyA" },
    { id: "right", label: "STRAFE RIGHT", group: "MOVEMENT", def: "KeyD" },
    { id: "sprint", label: "SPRINT", group: "MOVEMENT", def: "ShiftLeft" },
    { id: "jump", label: "JUMP", group: "MOVEMENT", def: "Space" },
    { id: "slide", label: "SLIDE", group: "MOVEMENT", def: "ControlLeft" },
    { id: "aim", label: "RAISE WEAPON", group: "COMBAT", def: "KeyF" },
    { id: "fire", label: "FIRE", group: "COMBAT", def: "Mouse0" },
    { id: "ads", label: "AIM DOWN SIGHTS", group: "COMBAT", def: "Mouse2" },
    { id: "shard", label: "SHARD SHOT", group: "COMBAT", def: "KeyQ" },
    { id: "grenade", label: "GRENADE TYPE", group: "COMBAT", def: "KeyG" },
    { id: "ability", label: "ABILITY", group: "COMBAT", def: "KeyX" },
    { id: "finisher", label: "FINISHER", group: "COMBAT", def: "KeyB" },
    { id: "reload", label: "RELOAD", group: "COMBAT", def: "KeyY" },
    { id: "inspect", label: "INSPECT WEAPON", group: "COMBAT", def: "KeyI" },
    { id: "interact", label: "INTERACT / DROP", group: "COMBAT", def: "KeyE" },
    { id: "grab", label: "TELEKINESIS", group: "COMBAT", def: "KeyR" },
    { id: "slot1", label: "SLOT 1 · RIFLE", group: "WEAPONS", def: "Digit1" },
    { id: "slot2", label: "SLOT 2 · PISTOL", group: "WEAPONS", def: "Digit2" },
    { id: "slot3", label: "SLOT 3 · KNIFE", group: "WEAPONS", def: "Digit3" },
    { id: "slot4", label: "SLOT 4 · GRENADE", group: "WEAPONS", def: "Digit4" },
    { id: "stats", label: "LIVE STATS", group: "INTERFACE", def: "Tab" },
    { id: "camera", label: "CAMERA MODE", group: "INTERFACE", def: "KeyU" },
    { id: "shoulder", label: "SWAP SHOULDER", group: "INTERFACE", def: "KeyV" },
    { id: "reset", label: "RESET POSITION", group: "INTERFACE", def: "KeyT" },
    { id: "mute", label: "MUTE AUDIO", group: "INTERFACE", def: "KeyM" },
    { id: "quality", label: "GRAPHICS CYCLE", group: "INTERFACE", def: "KeyP" },
  ];

  const BY_ID = {};
  for (const a of ACTIONS) BY_ID[a.id] = a;

  const LABELS = {
    ShiftLeft: "LSHIFT", ShiftRight: "RSHIFT", ControlLeft: "LCTRL", ControlRight: "RCTRL",
    AltLeft: "LALT", AltRight: "RALT", Space: "SPACE", Escape: "ESC", Enter: "ENTER",
    ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT",
    Tab: "TAB", Backspace: "BACKSPACE", CapsLock: "CAPS", Semicolon: ";", Quote: "'",
    Comma: ",", Period: ".", Slash: "/", Backslash: "\\", BracketLeft: "[", BracketRight: "]",
    Minus: "-", Equal: "=", Backquote: "`",
    Mouse0: "LMB", Mouse1: "MMB", Mouse2: "RMB", Mouse3: "MOUSE 4", Mouse4: "MOUSE 5",
  };

  // A binding is either a KeyboardEvent.code or "MouseN" for a mouse button.
  function eventCode(e) {
    if (!e) return "";
    if (typeof e.code === "string" && e.code) return e.code;
    if (typeof e.button === "number" && e.button >= 0) return "Mouse" + e.button;
    return "";
  }

  function label(code) {
    if (!code) return "—";
    if (LABELS[code]) return LABELS[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad\d$/.test(code)) return "NUM " + code.slice(6);
    if (/^F\d{1,2}$/.test(code)) return code;
    return code.toUpperCase();
  }

  function sanitize(raw) {
    const out = {};
    for (const a of ACTIONS) out[a.id] = a.def;
    if (!raw || typeof raw !== "object") return out;
    const used = {};
    for (const a of ACTIONS) {
      const code = raw[a.id];
      if (typeof code !== "string" || !code) continue;
      // One key cannot drive two actions; a stored duplicate keeps the first.
      if (used[code]) continue;
      used[code] = a.id;
      out[a.id] = code;
    }
    return out;
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();

    let map;
    try {
      const raw = store && store.getItem(KEY);
      map = sanitize(raw ? JSON.parse(raw) : null);
    } catch (e) {
      map = sanitize(null);
    }

    const listeners = [];
    const history = [];
    const save = () => { try { if (store) store.setItem(KEY, JSON.stringify(map)); } catch (e) { /* ignore */ } };
    const notify = () => {
      for (const fn of listeners) { try { fn(get()); } catch (e) { /* ignore */ } }
    };
    function remember(action, code) {
      history.push({ at: Date.now(), map: Object.assign({}, map), action, code: code == null ? "" : code });
      if (history.length > 30) history.shift();
    }

    function get() {
      return Object.assign({}, map);
    }

    function codes(action) {
      const code = map[action];
      return code ? [code] : [];
    }

    function matches(action, e) {
      const code = eventCode(e);
      if (!code) return false;
      return map[action] === code;
    }

    function matchesCode(action, code) {
      if (!code) return false;
      return map[action] === code;
    }

    function set(action, code) {
      if (!BY_ID[action]) return null;
      if (typeof code !== "string" || !code) return null;
      remember(action, map[action]);
      // Displace whatever held the key before, so two actions never share one.
      for (const id of Object.keys(map)) if (id !== action && map[id] === code) map[id] = "";
      map[action] = code;
      save();
      notify();
      return get();
    }

    function clear(action) {
      if (!BY_ID[action]) return null;
      remember(action, map[action]);
      map[action] = "";
      save();
      return get();
    }

    function reset() {
      remember("reset", "");
      map = sanitize(null);
      save();
      notify();
      return get();
    }

    // Ctrl+Z target: the previous map, if the change was recent.
    function canUndo(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      const last = history[history.length - 1];
      return !!last && t - last.at <= UNDO_MS;
    }

    function undo(now) {
      const t = Number.isFinite(now) ? now : Date.now();
      const last = history[history.length - 1];
      if (!last) return null;
      if (t - last.at > UNDO_MS) {
        history.length = 0;
        return null;
      }
      history.pop();
      map = Object.assign({}, last.map);
      save();
      notify();
      return { action: last.action, restored: map[last.action] || "" };
    }

    return {
      get, codes, matches, matchesCode, set, clear, reset, label,
      undo, canUndo, undoMs: UNDO_MS,
      actions: () => ACTIONS.slice(),
      onChange: (fn) => listeners.push(fn),
      KEY,
    };
  }

  window.createKeybinds = create;
  window.SP_KEY_ACTIONS = ACTIONS;
  window.SP_KEY_LABEL = label;
  window.SP_KEY_CODE = eventCode;
  window.SP_KEY_BINDINGS_KEY = KEY;
})();
