#!/usr/bin/env node
// Headless checks for the systems layer: weapon handling, attachments and saved
// loadouts, match flow, ranked MMR, social/party, weekly challenges, acoustic
// space and the minimap projection. All of it is plain logic, so no Babylon.
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const FILES = [
  "js/handling.js",
  "js/attachments.js",
  "js/matchflow.js",
  "js/competitive.js",
  "js/social.js",
  "js/challenges.js",
  "js/audio-space.js",
  "js/minimap.js",
  "js/ai-roles.js",
  "js/weapon-pose.js",
];

function storage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => Array.from(map.keys())[i] || null,
    get length() { return map.size; },
  };
}

const sandbox = { console, Math, Date, JSON, Set, Map, Object, Array, Number, String, Boolean, isFinite };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const f of FILES) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), sandbox, { filename: f });
}

const H = sandbox.spHandling;
const A = sandbox.SP_ATTACHMENTS;
const room = sandbox.createMatchFlow;
const Comp = sandbox.createCompetitive;
const Soc = sandbox.createSocial;
const Chal = sandbox.createChallenges;
const Space = sandbox.spAudioSpace;
const Map2 = sandbox.spMinimap;
const Pose = sandbox.spWeaponPose;

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass += 1; return; }
  fails.push(name + (extra === undefined ? "" : " — " + JSON.stringify(extra)));
}

// ---------------------------------------------------------------- handling
ok("seven weapon identities", H.ids.length === 7, H.ids);
for (const id of H.ids) {
  const s = H.sheet(id);
  ok("sheet " + id + " has identity", s.name && s.fireMode && s.reload >= 0 && s.ads >= 0);
}
ok("ar is automatic", H.base("ar").fireMode === "auto");
ok("dmr is bolt action", H.base("sniper").fireMode === "bolt");
ok("smg cycles faster than rifle", H.interval("smg") < H.interval("ar"));
ok("burst follow-up is tighter", H.interval("ar", 1) < H.interval("ar", 0));

const tac = H.reloadFor("ar", 12);
const empty = H.reloadFor("ar", 0);
ok("tactical reload is faster", tac.kind === "tactical" && tac.seconds < empty.seconds, { tac, empty });
ok("tactical keeps the chambered round", tac.to === H.base("ar").mag + 1, tac);
ok("empty reload refills the magazine", empty.to === H.base("ar").mag);

const r0 = H.recoilAt("ar", 0);
const r1 = H.recoilAt("ar", 1);
ok("recoil pattern changes per shot", r0.yaw !== r1.yaw);
ok("recoil wraps", H.recoilAt("ar", 8).yaw === H.recoilAt("ar", 0).yaw);
ok("recoil is deterministic", H.recoilAt("ar", 2).pitch === H.recoilAt("ar", 2).pitch);
ok("shotgun kicks hardest", H.recoilAt("shotgun", 0).pitch > H.recoilAt("ar", 0).pitch);
ok("sprinting blocks the trigger", H.canFire("sniper", { sprintFor: 0.1 }).ok === false);
ok("a settled sprint fires", H.canFire("sniper", { sprintFor: 0.5 }).ok === true);
ok("reloading blocks the trigger", H.canFire("ar", { reloading: true, sprintFor: 1 }).reason === "reloading");
ok("forSlot maps the primary", H.forSlot("rifle", "smg") === "smg");
ok("forSlot maps shard to the rifle", H.forSlot("shard", "sniper") === "sniper");

// ---------------------------------------------------------------- attachments
ok("attachment catalogue filters by weapon", A.catalogue("shotgun").every((a) => a.weapons.includes("shotgun")));
ok("suppressor does not fit a knife", A.fits("knife", A.ATTACHMENTS.find((a) => a.id === "suppressor")) === false);
ok("choke fits the shotgun", A.fits("shotgun", A.ATTACHMENTS.find((a) => a.id === "choke")));
const baseAr = H.sheet("ar");
const built = A.statsFor("ar", { muzzle: "compensator", mag: "ext_mag", grip: "vertical" });
ok("compensator cuts recoil", built.recoil.pitch < baseAr.recoil.pitch);
ok("extended mag adds rounds", built.mag === baseAr.mag + 12, { mag: built.mag });
ok("extended mag slows reload", built.reload > baseAr.reload);
ok("attachments are listed", built.attachments.length === 3, built.attachments);
const badFit = A.statsFor("ar", { muzzle: "choke" });
ok("an incompatible attachment is ignored", badFit.attachments.length === 0);

