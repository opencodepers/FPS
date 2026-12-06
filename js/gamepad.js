// Gamepad input: one poll per frame, standard mapping, deadzones on the sticks
// and triggers, edge detection for one-shot actions. Pure DOM API, no Babylon.
(() => {
  "use strict";

  // Standard gamepad mapping (Xbox layout names).
  const B = {
    a: 0, b: 1, x: 2, y: 3,
    lb: 4, rb: 5, lt: 6, rt: 7,
    back: 8, start: 9, l3: 10, r3: 11,
    up: 12, down: 13, left: 14, right: 15,
  };

  const DEAD = 0.18;
  const TRIGGER = 0.35;

  function create(opts) {
    const o = opts || {};
    let dead = o.deadzone == null ? DEAD : o.deadzone;
    let triggerAt = o.trigger == null ? TRIGGER : o.trigger;
    let prev = {};

    // Live tuning from SETTINGS: deadzone and trigger threshold.
    function setOptions(next) {
      const n = next || {};
      if (Number.isFinite(n.deadzone)) dead = Math.max(0.02, Math.min(0.5, n.deadzone));
      if (Number.isFinite(n.trigger)) triggerAt = Math.max(0.05, Math.min(0.95, n.trigger));
      return { deadzone: dead, trigger: triggerAt };
    }

    function pick(list) {
      const pads = list || (typeof navigator !== "undefined" && navigator.getGamepads
        ? navigator.getGamepads() : []);
      for (const p of pads) if (p && p.connected) return p;
      return null;
    }

    function axis(p, i) {
      const raw = (p.axes && p.axes[i]) || 0;
      const v = Math.abs(raw) < dead ? 0 : (raw - Math.sign(raw) * dead) / (1 - dead);
      return Math.max(-1, Math.min(1, v));
    }

    function value(p, i) {
      const b = p.buttons && p.buttons[i];
      if (b == null) return 0;
      if (typeof b === "number") return b;
      if (typeof b.value === "number") return b.value;
      return b.pressed ? 1 : 0;
    }

    function down(p, i) {
      const b = p.buttons && p.buttons[i];
      if (!b) return false;
      if (typeof b === "number") return b > 0.5;
      return !!b.pressed || value(p, i) > triggerAt;
    }

    // One read of the physical pad. No edge state changes here, so the UI can
    // look at the pad without stealing presses from the match.
    function read(p) {
      const held = {
        fire: value(p, B.rt) > triggerAt,
        ads: value(p, B.lt) > triggerAt,
        jump: down(p, B.a),
        slide: down(p, B.b),
        ability: down(p, B.x),
        grenade: down(p, B.y),
        shard: down(p, B.lb),
        finisher: down(p, B.rb),
        interact: down(p, B.r3),
        sprint: down(p, B.l3),
        stats: down(p, B.back),
        start: down(p, B.start),
        slot1: down(p, B.up),
        slot2: down(p, B.right),
        slot3: down(p, B.down),
        slot4: down(p, B.left),
      };
      return {
        connected: true,
        id: p.id || "gamepad",
        move: { x: axis(p, 0), y: axis(p, 1) },
        look: { x: axis(p, 2), y: axis(p, 3) },
        held,
      };
    }

    function neutral() {
      return {
        connected: false, id: null,
        move: { x: 0, y: 0 }, look: { x: 0, y: 0 },
        held: {},
      };
    }

    function poll(list) {
      const p = pick(list);
      if (!p) { prev = {}; return neutral(); }
      const state = read(p);
      const edges = {};
      for (const k of Object.keys(state.held)) edges[k] = state.held[k] && !prev[k];
      prev = state.held;
      return {
        connected: true,
        id: state.id,
        move: state.move,
        look: state.look,
        held: state.held,
        edges,
      };
    }

    // Read-only view for UI: current buttons and sticks, never edges.
    function snapshot(list) {
      const p = pick(list);
      return p ? read(p) : neutral();
    }

    // Rumble where the browser supports it; silent otherwise.
    function rumble(strength, ms) {
      const p = pick();
      if (!p || !p.vibrationActuator) return false;
      try {
        p.vibrationActuator.playEffect("dual-rumble", {
          duration: ms || 120,
          strongMagnitude: Math.max(0, Math.min(1, strength == null ? 0.5 : strength)),
          weakMagnitude: Math.max(0, Math.min(1, (strength == null ? 0.5 : strength) * 0.5)),
        });
        return true;
      } catch (e) {
        return false;
      }
    }

    // A short trigger pulse on ADS, where the browser supports trigger effects.
    function trigger(strength) {
      const p = pick();
      if (!p || !p.vibrationActuator) return false;
      try {
        p.vibrationActuator.playEffect("trigger-rumble", {
          duration: 90,
          startDelay: 0,
          weakMagnitude: Math.max(0, Math.min(1, strength == null ? 0.5 : strength)),
          strongMagnitude: Math.max(0, Math.min(1, strength == null ? 0.5 : strength)),
        });
        return true;
      } catch (e) { return false; }
    }

    return {
      poll, snapshot, rumble, trigger, setOptions, connected: () => !!pick(), MAP: B,
      get deadzone() { return dead; }, get trigger() { return triggerAt; },
    };
  }

  window.createGamepad = create;
  window.SP_PAD_BUTTONS = B;
})();
