#!/usr/bin/env node
"use strict";

// Contract test for the second 50-feature layer. It checks that the registry is
// exactly 50 unique ids, that the feature is actually represented in the layer
// or in one of the core hooks, and that the low-end caps stay wired.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

let pass = 0;
let fail = 0;
function ok(name, condition, detail) {
  if (condition) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (detail ? " — " + detail : "")); }
}

const layer = read("js/juice-pass-2.js");
const index = read("index.html");
const audio = read("js/audio.js");
const weapon = read("js/weapon.js");
const grab = read("js/grab.js");
const main = read("js/main.js");
const world = read("js/world-juice.js");
const quality = read("js/quality.js");
const fx = read("js/fx.js");

const ids = [...layer.matchAll(/"((?:tk|combat|world|audio|hud|perf)\.[a-z0-9-]+)"/g)].map((m) => m[1]);
const featureBlock = layer.match(/const FEATURES = \[([\s\S]*?)\];/);
const registered = featureBlock ? [...featureBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];

ok("second registry has 50 ids", registered.length === 50, String(registered.length));
ok("second registry ids are unique", new Set(registered).size === registered.length);
const families = {};
for (const id of registered) families[id.split(".")[0]] = (families[id.split(".")[0]] || 0) + 1;
ok("TK family has 8", families.tk === 8, String(families.tk));
ok("combat family has 8", families.combat === 8, String(families.combat));
ok("world family has 7", families.world === 7, String(families.world));
ok("audio family has 6", families.audio === 6, String(families.audio));
ok("HUD family has 12", families.hud === 12, String(families.hud));
ok("perf family has 9", families.perf === 9, String(families.perf));
ok("registry contains no duplicate pass-1 ids", !registered.some((id) => ["tk.perfect", "combat.kill-shard", "world.wind", "audio.tinnitus", "hud.perf"].includes(id)));

ok("layer chains the existing TK bus", layer.includes("function tkRelay") && layer.includes("prevTk = window.__spTkEvent") && layer.includes("installBuses"));
ok("layer chains the existing weapon bus", layer.includes("function weaponRelay") && layer.includes("prevWeapon = window.__spWeaponEvent") && layer.includes("installBuses"));
ok("layer wraps damage arcs without replacing hurt", layer.includes("const hurt = juice.hurt") && layer.includes("hurt.apply"));
ok("layer exposes a soak harness", layer.includes("window.__juice50b") && layer.includes("startSoak"));
ok("layer adds no TODO or stub markers", !/TODO|FIXME|not implemented|placeholder/i.test(layer));