const cmp = A.compare(H.sheet("ar"), H.sheet("smg"));
ok("comparison returns rows", cmp.length >= 6);
ok("comparison marks a winner", cmp.every((r) => r.winner === -1 || r.winner === 0 || r.winner === 1));

const attStore = storage();
const att = sandbox.createAttachments({ storage: attStore });
att.setWeapon("ar");
att.equip("reflex");
att.equip("ext_mag");
ok("equipping a valid attachment works", att.slot().attachments.mag === "ext_mag");
ok("equipping an incompatible attachment fails", att.equip("choke") === false);
att.rename("PUSH");
const att2 = sandbox.createAttachments({ storage: attStore });
ok("loadout survives a reload", att2.slot().name === "PUSH" && att2.slot().attachments.optic === "reflex", att2.slot());
att2.setWeapon("shotgun");
ok("switching weapon drops invalid attachments", !("mag" in att2.slot().attachments) && att2.slot().attachments.optic === "reflex", att2.slot().attachments);
att2.setActive(2);
att2.setWeapon("smg");
ok("three saved loadout slots", att2.listView().length === 3 && att2.listView()[2].active === true);

// ---------------------------------------------------------------- match flow
{
  const flow = room({ warmup: 2, countdown: 2, roundEnd: 2 });
  flow.deploy(1);
  ok("deploy starts warmup", flow.phase() === "warmup");
  ok("warmup cannot start a round", flow.canStart() === false);
  ok("spawn choice sticks", flow.spawn() === 1);
  for (let i = 0; i < 9; i++) flow.tick(0.25);
  ok("warmup leads into the countdown", flow.phase() === "countdown", flow.phase());
  for (let i = 0; i < 10; i++) flow.tick(0.25);
  ok("countdown leads into live", flow.phase() === "live", flow.phase());
  ok("live can start a round", flow.canStart());
  const p = flow.presentation();
  ok("live presentation is quiet", p.tag === "LIVE" && p.title === "");
  flow.endRound(0);
  ok("round end shows the winner", flow.presentation().title === "TEAM A");
  for (let i = 0; i < 10; i++) flow.tick(0.25);
  ok("round end rolls into the next countdown", flow.phase() === "countdown", flow.phase());
  flow.endSeries(true, { mode: "ranked", note: "1200" });
  ok("series end is victory for a win", flow.presentation().title === "VICTORY");
  flow.rematch();
  ok("rematch starts a countdown", flow.phase() === "countdown");
}

// ---------------------------------------------------------------- competitive
ok("even match is a coin flip", Math.abs(sandbox.competitiveExpected(1000, 1000) - 0.5) < 1e-9);
ok("higher rating is favoured", sandbox.competitiveExpected(1400, 1000) > 0.9);
ok("bronze has three divisions", sandbox.competitiveRank(100).divisions === 3 && sandbox.competitiveRank(100).division >= 1);
ok("gold sits at 900", sandbox.competitiveRank(950).name === "GOLD", sandbox.competitiveRank(950));
ok("shattered is the top tier", sandbox.competitiveRank(2400).name === "SHATTERED" && sandbox.competitiveRank(2400).divisions === 1);
ok("rank labels include the division", /GOLD (I|II|III)/.test(sandbox.competitiveRank(1000).label), sandbox.competitiveRank(1000).label);

{
  const comp = Comp({ storage: storage(), now: () => 1700000000000 });
  const first = comp.record({ win: true, kills: 12, deaths: 4 });
  ok("a win pays rating", first.after > first.before && first.delta >= 8, first);
  ok("placement matches are counted", first.placement === true && comp.line().placement === 1);
  ok("streak starts at one", comp.line().streak === 1);
  const loss = comp.record({ win: false, kills: 3, deaths: 9 });
  ok("a loss costs rating", loss.after < loss.before && loss.delta < 0, loss);
  ok("streak resets on a loss", comp.line().streak === 0);
  for (let i = 0; i < 4; i++) comp.record({ win: true });
  ok("five results finish placement", comp.line().placed === true, comp.line().placement);
  ok("history keeps results", comp.line().history.length === 6);
  ok("personal form reads", comp.personal().form.length === 5 && comp.personal().matches === 6);
  const board = comp.leaderboard([{ name: "VIPER", rating: 1800, wins: 40 }, { name: "ECHO", rating: 700 }]);
  ok("leaderboard sorts by rating", board[0].name === "VIPER" && board[0].place === 1, board);
  ok("the player appears on the board", board.some((r) => r.self));
  const season = comp.newSeason(1700000000000 + 1000);
  ok("a new season soft resets", season.started === true && comp.line().placement === 0, season);
}

