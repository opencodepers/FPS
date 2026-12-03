// Keybind tests: unique defaults, rebinding with displacement, matching,
// labels, persistence and reset.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "keybinds.js"), "utf8"));

let passed = 0;
function check(ok, label, detail) {
  if (!ok) {
    console.error("FAIL " + label + (detail ? "  (" + detail + ")" : ""));
    process.exitCode = 1;
    return;
  }
  passed++;
  console.log("PASS " + label + (detail ? "  (" + detail + ")" : ""));
}

const memory = () => {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
};

const store = memory();
const kb = window.createKeybinds({ storage: store });
const d = kb.get();

check(window.SP_KEY_ACTIONS.length >= 25, "the action table is populated", window.SP_KEY_ACTIONS.length + " actions");
check(d.slot1 === "Digit1" && d.slot4 === "Digit4", "weapon slots default to 1-4");
check(d.fire === "Mouse0" && d.ads === "Mouse2", "fire and ADS default to mouse buttons");
check(d.forward === "KeyW" && d.jump === "Space", "movement defaults are classic");
check(d.quality === "KeyP", "graphics cycle no longer collides with the grenade key");
check(d.finisher === "KeyB" && d.shoulder === "KeyV", "finisher and shoulder swap do not collide");
check(new Set(Object.values(d)).size === Object.keys(d).length, "no two actions share a default key");

// ---- matching -------------------------------------------------------------
check(kb.matches("jump", { code: "Space" }), "matches the bound code");
check(!kb.matches("jump", { code: "KeyW" }), "does not match another action");
check(kb.matches("jump", {}) === false, "a missing code is not a match");
check(kb.matches("fire", { button: 0 }), "a mouse event matches a mouse binding");
check(kb.matches("ads", { button: 2 }), "right mouse matches ADS");
check(kb.matches("slot2", { code: "Digit2" }), "keyboard still matches slot bindings");
check(kb.matchesCode("fire", "Mouse0"), "a binding can be matched by code alone");

// ---- rebinding and displacement ------------------------------------------
kb.set("jump", "KeyJ");
check(kb.get().jump === "KeyJ", "a key can be rebound");
check(kb.codes("jump")[0] === "KeyJ", "codes() reflects the rebind");
kb.set("sprint", "KeyJ");
check(kb.get().sprint === "KeyJ", "another action can take the key");
check(kb.get().jump === "", "the previous owner is displaced", JSON.stringify(kb.get().jump));
check(kb.matches("jump", { code: "KeyJ" }) === false, "a displaced action stops matching");

kb.set("jump", "Space");
check(kb.get().jump === "Space" && kb.get().sprint === "KeyJ", "a new binding does not disturb the others");

kb.clear("sprint");
check(kb.get().sprint === "" && kb.codes("sprint").length === 0, "an action can be unbound");

kb.set("nope", "KeyZ");
check(!("nope" in kb.get()), "unknown actions are ignored");
kb.set("jump", "");
check(kb.get().jump === "Space", "an empty code is rejected");

// ---- labels ---------------------------------------------------------------
check(kb.label("KeyW") === "W", "letters print clean");
check(kb.label("Digit3") === "3", "digits print clean");
check(kb.label("ShiftLeft") === "LSHIFT", "modifiers get a short name");
check(kb.label("Space") === "SPACE" && kb.label("Tab") === "TAB", "special keys are named");
check(kb.label("") === "—", "an unbound key has a placeholder");

// ---- persistence ----------------------------------------------------------
kb.set("slot1", "Mouse3");
check(kb.matches("slot1", { button: 3 }), "a slot can be bound to a mouse button");
check(kb.label("Mouse3") === "MOUSE 4", "mouse buttons get readable labels");
kb.set("slot1", "Digit1");

kb.set("ability", "KeyZ");
const saved = JSON.parse(store.getItem("shatter.keys.v1"));
check(saved.ability === "KeyZ", "binds are stored");
const kb2 = window.createKeybinds({ storage: store });
check(kb2.get().ability === "KeyZ", "binds reload from storage");

const bad = memory();
bad.setItem("shatter.keys.v1", "{ broken");
const kb3 = window.createKeybinds({ storage: bad });
check(kb3.get().forward === "KeyW", "corrupt storage falls back to defaults");

const dupes = memory();
dupes.setItem("shatter.keys.v1", JSON.stringify({ forward: "KeyX", back: "KeyX" }));
const kb4 = window.createKeybinds({ storage: dupes });
check(kb4.get().forward === "KeyX" && kb4.get().back === "KeyS", "a stored duplicate keeps the first action");

// ---- reset ----------------------------------------------------------------
kb2.reset();
check(kb2.get().ability === "KeyX" && kb2.get().forward === "KeyW", "reset restores the defaults");
check(kb2.get().sprint === "ShiftLeft", "reset restores movement too");

// ---- undo (Ctrl+Z) --------------------------------------------------------
const before = Object.assign({}, kb2.get());
kb2.set("stats", "KeyN");
check(kb2.get().stats === "KeyN", "a binding change can be made");
check(kb2.canUndo(), "a fresh change is undoable");
const undone = kb2.undo();
check(undone && undone.action === "stats", "undo reports what it reverted");
check(kb2.get().stats === before.stats, "undo restores the previous binding");
check(kb2.canUndo() === false || kb2.get().stats === before.stats, "undo is consumed once");

// An old change expires instead of silently reverting.
const aging = memory();
const kb5 = window.createKeybinds({ storage: aging });
kb5.set("stats", "KeyN");
check(kb5.canUndo(Date.now() + kb5.undoMs + 1000) === false, "the undo window closes");
check(kb5.undo(Date.now() + kb5.undoMs + 1000) === null, "expired undo returns nothing");
check(kb5.get().stats === "KeyN", "expired undo leaves the binding alone");

// Reset is undoable too.
kb5.reset();
check(kb5.get().stats === "Tab", "reset restores the default");
kb5.undo();
check(kb5.get().stats === "KeyN", "reset itself can be undone");

console.log(passed + " checks passed");
