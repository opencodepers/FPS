// Gamepad tests: standard mapping, deadzone, trigger threshold, edge
// detection, slots, disconnect handling and rumble guards.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
global.navigator = { getGamepads: () => [] };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "gamepad.js"), "utf8"));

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

const btn = (pressed, value) => ({ pressed: !!pressed, value: value == null ? (pressed ? 1 : 0) : value });
function fakePad(over) {
  const o = over || {};
  const buttons = new Array(16).fill(null).map(() => btn(false));
  if (o.pressed) for (const i of o.pressed) buttons[i] = btn(true);
  if (o.values) for (const i of Object.keys(o.values)) buttons[Number(i)] = btn(o.values[i] > 0.5, o.values[i]);
  return { id: o.id || "pad", connected: o.connected !== false, axes: o.axes || [0, 0, 0, 0], buttons };
}

const gp = window.createGamepad();

check(gp.poll([]).connected === false, "no pad means nothing is held");
check(!gp.poll([]).held.fire, "disconnected pad reports no fire");

// Stick deadzone and normalisation.
let p = gp.poll([fakePad({ axes: [0.05, -0.05, 0.9, 0] })]);
check(p.move.x === 0 && p.move.y === 0, "small stick drift is deadzoned");
check(p.look.x > 0.8 && p.look.x <= 1, "stick is normalised after the deadzone", p.look.x.toFixed(2));

p = gp.poll([fakePad({ axes: [0, -1, 0, 0] })]);
check(p.move.y === -1, "stick forward is full negative Y");

// Triggers need to clear the threshold.
p = gp.poll([fakePad({ values: { 7: 0.2, 6: 0.9 } })]);
check(p.held.fire === false, "a half-touched trigger does not fire");
check(p.held.ads === true, "the aim trigger registers");

// Edges fire once.
p = gp.poll([fakePad({ values: { 7: 1 } })]);
check(p.edges.fire === true && p.held.fire === true, "pressing fire produces an edge");
p = gp.poll([fakePad({ values: { 7: 1 } })]);
check(p.edges.fire === false, "holding fire does not repeat the edge");
p = gp.poll([fakePad({})]);
check(p.held.fire === false && p.edges.fire === false, "releasing clears fire");

// Buttons map to the actions the game uses.
p = gp.poll([fakePad({ pressed: [0, 2, 3, 4, 5, 8, 12, 13, 14, 15] })]);
check(p.edges.jump && p.edges.ability && p.edges.grenade, "face buttons map to jump/ability/grenade");
check(p.edges.shard && p.edges.finisher, "bumpers map to shard/finisher");
check(p.edges.stats, "back opens stats");
check(p.edges.slot1 && p.edges.slot2 && p.edges.slot3 && p.edges.slot4, "the d-pad picks all four slots");

// Unplug pulls every input back to neutral.
p = gp.poll([fakePad({})]);
check(p.connected === true, "pad is still connected");
p = gp.poll([]);
check(p.connected === false && Object.keys(p.held).length === 0, "unplugging resets held state");

// The settings diagram reads a snapshot; it must not eat the match's edges.
const gpRead = window.createGamepad();
gpRead.poll([]);
let snap = gpRead.snapshot([fakePad({ pressed: [0, 2], values: { 7: 1 } })]);
check(snap.connected && snap.held.jump && snap.held.ability && snap.held.fire, "snapshot reports held buttons");
check(snap.edges === undefined, "snapshot does not report edges");
p = gpRead.poll([fakePad({ pressed: [0, 2], values: { 7: 1 } })]);
check(p.edges.jump && p.edges.ability && p.edges.fire, "a snapshot does not consume the next edge");
snap = gpRead.snapshot([]);
check(!snap.connected && Object.keys(snap.held).length === 0, "snapshot is neutral without a pad");

// Rumble only when the pad exposes an actuator.
check(gp.rumble(0.5, 100) === false, "rumble is safe without an actuator");
let played = null;
const p2 = fakePad({});
p2.vibrationActuator = { playEffect: (kind, opts) => { played = [kind, opts]; } };
p2.connected = true;
const gp2 = window.createGamepad();
const realGet = global.navigator.getGamepads;
global.navigator.getGamepads = () => [p2];
check(gp2.connected() === true, "a connected pad is detected");
check(gp2.rumble(0.6, 90) === true && played && played[0] === "dual-rumble", "rumble uses the standard effect");
check(played[1].strongMagnitude === 0.6 && played[1].duration === 90, "rumble strength and duration are passed");
global.navigator.getGamepads = realGet;

// ---- live tuning ----------------------------------------------------------
const tuned = window.createGamepad({ deadzone: 0.18, trigger: 0.35 });
check(tuned.setOptions({ deadzone: 0.3, trigger: 0.6 }).deadzone === 0.3, "deadzone can be retuned");
check(tuned.deadzone === 0.3 && tuned.trigger === 0.6, "tuning is applied");
p = tuned.poll([fakePad({ axes: [0.25, 0, 0, 0], values: { 7: 0.5 } })]);
check(p.move.x === 0, "a larger deadzone swallows a small push");
check(p.held.fire === false, "a higher trigger threshold ignores a half pull");
tuned.setOptions({ deadzone: 9, trigger: -2 });
check(tuned.deadzone === 0.5 && tuned.trigger === 0.05, "tuning is clamped to usable values");

console.log(passed + " checks passed");