// ---------------------------------------------------------------- social
{
  const soc = Soc({ storage: storage(), now: () => 1700000000000 });
  ok("add a friend", soc.addFriend("bravo") === true && soc.isFriend("BRAVO"));
  ok("no duplicate friends", soc.addFriend("BRAVO") === false);
  soc.notePlayed("viper", { team: 1 });
  soc.notePlayed("viper");
  ok("recent players count matches", soc.recent()[0].matches === 2, soc.recent());
  for (let i = 0; i < 20; i++) soc.notePlayed("p" + i);
  ok("recent list is capped", soc.recent().length === 12, soc.recent().length);
  const p = soc.createParty("you");
  ok("party has a code", /^[A-Z0-9]{5}$/.test(p.code), p);
  ok("party gains an invite", soc.invite("viper") === true && soc.party().invites.includes("VIPER"));
  ok("invite accepted joins the party", soc.acceptInvite("viper") === true && soc.party().members.includes("VIPER"));
  ok("party code reads from the URL", soc.partyFromUrl("?mp=main&party=" + p.code) === p.code);
  ok("report is recorded", soc.report("viper", "afk") === true && soc.reports().length === 1);
  ok("profile reads a report", soc.profile("viper").reports === 1);
  ok("leaving hands the party over", soc.leaveParty("YOU") && soc.party().leader === "VIPER");
  ok("bad party code is refused", soc.joinParty("!", "x").ok === false);
}

// ---------------------------------------------------------------- challenges
{
  const NOW = Date.UTC(2026, 11, 4, 12);
  ok("week key is stable", Chal({ now: () => NOW }).weekKey(NOW) === Chal({ now: () => NOW }).weekKey(NOW + 3600000));
  const week = Chal({ now: () => NOW, storage: storage() });
  const defs = week.weeklyFor(week.weekKey(NOW));
  ok("three weekly objectives", defs.length === 3 && new Set(defs.map((d) => d.id)).size === 3, defs);
  ok("weekly picks are deterministic", week.weeklyFor("2026-W49").map((d) => d.id).join() === week.weeklyFor("2026-W49").map((d) => d.id).join());

  const line = (n) => ({
    kills: n * 2, heads: n, shatters: n, wins: n, matches: n, level: 12,
    masters: { rifle: { kills: n * 2 }, pistol: { kills: 0 }, knife: { kills: 0 } },
  });
  week.refresh(line(0), NOW);
  const rows = week.refresh(line(12), NOW);
  ok("weekly progress is a delta", rows.every((r) => r.progress <= r.goal), rows);
  const doneRow = rows.find((r) => r.progress >= r.goal);
  ok("a weekly objective can complete", !!doneRow, rows);
  let xp = 0;
  const claim = doneRow ? week.claim(doneRow.id, line(12), (n) => { xp += n; }) : null;
  ok("claiming pays XP once", claim && xp === 220, { claim, xp });
  ok("claiming twice is refused", doneRow ? week.claim(doneRow.id, line(12), () => {}) === false : false);

  const ms = week.milestones(line(60));
  ok("milestones exist", ms.length >= 6);
  ok("an early milestone is done", ms.find((m) => m.id === "k10").done === true);
  ok("a late milestone is not", ms.find((m) => m.id === "k150").done === false);
  let mxp = 0;
  ok("milestone claim pays", week.claimMilestone("k10", line(60), (n) => { mxp += n; }) && mxp === 120);
  ok("prestige needs levels", week.prestige({ level: 9 }).can === false && week.prestige({ level: 10 }).can === true);
  ok("taking prestige raises the bar", week.takePrestige({ level: 10 }) === 1 && week.prestige({ level: 10 }).can === false);
}

// ---------------------------------------------------------------- audio space
ok("sand is sand", Space.materialOf("beach_sand_01") === "sand");
ok("glass is glass", Space.materialOf("windowPane") === "glass");
ok("a crate is wood", Space.materialOf("crate_large") === "wood");
ok("a rail is metal", Space.materialOf("handrail") === "metal");
ok("a wall is concrete", Space.materialOf("wall_east") === "concrete");
ok("island footsteps are sand", Space.stepMaterial("island", "floor") === "sand");
ok("office is a room", Space.zoneFor("office", { x: 0, y: 1, z: 0 }).kind === "room");
ok("island is outdoors", Space.zoneFor("island", { x: 0, y: 1, z: 0 }).kind === "outdoor");
ok("arena outside is outdoors", Space.zoneFor("arena", { x: 40, y: 1, z: 0 }).kind === "outdoor");

