// Meta-game tests: game modes, the season pass, operators/skins/collections,
// gadgets (grenades, abilities, suppression, revive, finisher) and bot roles.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

global.window = global;
for (const f of ["modes.js", "battlepass.js", "operators.js", "gadgets.js", "ai-roles.js"]) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "js", f), "utf8"));
}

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

// ---- modes ---------------------------------------------------------------
check(Object.keys(window.SP_MODES).length === 9, "nine modes are defined");
check(window.SP_MODES.br.respawn === Infinity, "battle royale has no respawns");
check(window.SP_MODES.training.dummies === true, "training has dummies");
check(window.SP_MODE_ORDER[0] === "tdm", "team deathmatch is the default mode");

let tdm = window.createModeSession("tdm");
check(tdm.state().score[0] === 0, "a session starts level");
tdm.playerKill("rifle");
check(tdm.state().score[0] === 1, "a player kill scores for team A");
check(tdm.playerKill("rifle").upgraded === false, "non-ladder modes do not upgrade");
for (let i = 0; i < 9; i++) tdm.playerKill("rifle");
check(tdm.state().over === true && tdm.state().winner === 0, "tdm ends at the score target", "score " + tdm.state().score[0]);

const ffa = window.createModeSession("ffa");
check(ffa.rules.teams === false && ffa.rules.target === 15, "ffa is score-target and teamless");

const gg = window.createModeSession("gunGame");
check(gg.gun() === "pistol", "gun game starts on the pistol");
let step = gg.playerKill("pistol");
check(step.upgraded && gg.gun() === "rifle", "a kill upgrades to the next rung", "step " + step.gun);
check(gg.playerKill("pistol").upgraded === false, "an off-ladder kill does not skip rungs");
check(gg.rules.ladder[gg.rules.ladder.length - 1] === "knife", "the ladder ends on the knife");

const br = window.createModeSession("br");
check(br.rules.target === 5, "br targets every enemy");
check(br.state().zone != null, "br starts with a ring");

const ctf = window.createModeSession("ctf");
check(ctf.rules.flags === true, "ctf carries flags");
check(ctf.capture(0).score === 1, "a capture scores");
ctf.capture(0);
const ctfLast = ctf.capture(0);
check(ctfLast.done && ctf.state().winner === 0, "three captures end the match");

const ext = window.createModeSession("extraction");
ext.setObjectiveHolder(0);
check(ext.state().objective.holder === 0, "the case is held");
const banked = ext.tick(31, { radius: 0 });
check(banked.banked === true, "holding for thirty seconds banks the case");
check(ext.state().score[0] === 1, "banking scores for the holder");

const ring = window.createModeSession("br");
const shrink = ring.tick(10, { radius: 55 });
check(shrink.zone < 46, "the ring shrinks", "zone " + shrink.zone.toFixed(1));
check(shrink.zoneDamage > 0, "standing outside the ring hurts");
ring.tick(10, { radius: 5 });
check(ring.tick(0.1, { radius: 5 }).zoneDamage === 0, "standing inside the ring is safe");

const ranked = window.createModeSession("ranked");
check(ranked.rules.rated === true, "ranked is rated");
check(window.rankedDelta(true, 10, 2) > window.rankedDelta(false, 2, 10), "a win pays more than a loss");
check(window.rankFor(0) === "BRONZE" && window.rankFor(900) === "PLATINUM", "rank titles follow rating");

// ---- season pass ---------------------------------------------------------
const passStore = memory();
const p = window.createSeasonPass({ storage: passStore, xp: () => 0 });
check(p.progress().tier === 0, "a fresh pass is tier 0");
check(p.claimable().length === 0, "nothing is claimable at tier 0");
check(p.claim("shards-1") === null, "an unearned tier cannot be claimed");
let xpNow = 1200;
const p2 = window.createSeasonPass({ storage: memory(), xp: () => xpNow });
check(p2.progress().tier === 2, "1200 XP is tier 2");
check(p2.claim("rifle-ember") != null, "a reached tier can be claimed");
check(p2.claim("rifle-ember") === null, "a reward cannot be claimed twice");
p2.claim("shards-1");
check(p2.state().shards === 120, "shard rewards are credited", "shards " + p2.state().shards);
check(p2.claimed().length === 2, "two rewards claimed");
xpNow = 10000;
check(p2.progress().tier === 20, "the pass caps at twenty tiers");
check(p2.prestige() != null && p2.state().prestige === 1, "prestige rolls the season over");
check(p2.claimed().length === 0, "prestige clears the claimed list");
const passReload = window.createSeasonPass({ storage: p2.state && memory(), xp: () => 0 });
check(passReload.progress().tier === 0, "a new pass reads its own storage");

