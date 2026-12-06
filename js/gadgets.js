// Gadgets: grenade types, one tactical ability, suppression, downed/revive and
// finisher eligibility. Pure state, driven by the weapon and battle modules.
(() => {
  "use strict";

  const GRENADES = [
    { id: "frag", name: "FRAG", damage: 118, radius: 4.6, fuse: 1.9, color: "#ff8a3c" },
    { id: "flash", name: "FLASH", blind: 2.2, radius: 7, fuse: 1.5, color: "#fff3b0" },
    { id: "emp", name: "EMP", shield: 70, radius: 6, fuse: 1.7, color: "#7ad4ff" },
    { id: "smoke", name: "SMOKE", smoke: 7.5, radius: 4.5, fuse: 1.2, color: "#cfd6dd" },
    { id: "impact", name: "IMPACT", damage: 92, radius: 3.6, fuse: 0.7, color: "#ff5a3c" },
    { id: "incendiary", name: "INCENDIARY", damage: 104, radius: 4.0, fuse: 1.4, color: "#ff7a2d" },
  ];

  const ABILITIES = {
    dash: { id: "dash", name: "DASH", cooldown: 6.5, distance: 7.5 },
    barrier: { id: "barrier", name: "BARRIER", cooldown: 14, duration: 5, radius: 2.2 },
    pulse: { id: "pulse", name: "PULSE", cooldown: 11, radius: 12, mark: 4 },
  };

  const REVIVE = { time: 2.2, range: 2.4, hp: 45 };
  const SUPPRESS = { decay: 1.6, max: 1 };
  const FINISHER = { range: 2.6, window: 3 };

  function create(opts) {
    const o = opts || {};
    let grenadeIndex = Math.max(0, GRENADES.findIndex((g) => g.id === (o.grenade || "frag")));
    let abilityId = ABILITIES[o.ability] ? o.ability : "dash";
    let suppress = 0;
    let blind = 0;
    let cooldown = 0;
    let barrier = 0;
    let marked = 0;

    const grenade = () => GRENADES[grenadeIndex];

    function cycleGrenade() {
      grenadeIndex = (grenadeIndex + 1) % GRENADES.length;
      return grenade();
    }

    function selectGrenade(id) {
      const idx = GRENADES.findIndex((g) => g.id === id);
      if (idx < 0) return false;
      grenadeIndex = idx;
      return true;
    }

    function ability() {
      return ABILITIES[abilityId];
    }

    function setAbility(id) {
      if (!ABILITIES[id]) return false;
      abilityId = id;
      cooldown = 0;
      return true;
    }

    function useAbility() {
      const a = ability();
      if (cooldown > 0) return null;
      cooldown = a.cooldown;
      if (a.id === "barrier") barrier = a.duration;
      if (a.id === "pulse") marked = a.mark;
      return a;
    }

    // Near-miss and sustained fire raise suppression: the HUD shakes, accuracy
    // drifts, and it decays as soon as the fire stops.
    function addSuppression(n) {
      suppress = Math.min(SUPPRESS.max, suppress + (n == null ? 0.25 : n));
      return suppress;
    }

    function flash(seconds) {
      blind = Math.max(blind, seconds == null ? 2.2 : seconds);
      return blind;
    }

    // A prop kill pays part of the ability back. Never below zero, so the
    // next use still has to be earned by the clock.
    function refund(pct) {
      const a = ability();
      cooldown = Math.max(0, cooldown - a.cooldown * (pct == null ? 0.25 : pct));
      return cooldown;
    }

    function tick(dt) {
      if (cooldown > 0) cooldown = Math.max(0, cooldown - dt);
      if (barrier > 0) barrier = Math.max(0, barrier - dt);
      if (marked > 0) marked = Math.max(0, marked - dt);
      if (blind > 0) blind = Math.max(0, blind - dt);
      suppress = Math.max(0, suppress - SUPPRESS.decay * dt);
      return { cooldown, barrier, marked, blind, suppress };
    }

    return {
      grenades: () => GRENADES.slice(),
      abilities: () => Object.values(ABILITIES),
      refund,
      grenade, cycleGrenade, selectGrenade,
      ability, setAbility, useAbility,
      addSuppression, flash, tick,
      canRevive: (dist, downTime) => dist != null && dist <= REVIVE.range && downTime != null && downTime <= 12,
      canFinish: (dist, hpFrac) => dist != null && dist <= FINISHER.range && hpFrac != null && hpFrac <= 0.25,
      state: () => ({ grenade: grenade().id, ability: abilityId, cooldown, barrier, marked, blind, suppress }),
      REVIVE, FINISHER, GRENADES, ABILITIES,
    };
  }

  window.createGadgets = create;
  window.SP_GRENADES = GRENADES;
  window.SP_ABILITIES = ABILITIES;
  window.SP_REVIVE = REVIVE;
})();
