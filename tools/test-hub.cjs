#!/usr/bin/env node
// DOM-shim smoke test for the hub: every new tab must render without throwing,
// with the saved loadout, ladder, social state and challenges actually present.
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");

function el() {
  const node = {
    id: "", hidden: false, innerHTML: "", className: "", children: [], dataset: {},
    style: { setProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, removeChild() {}, remove() {},
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getContext() { return null; },
  };
  return node;
}

const bodyEl = el();
const byId = {};
// The hub builds itself if #hub is missing; capture it as it is appended so the
// rest of the test can read its body.
bodyEl.appendChild = (node) => { if (node && node.id) byId[node.id] = node; };
const document = {
  body: bodyEl,
  documentElement: { style: { setProperty() {} } },
  pointerLockElement: null,
  getElementById: (id) => byId[id] || null,
  createElement: () => {
    const node = el();
    node._map = new Map();
    node.querySelector = (sel) => {
      if (!node._map.has(sel)) node._map.set(sel, el());
      return node._map.get(sel);
    };
    return node;
  },
  addEventListener() {},
};

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const sandbox = {
  console, Math, Date, JSON, Set, Map, Object, Array, Number, String, Boolean, isFinite,
  document, localStorage, navigator: { vibrate() {} },
  addEventListener() {}, removeEventListener() {},
  setTimeout, clearTimeout, requestAnimationFrame: (fn) => fn(), cancelAnimationFrame() {},
  performance: { now: () => 0 },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.__spGameStarted = false;
vm.createContext(sandbox);

for (const f of [
  "js/handling.js", "js/attachments.js", "js/settings.js", "js/progress.js",
  "js/modes.js", "js/matchflow.js", "js/competitive.js", "js/social.js", "js/challenges.js", "js/hub.js",
]) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f });
}

const settings = sandbox.createSettings();
const progress = sandbox.createProgress();
const attachments = sandbox.createAttachments();
const competitive = sandbox.createCompetitive();
const social = sandbox.createSocial();
const challenges = sandbox.createChallenges();
sandbox.__attachments = attachments;
sandbox.__competitive = competitive;
sandbox.__social = social;
sandbox.__challenges = challenges;
sandbox.__spawnChoice = 1;

const hub = sandbox.createHub({
  progress, settings, attachments, competitive, social, challenges,
});
const root = byId.hub;
const body = root.querySelector("#hub-body");

let pass = 0;
const fails = [];
function check(name, cond) {
  if (cond) pass += 1;
  else fails.push(name);
}

social.createParty("YOU");
social.notePlayed("VIPER");
competitive.record({ win: true, kills: 9, deaths: 3 });
attachments.setWeapon("smg");
attachments.equip("reflex");
attachments.equip("ext_mag");

const tabs = {
  loadout: ["ATTACHMENTS", "EXTENDED MAG", "VS STOCK"],
  ranked: ["LEADERBOARD", "RECENT SERIES", "FORM"],
  social: ["RECENT PLAYERS", "PARTY CODE", "VIPER"],
  career: ["WEEKLY CHALLENGES", "MILESTONES", "PRESTIGE"],
  modes: ["SPAWN ZONE", "FORWARD"],
  pass: ["NO SEASON DATA"],
  armoury: ["NO ARMOURY DATA"],
};

for (const [tab, needles] of Object.entries(tabs)) {
  let threw = null;
  try {
    hub.open(tab);
  } catch (err) {
    threw = err;
  }
  check("hub renders " + tab, !threw);
  if (threw) { console.error("  " + tab + ": " + threw.message); continue; }
  for (const n of needles) check(tab + " contains " + n, body.innerHTML.indexOf(n) >= 0);
}

const settingsHtml = (() => {
  hub.open("settings");
  return body.innerHTML;
})();
check("settings has profiles", settingsHtml.indexOf("SETTINGS PROFILES") >= 0);
check("minimap is a saved setting", settings.DEFAULTS.minimap === true);

if (fails.length) {
  console.error("FAILED " + fails.length + " of " + (pass + fails.length));
  for (const f of fails) console.error("  ✗ " + f);
  process.exit(1);
}
console.log(pass + " hub checks passed");
