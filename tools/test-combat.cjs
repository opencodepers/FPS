// Combat feedback tests: marker precedence, crosshair painting from settings
// and the settings the two modules read. No DOM and no Babylon required.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
const js = (name) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", name), "utf8"));
js("settings.js");
js("crosshair.js");
js("combat.js");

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

// ---- marker precedence ----------------------------------------------------
check(typeof window.SP_PICK_HIT === "function", "hit variant helper is exposed");
const pick = window.SP_PICK_HIT;
check(pick({}, {}) === "normal", "a plain hit is normal");
check(pick({ shield: true }, {}) === "shield", "a shield hit has its own marker");
check(pick({ head: true }, {}) === "crit", "a headshot is critical");
check(pick({ head: true, shield: true }, {}) === "crit", "a headshot outranks a shield hit");
check(pick({ kill: true, head: true, shield: true }, {}) === "elim", "an elimination outranks everything");
check(pick({ head: true }, { hitHeadMarker: false }) === "normal", "the headshot marker can be disabled");
check(pick({ kill: true }, { hitElimMarker: false }) === "normal", "the elimination marker can be disabled");
check(pick({ shield: true }, { hitHeadMarker: false, hitElimMarker: false }) === "shield", "shield marker survives both toggles");

// ---- crosshair painting ---------------------------------------------------
const vars = {};
const classes = new Set();
const root = {
  dataset: {},
  style: { setProperty: (k, v) => { vars[k] = v; } },
  classList: {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
    contains: (c) => classes.has(c),
  },
};

const memory = () => {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
};
const settings = window.createSettings({ storage: memory() });
const defaults = settings.get();

window.cxPaint(root, defaults);
check(vars["--cx-gap"] === "9px", "defaults paint the gap", vars["--cx-gap"]);
check(vars["--cx-len"] === "8px", "defaults paint the bar length");
check(vars["--cx-color"] === "#fff1dc", "defaults paint the colour");
check(root.dataset.shape === "cross", "default shape is the cross");
check(root.dataset.dot === "1", "the centre dot is on by default");
check(!classes.has("cx-ring") && !classes.has("cx-dotonly"), "cross shows bars, not the ring");

settings.set("cxShape", "ring");
settings.set("cxGap", 14);
settings.set("cxDot", 0);
settings.set("cxColor", "#ff5468");
window.cxPaint(root, settings.get());
check(root.dataset.shape === "ring" && classes.has("cx-ring"), "ring shape is painted");
check(root.dataset.dot === "0", "a zero dot size hides the dot");
check(vars["--cx-gap"] === "14px" && vars["--cx-color"] === "#ff5468", "paint follows the saved values");

settings.set("cxShape", "burst");
settings.set("crosshair", false);
settings.set("cxDynamic", false);
window.cxPaint(root, settings.get());
check(classes.has("cx-burst"), "burst shape rotates the reticle");
check(classes.has("cx-off"), "turning the crosshair off hides it");
check(classes.has("cx-static"), "a static crosshair drops the spread");
check(vars["--cx-ads-scale"] === "0.8", "ADS scale is painted", vars["--cx-ads-scale"]);

// ---- settings the modules depend on --------------------------------------
const s2 = settings.get();
check(typeof s2.hitDuration === "number" && s2.hitDuration > 0, "hitmarkers have a duration to animate");
check(typeof s2.dmgDuration === "number" && s2.dmgDuration > 0, "damage numbers have a lifetime");
check(["#ffd27a", "#ff5468", "#b58aff"].indexOf(s2.dmgColor) < 0, "damage numbers have their own palette");
check(typeof s2.eliminationText === "string" && s2.eliminationText.length > 0, "elimination banner has text");

console.log(passed + " checks passed");