const wall = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 3, z: 1 } };
ok("a wall blocks a line", Space.segmentHitsBox({ x: -5, y: 1, z: 0 }, { x: 5, y: 1, z: 0 }, wall) === true);
ok("a side line is clear", Space.segmentHitsBox({ x: -5, y: 1, z: 5 }, { x: 5, y: 1, z: 5 }, wall) === false);
const occluded = Space.occlusion({ x: -5, y: 1, z: 0 }, { x: 5, y: 1, z: 0 }, [wall]);
const clear = Space.occlusion({ x: -5, y: 1, z: 5 }, { x: 5, y: 1, z: 5 }, [wall]);
ok("occlusion reports the wall", occluded.hits === 1 && occluded.muffled);
ok("occlusion quietens the blast", occluded.gain < 1 && occluded.lowpass < 9000);
ok("clear air is unchanged", clear.gain === 1 && clear.lowpass === 9000);

const wh = Space.whizz({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0.5, y: 1, z: 10 });
ok("a passing round whizzes", wh.active === true && wh.distance < 1, wh);
const far = Space.whizz({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 8, y: 1, z: 10 });
ok("a wide round is silent", far.active === false, far);
const behind = Space.whizz({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: -10 });
ok("a round behind is not a whiz", behind.active === false);
ok("suppressor is quieter", Space.loudness("ar", ["suppressor"]).scale < 1);

// ---------------------------------------------------------------- minimap
const proj = Map2.project({ x: 0, z: -22 }, { x: 0, z: 0 }, 44, 50);
ok("north projects up", proj.y < 0 && Math.abs(proj.x) < 0.01, proj);
ok("bearing reads north", proj.bearing === 0, proj);
const edge = Map2.project({ x: 200, z: 0 }, { x: 0, z: 0 }, 44, 50);
ok("far contacts pin to the rim", edge.off === true && Math.abs(Math.hypot(edge.x, edge.y) - 50) < 0.2, edge);
const east = Map2.project({ x: 22, z: 0 }, { x: 0, z: 0 }, 44, 50);
ok("east is right, bearing 90", east.x > 0 && east.bearing === 90, east);

// ---------------------------------------------------------------- bots
ok("a hurt anchor retreats", sandbox.aiShouldRetreat("anchor", 0.2, 10) === true);
ok("a healthy bot holds", sandbox.aiShouldRetreat("anchor", 0.8, 10) === false);
ok("a rusher keeps pushing at 20%", sandbox.aiShouldRetreat("rusher", 0.2, 10) === false);
ok("a dummy never retreats", sandbox.aiShouldRetreat("dummy", 0.1, 5) === false);
const easy = sandbox.aiDifficulty(1, "training");
const hard = sandbox.aiDifficulty(30, "tdm");
ok("training bots are gentler", easy.aim < hard.aim, { easy, hard });
ok("difficulty is bounded", hard.aim <= 1.3 && hard.rate <= 1.3);
ok("grenades only in the band", sandbox.aiNadeReady(12, 0) && !sandbox.aiNadeReady(3, 0) && !sandbox.aiNadeReady(12, 4));

// ---------------------------------------------------------------- presentation
ok("inspect starts and ends neutral", Pose.inspect(0, 1.6).amount === 0 && Pose.inspect(1.6, 1.6).amount < 0.001);
ok("inspect holds the weapon turned", Pose.inspect(0.8, 1.6).amount > 0.9 && Pose.inspect(0.8, 1.6).yaw > 1.5);
ok("inspect lift stays small", Pose.inspect(0.8, 1.6).lift < 0.15);
const reloadPose = Pose.reload(1, 2);
ok("reload dips at the middle", reloadPose.dip > 0.18 && reloadPose.roll > 0.4);
ok("reload is neutral at both ends", Pose.reload(0, 2).dip === 0 && Math.abs(Pose.reload(2, 2).dip) < 1e-6);
ok("raise eases in and finishes", Pose.raise(0, 0.4).amount === 0 && Pose.raise(0.4, 0.4).amount === 1);
ok("shotgun flash is the widest", Pose.flash("shotgun").scale > Pose.flash("smg").scale);
ok("unknown classes fall back", Pose.flash("railgun").scale === Pose.FLASH.default.scale);

// ---------------------------------------------------------------- report
if (fails.length) {
  console.error("FAILED " + fails.length + " of " + (pass + fails.length));
  for (const f of fails) console.error("  ✗ " + f);
  process.exit(1);
}
console.log(pass + " checks passed");
