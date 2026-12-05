// Settings tests: defaults, clamping, persistence, reset and the apply hooks
// that drive quality, audio, mouse look and the HUD opacity variable.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "settings.js"), "utf8"));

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

const calls = [];
window.__quality = {
  set: (p) => calls.push(["quality", p]),
  setOptions: (o) => calls.push(["effects", o]),
  setLook: (o) => calls.push(["look", o]),
};
window.__audio = {
  setVolume: (v) => calls.push(["volume", v]),
  setSfxVolume: (v) => calls.push(["sfx", v]),
  setMusicVolume: (v) => calls.push(["music", v]),
  setMuted: (m) => calls.push(["muted", m]),
};
window.__player = {
  setSensitivity: (v) => calls.push(["sens", v]),
  setAdsSensitivity: (v) => calls.push(["adsSensitivity", v]),
  setPadSensitivity: (v) => calls.push(["padSensitivity", v]),
  setInvertY: (b) => calls.push(["invert", b]),
  setFov: (v) => calls.push(["fov", v]),
};
window.__gamepads = {
  setOptions: (o) => calls.push(["padOptions", o]),
};
global.document = { documentElement: { style: { setProperty: (k, v) => calls.push(["css", k, v]) } } };
window.detectQuality = () => "balanced";

const store = memory();
const s = window.createSettings({ storage: store });
const d = s.get();

check(d.quality === "auto", "quality defaults to auto");
check(d.volume === 0.5, "volume defaults to 50%");
check(d.sfx === 1, "effects default to full");
check(d.music === 0.3, "music defaults to 30%");
check(d.adsSensitivity === 0.85, "ADS sensitivity defaults below hip fire");
check(d.padSensitivity === 1 && d.padDeadzone === 0.18 && d.padTrigger === 0.35, "gamepad tuning defaults");
check(d.motionBlur && d.shafts && d.heat, "effects are on by default");
check(d.sensitivity === 1 && d.invertY === false, "controls default to 1x and normal");
check(d.hudOpacity === 1, "HUD is fully opaque by default");
check(d.fov === 74, "FOV defaults to the old 74-degree horizontal view");
check(d.sharpness === 0, "sharpness is opt-in");
check(d.colourblind === "off", "colourblind correction is off by default");

// ---- clamping and validation ---------------------------------------------
s.set("volume", 2);
check(s.get().volume === 1, "volume clamps at 1");
s.set("volume", -3);
check(s.get().volume === 0, "volume clamps at 0");
s.set("sfx", 0.45);
check(s.get().sfx === 0.45, "the effects channel is separate");
s.set("music", 4);
check(s.get().music === 1, "the music channel clamps");
s.set("adsSensitivity", 0.4);
check(s.get().adsSensitivity === 0.4, "ADS sensitivity is stored");
s.set("adsSensitivity", 9);
check(s.get().adsSensitivity === 2, "ADS sensitivity clamps");
s.set("padDeadzone", 0.01);
check(s.get().padDeadzone === 0.05, "gamepad deadzone clamps at the low end");
s.set("padTrigger", 0.9);
check(s.get().padTrigger === 0.8, "trigger threshold clamps");
s.set("padSensitivity", 2);
check(s.get().padSensitivity === 2, "pad sensitivity is stored");
s.set("sensitivity", 99);
check(s.get().sensitivity === 3, "sensitivity clamps at 3x");
s.set("sensitivity", 0.01);
check(s.get().sensitivity === 0.2, "sensitivity clamps at 0.2x");
s.set("hudOpacity", 0);
check(s.get().hudOpacity === 0.25, "HUD opacity has a floor");
s.set("fov", 500);
check(s.get().fov === 120, "FOV clamps at 120 degrees");
s.set("fov", 1);
check(s.get().fov === 60, "FOV clamps at 60 degrees");
s.set("sharpness", 400);
check(s.get().sharpness === 100, "sharpness clamps at 100%");
s.set("colourblind", "achromatopsia");
check(s.get().colourblind === "off", "an unknown colourblind mode is ignored");
s.set("colourblind", "deuteranopia");
check(s.get().colourblind === "deuteranopia", "a known colourblind mode is accepted");
s.set("quality", "cinematic");
check(s.get().quality === "auto", "an unknown quality preset is ignored");
s.set("quality", "ultra");
check(s.get().quality === "ultra", "a known preset is accepted");
s.set("nope", 1);
check(!("nope" in s.get()), "unknown keys are ignored");

// ---- toggles --------------------------------------------------------------
s.set("motionBlur", false);
check(s.get().motionBlur === false, "motion blur can be turned off");
s.set("motionBlur", true);
check(s.get().motionBlur === true, "motion blur can be turned back on");

// ---- persistence ----------------------------------------------------------
s.set("volume", 0.8);
s.set("invertY", true);
const raw = JSON.parse(store.getItem("shatter.settings.v1"));
check(raw.volume === 0.8 && raw.invertY === true, "settings are stored");
const s2 = window.createSettings({ storage: store });
check(s2.get().volume === 0.8 && s2.get().invertY === true, "settings reload from storage");

const bad = memory();
bad.setItem("shatter.settings.v1", "{ not json");
const s3 = window.createSettings({ storage: bad });
check(s3.get().volume === 0.5 && s3.get().quality === "auto", "corrupt storage falls back to defaults");

