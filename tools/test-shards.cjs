// Headless shield/Shard rules: the four cores, the break economy, the
// anti-farm guard, bypass shots and Siphon's leech. Pure logic, no Babylon.
const fs = require("fs"), vm = require("vm");
global.window = global;
vm.runInThisContext(fs.readFileSync("js/shields.js", "utf8"));
const S = global.Shards;

const results = [];
const check = (name, ok, detail = "") => results.push([name, !!ok, detail]);

// Hits needed to break a core with the rifle's 11 damage.
function hitsToBreak(key) {
  const f = S.fighter(key);
  for (let i = 1; i <= 100; i++) {
    const out = S.damage(f, 11, { direct: true });
    if (out.broke) return i;
  }
  return Infinity;
}

// --- core shape -----------------------------------------------------------
check("fracture breaks fastest", hitsToBreak("fracture") < hitsToBreak("aegis"), hitsToBreak("fracture") + " vs " + hitsToBreak("aegis"));
check("bastion breaks slowest", hitsToBreak("bastion") > hitsToBreak("aegis"), hitsToBreak("bastion") + " hits");
check("fracture pays 3 shards", S.fighter("fracture").core.shots === 3);
check("aegis pays 2 shards", S.fighter("aegis").core.shots === 2);
check("bastion pays 1 shard", S.fighter("bastion").core.shots === 1);

// --- shard power ----------------------------------------------------------
const dps = ["fracture", "aegis", "bastion"].map((k) => S.shardDamage(S.fighter(k)));
check("shard power rises with shield weight", dps[0] < dps[1] && dps[1] < dps[2], dps.join(" < "));
check("bastion shard is devastating", S.shardDamage(S.fighter("bastion")) >= S.fighter("bastion").maxHp * 0.7,
  S.shardDamage(S.fighter("bastion")) + " vs " + S.fighter("bastion").maxHp + " hp");

// --- break economy --------------------------------------------------------
{
  const atk = S.fighter("aegis");
  const vic = S.fighter("aegis");
  let out;
  do { out = S.damage(vic, 11, { direct: true }); } while (!out.broke);
  atk.shards += out.earned;
  check("break pays the core's shards", out.earned === 2, "earned=" + out.earned);
  check("shards land on the attacker", atk.shards === 2);
  check("break leaks damage into hp", vic.hp < vic.maxHp, "hp=" + vic.hp);
}

// --- anti-farm ------------------------------------------------------------
{
  const vic = S.fighter("fracture");
  let out;
  do { out = S.damage(vic, 11, { direct: true }); } while (!out.broke);
  check("first break pays", out.earned === 3, "earned=" + out.earned);
  // Same victim, immediately after: the lock is still running.
  vic.shield = vic.maxShield;
  vic.broken = false;
  let second;
  do { second = S.damage(vic, 11, { direct: true }); } while (!second.broke);
  check("repeat break inside the cooldown pays nothing", second.earned === 0, "earned=" + second.earned);
  S.tick(vic, S.BREAK_COOLDOWN + 0.1);
  vic.shield = vic.maxShield;
  vic.broken = false;
  let third;
  do { third = S.damage(vic, 11, { direct: true }); } while (!third.broke);
  check("break after the cooldown pays again", third.earned === 3, "earned=" + third.earned);
}

// --- chip damage cannot be farmed ----------------------------------------
{
  const vic = S.fighter("fracture");
  vic.shield = 8;
  const out = S.damage(vic, 3, { direct: true });
  check("chip damage below the floor never pays", out.earned === 0, "earned=" + out.earned);
  const splash = S.damage(S.fighter("aegis"), 999, { direct: false });
  check("non-direct damage never pays", splash.earned === 0);
}

// --- bypass (the Shard weapon) -------------------------------------------
{
  const vic = S.fighter("bastion");
  const before = vic.shield;
  const out = S.damage(vic, S.shardDamage(vic), { bypass: true });
  check("shard shot ignores the shield", vic.shield === before, "shield=" + vic.shield);
  check("shard shot hits health", vic.hp < vic.maxHp, "hp=" + vic.hp);
  check("bypass cannot break or pay", !out.broke && out.earned === 0);
}

// --- siphon --------------------------------------------------------------
{
  const f = S.fighter("siphon");
  const half = S.damage(f, f.maxShield * 0.6, { direct: true });
  check("siphon pays at half shield", half.earned === 1, "earned=" + half.earned);
  let brk;
  do { brk = S.damage(f, 11, { direct: true }); } while (!brk.broke && f.shield > 0);
  check("siphon pays again at the break", brk.earned === 1, "earned=" + brk.earned);

  const drained = S.fighter("siphon");
  drained.shield = 10;
  S.tick(drained, 5);
  check("siphon does not rebuild on its own", drained.shield === 10, "shield=" + drained.shield);
  const gained = S.leech(drained, 20);
  check("siphon leeches from damage dealt", gained > 0 && drained.shield > 10, "+" + gained.toFixed(1));

  const plain = S.fighter("aegis");
  check("leech is Siphon-only", S.leech(plain, 20) === 0);
}

// --- recharge timing ------------------------------------------------------
{
  const f = S.fighter("aegis");
  S.damage(f, 20, { direct: true });
  const hit = f.shield;
  S.tick(f, 1.0);
  check("aegis holds while the delay runs", Math.abs(f.shield - hit) < 0.01, "shield=" + f.shield.toFixed(1));
  S.tick(f, 4.0);
  check("aegis rebuilds after the delay", f.shield > hit, hit.toFixed(1) + " -> " + f.shield.toFixed(1));
  check("shield never exceeds max", f.shield <= f.maxShield);
}

// --- shard spending -------------------------------------------------------
{
  const f = S.fighter("bastion");
  f.shards = 1;
  const dmg = S.spendShard(f);
  check("spending a shard yields core power", dmg > 0, "dmg=" + dmg);
  check("spending empties the stack", f.shards === 0);
  check("spending with none yields nothing", S.spendShard(f) === 0);
}

// --- report ---------------------------------------------------------------
let failed = 0;
for (const [name, ok, detail] of results) {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  (" + detail + ")" : ""));
}
console.log("\n" + (results.length - failed) + "/" + results.length + " checks passed");
process.exitCode = failed ? 1 : 0;
