// Career progression tests: XP curve, levels and titles, per-weapon mastery,
// the daily objective, achievements, persistence and reset.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", "progress.js"), "utf8"));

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
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
};

const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const store = memory();
const events = { level: [], achievement: [] };
const p = window.createProgress({ storage: store, now: () => NOW });
p.on("level", (e) => events.level.push(e));
p.on("achievement", (e) => events.achievement.push(e));

// ---- fresh career ---------------------------------------------------------
let c = p.line();
check(c.level === 1 && c.xp === 0, "a new career starts at level 1 with 0 XP");
check(c.title === "ROOKIE", "level 1 title is ROOKIE");
check(c.daily.goal > 0 && c.daily.progress === 0, "there is a daily objective", c.daily.label);
check(c.kills === 0 && Object.keys(c.masters).length === 8, "no kills and eight weapons tracked");

// ---- XP curve -------------------------------------------------------------
check(p.need(1) === 150, "level 1 needs 150 XP");
check(p.need(2) === 220, "level 2 needs 220 XP");
check(p.levelFor(149).level === 1, "149 XP is still level 1");
check(p.levelFor(150).level === 2, "150 XP reaches level 2");
check(p.levelFor(150).into === 0, "reaching a level carries the remainder");

// ---- shots, hits, kills ---------------------------------------------------
const xp0 = p.line().xp;
p.shot("rifle");
check(p.line().xp === xp0, "a shot costs no XP but is counted", "shots=" + p.line().masters.rifle.shots);
check(p.line().masters.rifle.shots === 1, "rifle shots are tracked");
p.hit("rifle", false);
check(p.line().masters.rifle.hits === 1, "rifle hits are tracked");
const xpHit = p.line().xp;
p.kill("rifle", false);
c = p.line();
check(c.kills === 1, "a kill is counted");
check(c.masters.rifle.kills === 1, "mastery counts the kill");
check(c.xp === xpHit + 40 + 80, "a body kill is worth 40 XP, plus the first-blood bonus");
check(events.achievement.some((a) => a.id === "first"), "first kill unlocks FIRST BLOOD");

const xpBeforeHead = p.line().xp;
p.kill("rifle", true);
check(p.line().xp === xpBeforeHead + 55, "a headshot kill is worth 55 XP");
check(p.line().heads === 1, "headshots are tracked");

// ---- levels and titles ----------------------------------------------------
const lvlBefore = p.line().level;
p.addXp(20000);
c = p.line();
check(c.level > lvlBefore, "XP raises the level", "level " + c.level);
check(events.level.length > 0, "level-ups are emitted");
check(c.title === "MYTHIC", "high level unlocks MYTHIC", c.title);
check(p.titleFor(3) === "SLINGER" && p.titleFor(5) === "BREAKER", "title ladder is ordered");

// ---- daily objective ------------------------------------------------------
p.setDaily("heads");
c = p.line();
check(c.daily.id === "heads" && c.daily.progress === 0, "the daily can be selected for a run");
const xpBeforeDaily = c.xp;
for (let i = 0; i < 6; i++) p.hit("rifle", true);
c = p.line();
check(c.daily.done, "six headshots finish the daily", c.daily.progress + "/" + c.daily.goal);
check(c.xp >= xpBeforeDaily + 150, "finishing the daily pays its bonus");
check(events.achievement.some((a) => a.id === "daily"), "the daily unlock is announced");
p.hit("rifle", true);
check(p.line().masters.rifle.heads === 8, "hits keep counting after the daily is done");

// ---- matches --------------------------------------------------------------
const wins0 = p.line().wins;
p.match(true);
check(p.line().wins === wins0 + 1, "a win is recorded");
check(events.achievement.some((a) => a.id === "win"), "a first series win unlocks an achievement");
const achCount = p.line().achievements.length;
p.match(true);
check(p.line().achievements.length === achCount, "achievements never duplicate");

// ---- persistence ----------------------------------------------------------
const saved = JSON.parse(store.getItem("shatter.progress.v1"));
check(saved && saved.kills === p.line().kills, "the career is written to storage");
const p2 = window.createProgress({ storage: store, now: () => NOW });
check(p2.line().xp === p.line().xp, "a second instance reads the saved XP");
check(p2.line().masters.rifle.kills === p.line().masters.rifle.kills, "mastery survives a reload");

// ---- reset ----------------------------------------------------------------
p2.reset();
const fresh = p2.line();
check(fresh.xp === 0 && fresh.level === 1 && fresh.kills === 0, "reset clears the career");

console.log(passed + " checks passed");
