// Shield cores and the Shard economy — the rules only. No Babylon, no DOM, so
// tools/test-shards.cjs can drive it headless.
//
// The loop encoded here: your shield is what your enemy farms. Break it and
// they earn Shards; a Shard buys one shot from a weapon that ignores shields
// entirely. Every core trades break-rate against Shard power, so the shield you
// pick is the tempo you play at.
(() => {
  "use strict";

  const HP = 100;
  const SHARD_BASE = 45;       // damage of one Shard shot before the core multiplier
  const MIN_DIRECT = 4;        // chip damage below this cannot earn Shards
  const BREAK_COOLDOWN = 2.0;  // seconds a victim cannot be farmed again
  const EXPOSE_TIME = 2.4;     // after a break, health damage is amplified
  const EXPOSE_MULT = 1.25;
  const SHARD_EXPOSE_MULT = 1.35;
  const CHAIN_WINDOW = 5;      // seconds between breaks that keep a chain
  const LEECH = 0.4;           // Siphon: shield restored per point of shield damage dealt
  const RECOVER_AT = 0.25;     // shield must climb past this fraction to count as up

  const CORES = {
    fracture: {
      key: "fracture",
      name: "FRACTURE",
      tier: "FRAGILE",
      blurb: "Very low capacity, fast rebuild. Breaks easily, so it floods you with charges — but the Shards it pays are weak.",
      role: "Aggressive skirmishers and flankers who want constant tempo.",
      capacity: 34,
      delay: 0.9,      // seconds before the shield starts rebuilding
      rate: 26,        // points per second once it does
      shots: 3,        // Shards earned per break
      power: 0.6,      // Shard damage multiplier
      speed: 1.06,     // movement scale
      regen: true,
      color: "#5fe4ff",
    },
    aegis: {
      key: "aegis",
      name: "AEGIS",
      tier: "BALANCED",
      blurb: "Moderate capacity, standard rebuild. One full charge per full break.",
      role: "Frontline infantry and adaptable mid-range fighters.",
      capacity: 70,
      delay: 3.0,
      rate: 15,
      shots: 2,
      power: 1.0,
      speed: 1.0,
      regen: true,
      color: "#a77aff",
    },
    bastion: {
      key: "bastion",
      name: "BASTION",
      tier: "HEAVY",
      blurb: "Massive capacity, slow rebuild, heavy movement penalty. Takes sustained fire, so it pays rarely — and hugely.",
      role: "Anchors and point defenders who punish overcommitted pushes.",
      capacity: 150,
      delay: 5.5,
      rate: 9,
      shots: 1,
      power: 1.8,
      speed: 0.84,
      regen: true,
      color: "#ffad52",
    },
    siphon: {
      key: "siphon",
      name: "SIPHON",
      tier: "REACTIVE",
      blurb: "Moderate capacity that only rebuilds by dealing damage. Pays a partial Shard at half shield and again at the break.",
      role: "Duelists who thrive in prolonged 1v1 brawls.",
      capacity: 74,
      delay: Infinity,
      rate: 0,
      shots: 1,
      siphonHalf: true,
      power: 1.25,
      speed: 1.0,
      regen: false,
      leech: LEECH,
      color: "#5ad07f",
    },
  };

  function coreOf(key) {
    return CORES[key] || CORES.aegis;
  }

  function fighter(coreKey) {
    const core = coreOf(coreKey);
    return {
      core,
      hp: HP,
      maxHp: HP,
      shield: core.capacity,
      maxShield: core.capacity,
      shards: 0,
      broken: false,
      siphonHalf: false,
      sinceHit: 1e9,  // seconds since the shield last took damage
      farmLock: 0,    // seconds until this victim can earn another break
      exposed: 0,     // seconds left in the post-break damage window
    };
  }

  /**
   * Applies damage. `bypass` is the Shard weapon: it skips the shield, so it
   * never breaks it and never earns Shards for the shooter.
   */
  function damage(f, amount, opts) {
    const o = opts || {};
    const dmg = Math.max(0, Number(amount) || 0);
    const out = { absorbed: 0, leaked: 0, broke: false, earned: 0, killed: false, bypass: !!o.bypass, exposed: false };
    if (dmg <= 0) return out;
    const wasBroken = !!f.broken;

    if (!o.bypass && f.shield > 0) {
      out.absorbed = Math.min(f.shield, dmg);
      f.shield -= out.absorbed;
      f.sinceHit = 0;
      if (!f.broken && f.shield <= 1e-6) {
        f.shield = 0;
        f.broken = true;
        out.broke = true;
      }
      // Siphon pays half-way as well as at the break.
      if (f.core.siphonHalf && !f.siphonHalf && f.shield <= f.maxShield * 0.5) {
        f.siphonHalf = true;
        if (o.direct !== false && dmg >= MIN_DIRECT) out.earned += f.core.shots;
      }
      if (out.broke) out.earned += earn(f, o, dmg);
    }

    out.leaked = dmg - out.absorbed;
    // Once the shell is down, the body is exposed: follow-up health damage is
    // amplified. The breaking hit itself does not get the bonus.
    if (out.leaked > 0 && wasBroken && f.exposed > 0) {
      out.leaked = Math.round(out.leaked * EXPOSE_MULT * 10) / 10;
      out.exposed = true;
    }
    if (out.leaked > 0) {
      f.hp -= out.leaked;
      if (f.hp <= 0) {
        f.hp = 0;
        out.killed = true;
      }
    }
    if (out.broke) f.exposed = EXPOSE_TIME;
    return out;
  }

  // Shards come only from direct enemy weapon damage, and only once per
  // cooldown: traps, splash and chip damage cannot be farmed.
  function earn(f, o, dmg) {
    if (o.direct === false) return 0;
    if (dmg < MIN_DIRECT) return 0;
    if (f.farmLock > 0) return 0;
    f.farmLock = BREAK_COOLDOWN;
    return f.core.shots;
  }

  /** Siphon's leech: rebuild your own shield from the shield damage you dealt. */
  function leech(f, shieldDamage) {
    if (!f.core.leech) return 0;
    const add = Math.max(0, Number(shieldDamage) || 0);
    if (add <= 0) return 0;
    const before = f.shield;
    f.shield = Math.min(f.maxShield, f.shield + add);
    // Climbing back past the halfway mark re-arms the partial payment.
    if (f.shield > f.maxShield * 0.5) f.siphonHalf = false;
    return f.shield - before;
  }

  function tick(f, dt) {
    const step = Math.max(0, Number(dt) || 0);
    if (f.farmLock > 0) f.farmLock = Math.max(0, f.farmLock - step);
    f.sinceHit += step;
    if (f.core.regen && f.shield < f.maxShield && f.sinceHit >= f.core.delay) {
      f.shield = Math.min(f.maxShield, f.shield + f.core.rate * step);
    }
    if (f.exposed > 0) f.exposed = Math.max(0, f.exposed - step);
    if (f.broken && f.shield > f.maxShield * RECOVER_AT) f.broken = false;
  }

  /** Bonus Shards for a break chain: +1 on the second, +2 from the third. */
  function chainBonus(chain) {
    const n = Math.max(1, Math.round(Number(chain) || 1));
    return n >= 3 ? 2 : n === 2 ? 1 : 0;
  }

  function shardDamage(f, exposed) {
    const mult = exposed ? SHARD_EXPOSE_MULT : 1;
    return Math.round(SHARD_BASE * f.core.power * mult);
  }

  /** Spends one Shard. Returns the damage it is worth, or 0 if none were held. */
  function spendShard(f, exposed) {
    if (f.shards <= 0) return 0;
    f.shards -= 1;
    return shardDamage(f, exposed);
  }

  function reset(f, coreKey) {
    const core = coreKey ? coreOf(coreKey) : f.core;
    f.core = core;
    f.hp = HP;
    f.shield = core.capacity;
    f.maxShield = core.capacity;
    f.broken = false;
    f.siphonHalf = false;
    f.sinceHit = 1e9;
    f.farmLock = 0;
    f.exposed = 0;
    f.shards = 0;
    return f;
  }

  window.Shards = {
    CORES, coreOf, fighter, damage, tick, leech, shardDamage, spendShard, reset,
    HP, SHARD_BASE, MIN_DIRECT, BREAK_COOLDOWN,
    EXPOSE_TIME, EXPOSE_MULT, SHARD_EXPOSE_MULT, CHAIN_WINDOW, chainBonus,
  };
})();
