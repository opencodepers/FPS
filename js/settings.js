// Player settings: graphics profile and effects, master volume, mouse look and
// HUD opacity. One saved object, one apply() that pushes the values into the
// quality pipeline, the audio bus, the controller and the document.
(() => {
  "use strict";

  const KEY = "shatter.settings.v1";

  const DEFAULTS = {
    quality: "auto",     // "auto" follows the detected profile
    motionBlur: true,
    shafts: true,
    heat: true,
    volume: 0.5,
    sfx: 1,
    music: 0.3,
    muted: false,
    sensitivity: 1,
    adsSensitivity: 0.85,
    invertY: false,
    padSensitivity: 1,
    padDeadzone: 0.18,
    padTrigger: 0.35,
    hudOpacity: 1,
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Numeric settings and the range each one accepts.
  const RANGES = {
    volume: [0, 1], sfx: [0, 1], music: [0, 1],
    sensitivity: [0.2, 3], adsSensitivity: [0.3, 2],
    padSensitivity: [0.3, 2.5], padDeadzone: [0.05, 0.4], padTrigger: [0.1, 0.8],
    hudOpacity: [0.25, 1],
  };

  function sanitize(raw) {
    const s = Object.assign({}, DEFAULTS);
    if (!raw || typeof raw !== "object") return s;
    if (["auto", "low", "balanced", "ultra"].indexOf(raw.quality) >= 0) s.quality = raw.quality;
    for (const k of ["motionBlur", "shafts", "heat", "muted", "invertY"]) {
      if (typeof raw[k] === "boolean") s[k] = raw[k];
    }
    for (const k of ["volume", "sfx", "music"]) {
      if (Number.isFinite(raw[k])) s[k] = clamp(raw[k], 0, 1);
    }
    for (const k of Object.keys(RANGES)) {
      if (Number.isFinite(raw[k])) s[k] = clamp(raw[k], RANGES[k][0], RANGES[k][1]);
    }
    return s;
  }

  function create(opts) {
    const o = opts || {};
    const store = o.storage !== undefined
      ? o.storage
      : (() => { try { return window.localStorage; } catch (e) { return null; } })();

    // Copy: the defaults object must never be mutated by set().
    let s = Object.assign({}, DEFAULTS);
    try {
      const raw = store && store.getItem(KEY);
      if (raw) s = sanitize(JSON.parse(raw));
      else if (o.autoQuality) s = Object.assign({}, s, { quality: o.autoQuality });
    } catch (e) { s = Object.assign({}, DEFAULTS); }

    const listeners = [];

    function save() {
      try { if (store) store.setItem(KEY, JSON.stringify(s)); } catch (e) { /* quota */ }
    }

    // Push the current values everywhere. Everything is looked up at apply
    // time, so the player and pipeline may not exist yet on the first call.
    function apply() {
      const quality = window.__quality;
      if (quality) {
        const profile = s.quality === "auto"
          ? (window.detectQuality ? window.detectQuality() : "balanced")
          : s.quality;
        if (quality.set) quality.set(profile);
        if (quality.setOptions) {
          const effects = {};
          if (!s.motionBlur) effects.motionBlur = 0;
          if (!s.shafts) effects.shafts = 0;
          if (!s.heat) effects.heat = 0;
          quality.setOptions(effects);
        }
      }
      const audio = window.__audio;
      if (audio) {
        if (audio.setVolume) audio.setVolume(s.volume);
        if (audio.setSfxVolume) audio.setSfxVolume(s.sfx);
        if (audio.setMusicVolume) audio.setMusicVolume(s.music);
        if (audio.setMuted) audio.setMuted(s.muted);
      }
      const player = window.__player;
      if (player) {
        if (player.setSensitivity) player.setSensitivity(s.sensitivity);
        if (player.setAdsSensitivity) player.setAdsSensitivity(s.adsSensitivity);
        if (player.setInvertY) player.setInvertY(s.invertY);
        if (player.setPadSensitivity) player.setPadSensitivity(s.padSensitivity);
      }
      const pads = window.__gamepads;
      if (pads && pads.setOptions) {
        pads.setOptions({ deadzone: s.padDeadzone, trigger: s.padTrigger });
      }
      try {
        if (typeof document !== "undefined" && document.documentElement) {
          document.documentElement.style.setProperty("--hud-opacity", String(s.hudOpacity));
        }
      } catch (e) { /* no document */ }
      for (const fn of listeners) {
        try { fn(get()); } catch (e) { /* a listener must not break settings */ }
      }
      return get();
    }

    function get() {
      return Object.assign({}, s);
    }

    function set(key, value) {
      if (!(key in DEFAULTS)) return get();
      if (key === "quality") {
        if (["auto", "low", "balanced", "ultra"].indexOf(value) < 0) return get();
        s.quality = value;
      } else if (typeof DEFAULTS[key] === "boolean") {
        s[key] = !!value;
      } else if (RANGES[key]) {
        const [lo, hi] = RANGES[key];
        const n = Number(value);
        s[key] = clamp(Number.isFinite(n) ? n : DEFAULTS[key], lo, hi);
      }
      save();
      apply();
      return get();
    }

    function reset() {
      s = Object.assign({}, DEFAULTS);
      save();
      apply();
      return get();
    }

    return { get, set, reset, apply, onChange: (fn) => listeners.push(fn), DEFAULTS, KEY };
  }

  window.createSettings = create;
  window.SP_SETTINGS_DEFAULTS = DEFAULTS;
  window.SP_SETTINGS_KEY = KEY;
})();
