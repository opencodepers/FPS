// Juice-pass contract tests: the 50 feature ids, the event hooks each system
// must expose, the low-end quality floor and the cache wiring. These are static
// contract checks; the browser smoke run is separate because it needs WebGL.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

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

const juice = read("js/juice-pass.js");
const index = read("index.html");
const grab = read("js/grab.js");
const weapon = read("js/weapon.js");
const audio = read("js/audio.js");
const quality = read("js/quality.js");
const settings = read("js/settings.js");
const world = read("js/world-juice.js");
const feel = read("js/feel.js");
const main = read("js/main.js");
const controller = read("js/controller.js");

const block = juice.match(/const FEATURES = \[([\s\S]*?)\];/);
const ids = block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
check(ids.length === 50, "feature registry has 50 ids", String(ids.length));
check(new Set(ids).size === 50, "feature ids are unique");
check(new Set(ids.map((id) => id.split(".")[0])).size === 6, "features span six groups");
check(ids.includes("tk.perfect-freeze") && ids.includes("perf.potato-tier"), "registry covers TK and perf");

check(/window\.__spTkEvent/.test(juice) && /window\.__spTkEvent\s*=\s*onTk/.test(juice), "TK event bus is exposed");
check(/window\.__spWeaponEvent\s*=\s*onWeapon/.test(juice), "weapon event bus is exposed");
check(/window\.__spHitstop/.test(main) && /stopTimer/.test(main), "main exposes hitstop");
check(/state\.apexHang/.test(controller) && /GRAVITY \* 0\.22/.test(controller), "controller has apex hang");
check(/emit\("perfect"/.test(grab) && /emit\("slamImpact"/.test(grab), "grab emits perfect and slam");
check(/emit\("chargeTier"/.test(grab) && /held\.tier/.test(grab), "grab emits charge tiers once");
check(/emit\("catch"/.test(grab) && /emit\("recall"/.test(grab), "grab emits catch and recall");
check(/emit\("chain"/.test(grab) && /emit\("whiff"/.test(grab), "grab emits chain and whiff");
check(/point\.y \+= Math\.sin\(w \* 1\.6/.test(grab), "held prop wobbles");
check(/mesh\.alpha = heavy \? 0\.55/.test(grab), "trail reads weight class");
check(/we\("shot"/.test(weapon) && /we\("reloadStart"/.test(weapon), "weapon emits shot and reload");
check(/we\("reloadCancel"/.test(weapon) && /we\("melee"/.test(weapon), "weapon emits cancel and melee");
check(/function chargeTier/.test(audio) && /function perfectStreak/.test(audio), "audio has charge and perfect ladder");
check(/function shieldTinnitus/.test(audio) && /function officeAmbience/.test(audio), "audio has stingers and office life");
check(/cardboard: "impact_wood"/.test(audio), "cardboard uses the wood bank");
check(/chargeTier, perfectStreak, chainClack/.test(audio), "audio exports the new cues");
check(/window\.__spWind/.test(world) && /const gain = 0\.55 \+ wind\.gust/.test(world), "world uses one wind clock");
check(/const drops = q && q\.profile === "potato" \? 14/.test(world), "rain drops scale by profile");
check(/profile === "potato" \|\| q\.profile === "low"/.test(feel), "replay is off below LOW");
check(/potato: \{/.test(quality) && /shadowSize: 512/.test(quality), "potato profile exists");
check(/shadowSize: 1024, shadowRefresh: 2/.test(quality), "LOW shadows dropped to 1024 and 2-frame refresh");
check(/const cap = name === "potato" \|\| name === "low" \? 1 : dpr/.test(quality), "LOW caps DPR at 1");
check(/if \(q\.noPost\) return;/.test(quality), "potato skips the post chain");
check(/quality=\(potato\|low/.test(quality), "potato is URL-addressable");
check(/cores <= 2 \|\| h\.mem <= 2/.test(quality), "weak machines auto-detect potato");
check(/\["auto", "potato", "low"/.test(settings), "settings accepts potato");
check(/modes = \["auto", "potato"/.test(read("js/hub.js")), "hub lists potato");
check(/js\/juice-pass\.js\?v=5/.test(index), "juice-pass is loaded");
check(index.indexOf("juice-pass.js") > index.indexOf("world-juice.js"), "juice-pass loads after world juice");

console.log("\nJUICE-PASS " + passed + " checks passed");