// ---- apply hooks ----------------------------------------------------------
calls.length = 0;
s.set("volume", 0.35);
check(calls.some((c) => c[0] === "volume" && c[1] === 0.35), "apply pushes the volume");
check(calls.some((c) => c[0] === "sfx"), "apply pushes the effects channel");
check(calls.some((c) => c[0] === "music"), "apply pushes the music channel");
check(calls.some((c) => c[0] === "adsSensitivity"), "apply pushes ADS sensitivity");
check(calls.some((c) => c[0] === "padSensitivity"), "apply pushes pad sensitivity");
check(calls.some((c) => c[0] === "padOptions" && c[1].deadzone === s.get().padDeadzone), "apply pushes the saved pad deadzone");
check(calls.some((c) => c[0] === "padOptions" && c[1].trigger === s.get().padTrigger), "apply pushes the saved trigger threshold");
check(calls.some((c) => c[0] === "quality"), "apply pushes the quality profile");
check(calls.some((c) => c[0] === "sens"), "apply pushes mouse sensitivity");
check(calls.some((c) => c[0] === "fov" && c[1] === s.get().fov), "apply pushes the field of view");
check(calls.some((c) => c[0] === "look" && c[1].sharpness === s.get().sharpness), "apply pushes the sharpness percent");
check(calls.some((c) => c[0] === "look" && c[1].colourblind === s.get().colourblind), "apply pushes the colourblind mode");
check(calls.some((c) => c[0] === "css" && c[1] === "--hud-opacity"), "apply sets the HUD opacity variable");

calls.length = 0;
s.set("heat", false);
const effects = calls.filter((c) => c[0] === "effects").pop();
check(effects && effects[1].heat === 0, "disabling heat sends a zero override", JSON.stringify(effects && effects[1]));
check(!("shafts" in effects[1]), "enabled effects keep the profile default");
// A slider that does not touch an effect must not rebuild the post chain.
calls.length = 0;
s.set("volume", 0.2);
check(!calls.some((c) => c[0] === "effects"), "unchanged effects are not re-sent");
s.set("motionBlur", false);
check(calls.some((c) => c[0] === "effects" && c[1].motionBlur === 0), "a changed effect is re-sent");

calls.length = 0;
s.set("muted", true);
check(calls.some((c) => c[0] === "muted" && c[1] === true), "mute reaches the audio bus");

// ---- reset ----------------------------------------------------------------
s.reset();
const r = s.get();
check(r.volume === 0.5 && r.quality === "auto" && r.motionBlur === true, "reset restores defaults");
check(r.invertY === false && r.hudOpacity === 1, "reset restores the interface defaults");

// ---- combat feedback and crosshair ---------------------------------------
const c = s.get();
check(c.hitmarkers === true && c.hitHeadMarker === true && c.hitElimMarker === true, "hitmarkers are on by default");
check(c.hitDuration === 140 && c.hitScale === 1 && c.hitRotation === 0, "hitmarker defaults are neutral");
check(c.dmgNumbers === true && c.dmgGrouping === "combined" && c.dmgTotal === true, "damage numbers are on and grouped");
check(c.dmgAnimation === "pop", "damage numbers pop by default");
check(c.crosshair === true && c.cxShape === "cross", "the cross is the default reticle");
check(c.cxDot === 3 && c.cxLength === 8 && c.cxGap === 9, "crosshair geometry defaults");
check(c.hudScale === 1 && c.lowHealthAt === 0.3, "HUD scale and low-health threshold default");
check(c.eliminationText === "ELIMINATED", "elimination text defaults");

s.set("hitScale", 9);
check(s.get().hitScale === 2, "hitmarker size clamps at 2x");
s.set("hitRotation", -90);
check(s.get().hitRotation === -45, "hitmarker rotation clamps at -45 degrees");
s.set("hitDuration", 5);
check(s.get().hitDuration === 60, "hitmarker duration has a floor");
s.set("cxGap", 0);
check(s.get().cxGap === 2, "crosshair gap clamps");
s.set("dmgDuration", 9999);
check(s.get().dmgDuration === 1600, "damage number duration clamps");
s.set("hudScale", 5);
check(s.get().hudScale === 1.35, "HUD scale clamps");
s.set("lowHealthAt", 0.01);
check(s.get().lowHealthAt === 0.1, "low-health threshold clamps");

s.set("hitColor", "#ABC123");
check(s.get().hitColor === "#abc123", "colours are stored lower case");
s.set("hitColor", "red");
check(s.get().hitColor === "#abc123", "an invalid colour is ignored");
s.set("dmgAnimation", "wobble");
check(s.get().dmgAnimation === "pop", "an unknown animation is ignored");
s.set("dmgAnimation", "float");
check(s.get().dmgAnimation === "float", "a known animation is accepted");
s.set("cxShape", "ring");
check(s.get().cxShape === "ring", "the reticle shape is stored");
s.set("eliminationText", "<b>boom</b>");
check(s.get().eliminationText === "BOOM", "elimination text is sanitised and upper cased");
s.set("hitSound", false);
check(s.get().hitSound === false, "hit-confirm sound can be turned off");

// ---- cosmetic values reach the document ----------------------------------
calls.length = 0;
s.set("cxGap", 12);
check(calls.some((x) => x[0] === "css" && x[1] === "--cx-gap" && x[2] === "12px"), "crosshair gap reaches CSS");
check(calls.some((x) => x[0] === "css" && x[1] === "--hm-color"), "hitmarker colour reaches CSS");
check(calls.some((x) => x[0] === "css" && x[1] === "--hud-scale"), "HUD scale reaches CSS");
calls.length = 0;
s.set("hitRotation", 22);
check(calls.some((x) => x[0] === "css" && x[1] === "--hm-rot" && x[2] === "22deg"), "rotation ships with a unit");

// ---- persistence ----------------------------------------------------------
const s4 = window.createSettings({ storage: store });
check(s4.get().cxShape === "ring" && s4.get().hitColor === "#abc123", "combat settings reload from storage");
s.reset();
check(s.get().cxShape === "cross" && s.get().dmgAnimation === "pop", "reset restores combat defaults");

console.log(passed + " checks passed");