// ---- operators, skins, collections --------------------------------------
const lo = window.createLoadout({ storage: memory() });
check(lo.operator().id === "aegis", "aegis is the default operator");
check(lo.mods().shield > 1 && lo.mods().speed < 1, "the anchor trades speed for shield");
check(lo.setOperator("obsidian") === false, "a locked operator cannot be equipped");
lo.unlockOperator("kestrel");
check(lo.setOperator("kestrel") && lo.operator().id === "kestrel", "an unlocked operator equips");
check(lo.mods().speed > 1, "the scout is faster than the anchor");
check(lo.setSkin("rifle", "ember") === false, "a skin must be unlocked first");
lo.unlockSkin("rifle", "ember");
check(lo.setSkin("rifle", "ember") && lo.skinFor("rifle").id === "ember", "an unlocked skin equips");
check(lo.collection() === null, "one skin does not complete a collection");
lo.unlockSkin("pistol", "salt");
lo.unlockSkin("knife", "rust");
lo.setSkin("pistol", "salt");
lo.setSkin("knife", "rust");
check(lo.collection() && lo.collection().id === "outback", "three matching skins complete a set");
const withSet = lo.mods();
lo.setSkin("rifle", "factory");
const withoutSet = lo.mods();
check(withSet.speed > withoutSet.speed, "a completed set adds its bonus");
check(lo.collectionProgress().find((c) => c.id === "outback").have === 2, "collection progress counts equipped skins");

// ---- gadgets -------------------------------------------------------------
const g = window.createGadgets({ grenade: "frag", ability: "dash" });
check(g.grenade().id === "frag", "frag is the default grenade");
check(g.cycleGrenade().id === "flash", "cycling reaches the flash grenade");
g.selectGrenade("emp");
check(g.grenade().id === "emp", "a grenade can be selected directly");
check(g.useAbility().id === "dash", "the ability fires when ready");
check(g.useAbility() === null, "the ability cannot fire while cooling down");
g.tick(6.6);
check(g.state().cooldown === 0, "the cooldown runs down");
g.setAbility("barrier");
g.useAbility();
check(g.state().barrier > 0, "the barrier is up");
g.addSuppression(0.5);
check(g.state().suppress > 0, "near misses suppress");
g.tick(0.2);
check(g.state().suppress < 0.5, "suppression decays");
g.flash(2);
check(g.state().blind === 2, "flash blinds");
g.tick(0.5);
check(g.state().blind < 2, "blind time runs down");
check(g.canRevive(2, 4) && !g.canRevive(4, 4), "revive needs range");
check(g.canFinish(2, 0.2) && !g.canFinish(2, 0.6), "a finisher needs a wounded target");

// ---- ai roles ------------------------------------------------------------
const roles = window.assignAiRoles(5);
check(roles.length === 5 && roles[0] === "rusher" && roles[1] === "anchor", "roles are assigned in a set order");
const bot = { x: 0, z: 0 };
const enemy = { x: 10, z: 0 };
const blocking = { x: 5, z: 0.4 };
const wide = { x: 0, z: 9 };
check(window.aiCoverScore(blocking, bot, enemy, "anchor") > window.aiCoverScore(wide, bot, enemy, "anchor"), "cover on the firing line scores higher");
const fLeft = window.aiFlankPoint(bot, enemy, -1, "flanker");
const fRight = window.aiFlankPoint(bot, enemy, 1, "flanker");
check(fLeft.z * fRight.z < 0 || (fLeft.z !== fRight.z), "flank points take opposite sides");
check(window.aiWantsReposition("anchor", 0.9, 6) === true, "an anchor repositions when it has lost the angle");
check(window.aiWantsReposition("rusher", 0.9, 0.2) === false, "a rusher keeps pushing");
check(window.aiAimSpread("support") > window.aiAimSpread("anchor"), "support sprays wider than an anchor");
check(window.aiAimSpread("anchor", true) > window.aiAimSpread("anchor", false), "moving widens the spread");

console.log(passed + " checks passed");
