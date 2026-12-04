// Bot personalities and spatial choices: who pushes, who holds, who flanks, and
// where the nearest cover is. Vectors are plain {x, z} so this runs in Node.
(() => {
  "use strict";

  const ROLES = {
    rusher: { id: "rusher", name: "RUSHER", aggression: 1.3, cover: 0.35, flank: 1.15, patience: 0.4, spread: 2.6 },
    anchor: { id: "anchor", name: "ANCHOR", aggression: 0.75, cover: 0.95, flank: 0.25, patience: 1.6, spread: 1.2 },
    support: { id: "support", name: "SUPPORT", aggression: 1.0, cover: 0.7, flank: 0.6, patience: 1.0, spread: 3.6 },
    flanker: { id: "flanker", name: "FLANKER", aggression: 1.1, cover: 0.5, flank: 1.5, patience: 0.7, spread: 4.2 },
    dummy: { id: "dummy", name: "DUMMY", aggression: 0, cover: 0, flank: 0, patience: 99, spread: 0 },
  };

  const ORDER = ["rusher", "anchor", "support", "flanker"];

  // Deterministic assignment so a squad always has a shape.
  function assignRoles(count) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(ORDER[i % ORDER.length]);
    return out;
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  // How good a cover point is: close to the bot, between it and the enemy, and
  // not so close that the bot hugs the wall it is hiding behind.
  function coverScore(point, bot, enemy, role) {
    if (!point) return -Infinity;
    const toBot = dist(point, bot);
    if (toBot > 14) return -Infinity;
    const toEnemy = dist(point, enemy);
    const direct = dist(bot, enemy) || 1;
    // Cover roughly on the line between the two means it actually blocks.
    const blocking = 1 - Math.min(1, Math.abs(toBot + toEnemy - direct) / direct);
    const r = ROLES[role] || ROLES.support;
    return blocking * 2 + r.cover * 1.5 - toBot * 0.08 - (r.aggression > 1.2 ? toEnemy * 0.03 : 0);
  }

  // A flank point: step sideways off the straight line to the enemy, further for
  // flanker personalities.
  function flankPoint(bot, enemy, side, role) {
    const r = ROLES[role] || ROLES.support;
    const dx = enemy.x - bot.x;
    const dz = enemy.z - bot.z;
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len;
    const pz = dx / len;
    const reach = Math.min(9, 4 + r.flank * 3) * (side < 0 ? -1 : 1);
    const forward = 0.45 + r.aggression * 0.2;
    return {
      x: bot.x + px * reach + (dx / len) * len * forward * 0.35,
      z: bot.z + pz * reach + (dz / len) * len * forward * 0.35,
    };
  }

  // Should this bot break off and reposition? Anchors only when hurt, rushers
  // almost never.
  function wantsReposition(role, healthFrac, sinceSeen) {
    const r = ROLES[role] || ROLES.support;
    if (r.id === "dummy") return false;
    if (healthFrac < 0.35) return true;
    return sinceSeen > r.patience + 1.2;
  }

  // Aim jitter: support sprays widest, anchors are tightest.
  function aimSpread(role, moving) {
    const r = ROLES[role] || ROLES.support;
    return r.spread * 0.01 * (moving ? 1.5 : 1);
  }

  // A hurt bot that is not a rusher breaks contact instead of trading to zero.
  // Distance matters: retreating at range just gives the enemy a free lane.
  function shouldRetreat(role, healthFrac, distanceToEnemy) {
    const r = ROLES[role] || ROLES.support;
    if (r.id === "dummy") return false;
    if (healthFrac > 0.3) return false;
    if (r.id === "rusher" && healthFrac > 0.14) return false;
    return distanceToEnemy < 18;
  }

  // Difficulty scaling: bots get sharper with career level, and TRAINING stays
  // deliberately forgiving. The numbers are small on purpose; a bot that never
  // misses is not difficulty, it is a wall.
  function difficulty(level, mode) {
    const lvl = Math.max(1, Number(level) || 1);
    const aim = mode === "training" ? 0.7 : Math.min(1.3, 0.84 + lvl * 0.012);
    return {
      aim,
      rate: Math.min(1.3, 0.92 + lvl * 0.008),
      aggression: Math.min(1.25, 0.96 + lvl * 0.006),
    };
  }

  // Grenade window: close enough to land, far enough not to suicide.
  function nadeReady(distance, cooldown) {
    return cooldown <= 0 && distance > 7 && distance < 18;
  }

  window.SP_AI_ROLES = ROLES;
  window.aiShouldRetreat = shouldRetreat;
  window.aiDifficulty = difficulty;
  window.aiNadeReady = nadeReady;
  window.assignAiRoles = assignRoles;
  window.aiCoverScore = coverScore;
  window.aiFlankPoint = flankPoint;
  window.aiWantsReposition = wantsReposition;
  window.aiAimSpread = aimSpread;
})();
