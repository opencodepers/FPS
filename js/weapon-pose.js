// Weapon presentation curves.
//
// Inspect, reload and raise are the three moments a held weapon needs a pose
// rather than a number. Keeping the curves here means the weapon stays a state
// machine and the shapes can be tuned (and tested) without a Babylon scene.
//
// All three take seconds since the action began plus its duration, and return
// 0..1 values the weapon applies to the held prop and the camera:
//   inspect  a sway-out, hold, and settle; `yaw` turns the weapon to show it
//   reload   a dip and roll, zero at both ends so it blends with the idle
//   raise    an ease-out for a slot change
(() => {
  "use strict";

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (t) => t * t * (3 - 2 * t);

  function inspect(t, dur) {
    const p = dur > 0 ? clamp(t / dur, 0, 1) : 1;
    // 20% in, a long readable hold, then the last 28% settles back.
    const amount = smooth(clamp(p / 0.2, 0, 1)) * (1 - smooth(clamp((p - 0.72) / 0.28, 0, 1)));
    return {
      amount,
      yaw: amount * Math.PI * 0.72,
      pitch: amount * 0.18,
      roll: amount * 0.34,
      lift: amount * 0.1,
      pull: amount,          // camera distance factor, read by the controller
    };
  }

  function reload(t, dur) {
    const p = dur > 0 ? clamp(t / dur, 0, 1) : 1;
    const s = Math.sin(Math.PI * p);
    return { progress: p, dip: s * 0.2, roll: s * 0.5, tilt: s * 0.26 };
  }

  function raise(t, dur) {
    const p = dur > 0 ? clamp(t / dur, 0, 1) : 1;
    return { amount: 1 - Math.pow(1 - p, 3) };
  }

  // One flash per class: a DMR cracks a long white cone, a shotgun throws a
  // wide orange bloom, an SMG is a small hot spark. `life` scales the flash's
  // 55 ms base, `scale` its billboard size, `tint` the shader colour.
  const FLASH = {
    default: { scale: 0.5, life: 1, tint: "#ffd9a8" },
    rifle: { scale: 0.55, life: 1, tint: "#ffd9a8" },
    ar: { scale: 0.55, life: 1, tint: "#ffd9a8" },
    smg: { scale: 0.38, life: 0.8, tint: "#ffe9b8" },
    shotgun: { scale: 0.95, life: 1.35, tint: "#ffb066" },
    sniper: { scale: 0.8, life: 1.25, tint: "#fff2d8" },
    pistol: { scale: 0.42, life: 0.85, tint: "#ffe0a0" },
  };

  function flash(kind) {
    return Object.assign({}, FLASH.default, FLASH[kind] || null);
  }

  window.spWeaponPose = { inspect, reload, raise, flash, FLASH };
})();