ok("impact crease is pooled", layer.includes("spJ2Crease") && layer.includes("function creaseAt"));
ok("double break is real", layer.includes("DOUBLE BREAK") && layer.includes("doubleBreak"));
ok("desk-cluster finisher calls explode", layer.includes("desks.length < 2") && layer.includes("b.explode"));
ok("grab snap ring exists", layer.includes("ringAt(d.pos"));
ok("ground trail consumes skim", layer.includes('type === "skim"'));
ok("held label projects the prop", layer.includes("BABYLON.Vector3.Project") && layer.includes("sp-hold-label"));
ok("slam aim reads camera pitch", layer.includes("getDirection(BABYLON.Axis.Z).y"));
ok("inspect sweep consumes inspectStart", layer.includes('type === "inspectStart"'));
ok("headshot star consumes hitmark", layer.includes("function headStar") && layer.includes("d.head || d.kill"));
ok("vault dip watches mantle", layer.includes("player.state.mantle"));
ok("damage arcs stack in the DOM", layer.includes("function stackArc") && layer.includes("sp-arc"));
ok("light flicker has restore", layer.includes("lowEndLight") && layer.includes("best.intensity = base"));
ok("plants shiver on impact", layer.includes("plantleaf") && layer.includes("plantShiver"));
ok("cooler puddle ripples", layer.includes("puddleRipple") && layer.includes("cooler"));
ok("door creak reads hinges", layer.includes("door\\.hinge") && layer.includes("audio.doorCreak"));
ok("exit halo lights on match point", layer.includes("function exitHalo") && layer.includes("spExitHalo"));
ok("music layers follow score margin", layer.includes("musicIntensity(margin)"));
ok("kill choir fires on the third kill", layer.includes("state.kills === 3") && layer.includes("killChoir(3)"));
ok("radio bark has a subtitle", layer.includes("function radioBark") && layer.includes("sp-radio"));
ok("replay sting is bound to F9", layer.includes('e.code === "F9"') && layer.includes("replaySting"));
ok("round win fires on a won series", layer.includes("st.score[0] > st.score[1]") && layer.includes("roundWin"));
ok("ammo sweep consumes refill", layer.includes('type === "refill"') && layer.includes("sp-sweep"));
ok("shard pulse observes the counter", layer.includes("bh-shard-count") && layer.includes("sp-pulse"));
ok("keybind prompts read the bind table", layer.includes("window.__keys.codes") && layer.includes("tk-touch"));
ok("respawn ring reads player down timer", layer.includes("sp-respawn") && layer.includes("player.state.down"));
ok("end card takes a canvas thumbnail", layer.includes("toDataURL") && layer.includes("has-shot"));
ok("photo controls hide the actor and change FOV", layer.includes('e.code === "KeyH"') && layer.includes("setFov"));
ok("personal best reads tkStats", layer.includes("window.__tkStats.line") && layer.includes("sp-pb-card"));
ok("summary strip is appended to the end card", layer.includes("summaryStrip") && layer.includes("sp-summary"));
ok("killfeed caps old rows in CSS", /#killfeed \.kf:nth-last-child\(n\+6\)/.test(layer));
ok("crosshair charge is a class", layer.includes("sp-charge") && layer.includes("crosshair"));
ok("countdown warning listens to matchflow", layer.includes("matchflow") && layer.includes("sp-warn"));
ok("particle budget wraps dust and shards", layer.includes("__spJ2Budget") && layer.includes("fx.dustPuff") && layer.includes("fx.shardBurst"));
ok("FX cull disables distant one-shots", layer.includes("function cullFx") && layer.includes("spPaper|spShock"));
ok("rain pause is defined", layer.includes("#sp-rain.paused"));
ok("hidden tab pauses ambience", layer.includes("visibilitychange") && layer.includes("officeAmbience"));

ok("last-round tracer tint is wired", weapon.includes('ammo === 0 ? "#ff7a2a" : null') && fx.includes("uTint"));
ok("hitmark event is emitted", weapon.includes('we("hitmark"'));
ok("refill event is emitted", weapon.includes('we("refill"'));
ok("inspectStart event is emitted", weapon.includes('we("inspectStart"'));
ok("skim event is emitted by grab", grab.includes('emit("skim"'));
ok("main blends footstep surfaces", main.includes("audio.stepBlend(lastStepKind"));
ok("audio voice cap is 28", audio.includes("MAX_VOICES = 28") && audio.includes("takeVoice"));
ok("audio second-pass cues exist", ["musicIntensity", "killChoir", "radioBark", "stepBlend", "replaySting", "roundWin", "doorCreak", "lowHealthMix"].every((n) => audio.includes(n)));
ok("flag cloth updates at 30 Hz", world.includes("flagTick < 1 / 30"));
ok("paper pool is capped", world.includes("papers.length >= 28"));
ok("shock pool is capped", world.includes("shock.length >= 6"));
ok("quality has hysteresis", quality.includes("clock < 0.75") && quality.includes("slow >= 4"));
ok("index loads pass 2 after pass 1", index.indexOf("juice-pass.js?v=5") !== -1 && index.indexOf("juice-pass-2.js?v=8") > index.indexOf("juice-pass.js?v=5"));
ok("index cache-busts pass 2", /juice-pass-2\.js\?v=8/.test(index));

console.log("\njuice-pass-2: " + pass + " PASS, " + fail + " FAIL");
console.log("TOTAL_FAIL=" + fail);
process.exit(fail ? 1 : 0);
