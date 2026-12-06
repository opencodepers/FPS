// Player settings: graphics profile and effects, master volume, mouse look and
// HUD opacity. One saved object, one apply() that pushes the values into the
// quality pipeline, the audio bus, the controller and the document.
(() => {
  "use strict";

  const KEY = "shatter.settings.v1";

  const DEFAULTS = {
    quality: "auto",     // "auto" follows the detected profile
    fov: 74,             // horizontal degrees
    sharpness: 0,        // percent of extra resolve (unsharp) sharpening
    colourblind: "off",  // off | protanopia | deuteranopia | tritanopia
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
    hudScale: 1,
    minimap: true,

    // ---- telekinesis ------------------------------------------------------
    tkHud: true,             // target tag and carry readout
    propMarkers: true,       // a distinct marker when a thrown prop connects
    grabToggle: false,       // false: hold to carry; true: press to carry, press to throw
    carrySway: true,         // the prop lags behind your turn
    carrySensitivity: 1,     // look scale while carrying
    shakeScale: 1,           // screen shake, 0 disables
    streamer: false,         // hide names on the gate and hub

    // ---- combat feedback: hit confirmations -------------------------------
    hitmarkers: true,
    hitScale: 1,
    hitRotation: 0,
    hitDuration: 140,
    hitOpacity: 1,
    hitColor: "#ffd27a",
    hitCritColor: "#ff5468",
    hitShieldColor: "#b58aff",
    hitHeadMarker: true,
    hitElimMarker: true,
    hitSound: true,

    // ---- combat feedback: damage numbers ----------------------------------
    dmgNumbers: true,
    dmgScale: 1,
    dmgDuration: 800,
    dmgAnimation: "pop",       // float | pop | minimal
    dmgColor: "#ff8a1f",
    dmgCritColor: "#ffd27a",
    dmgShieldColor: "#b58aff",
    dmgGrouping: "combined",   // individual | combined
    dmgTotal: true,

    // ---- combat feedback: the rest of the tells ---------------------------
    dmgDirection: true,
    enemyHealth: true,
    shieldBreakFx: true,
    lowHealthWarn: true,
    lowHealthAt: 0.3,
    multikill: true,
    killfeed: true,
    eliminationText: "ELIMINATED",

    // ---- crosshair --------------------------------------------------------
    crosshair: true,
    cxShape: "cross",         // cross | dot | ring | burst
    cxColor: "#fff1dc",
    cxOpacity: 1,
    cxDot: 3,
    cxLength: 8,
    cxThickness: 2,
    cxGap: 9,
    cxOutline: 1,
    cxDynamic: true,
    cxSpread: 1,
    cxAdsScale: 0.8,
    cxAdsColor: "#ffd27a",
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Numeric settings and the range each one accepts.
  const RANGES = {
    fov: [60, 120], sharpness: [0, 100],
    volume: [0, 1], sfx: [0, 1], music: [0, 1],
    sensitivity: [0.2, 3], adsSensitivity: [0.3, 2],
    padSensitivity: [0.3, 2.5], padDeadzone: [0.05, 0.4], padTrigger: [0.1, 0.8],
    hudOpacity: [0.25, 1], hudScale: [0.75, 1.35],
    carrySensitivity: [0.3, 1.5],
    shakeScale: [0, 1],
    hitScale: [0.5, 2], hitRotation: [-45, 45], hitDuration: [60, 400], hitOpacity: [0.2, 1],
    dmgScale: [0.5, 2], dmgDuration: [300, 1600],
    lowHealthAt: [0.1, 0.6],
    cxOpacity: [0.2, 1], cxDot: [0, 8], cxLength: [2, 20], cxThickness: [1, 6],
    cxGap: [2, 30], cxOutline: [0, 3], cxSpread: [0.2, 2.5], cxAdsScale: [0.4, 1.4],
  };

  const COLORS = [
    "hitColor", "hitCritColor", "hitShieldColor",
    "dmgColor", "dmgCritColor", "dmgShieldColor",
    "cxColor", "cxAdsColor",
  ];

  const ENUMS = {
    colourblind: ["off", "protanopia", "deuteranopia", "tritanopia"],
    dmgAnimation: ["float", "pop", "minimal"],
    dmgGrouping: ["individual", "combined"],
    cxShape: ["cross", "dot", "ring", "burst"],
  };

  const BOOLS = [
    "motionBlur", "shafts", "heat", "muted", "invertY",
    "hitmarkers", "hitHeadMarker", "hitElimMarker", "hitSound",
    "dmgNumbers", "dmgTotal",
    "dmgDirection", "enemyHealth", "shieldBreakFx", "lowHealthWarn", "multikill", "killfeed",
    "crosshair", "cxDynamic", "minimap",
    "tkHud", "propMarkers", "grabToggle", "carrySway", "streamer",
  ];

  const COLOR_RE = /^#[0-9a-f]{6}$/i;

  // One-line labels are stored upper case so the HUD can print them as-is.
  function cleanText(v) {
    return String(v == null ? "" : v)
      .replace(/<[^>]*>/g, "")
      .replace(/[<>&\"']/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 16)
      .toUpperCase();
  }

  function sanitize(raw) {
    const s = Object.assign({}, DEFAULTS);
    if (!raw || typeof raw !== "object") return s;
    if (["auto", "potato", "low", "balanced", "ultra", "rtx"].indexOf(raw.quality) >= 0) s.quality = raw.quality;
    for (const k of BOOLS) {
      if (typeof raw[k] === "boolean") s[k] = raw[k];
    }
    for (const k of ["volume", "sfx", "music"]) {
      if (Number.isFinite(raw[k])) s[k] = clamp(raw[k], 0, 1);
    }
    for (const k of Object.keys(RANGES)) {
      if (Number.isFinite(raw[k])) s[k] = clamp(raw[k], RANGES[k][0], RANGES[k][1]);
    }
    for (const k of COLORS) {
      if (typeof raw[k] === "string" && COLOR_RE.test(raw[k])) s[k] = raw[k].toLowerCase();
    }
    for (const k of Object.keys(ENUMS)) {
      if (ENUMS[k].indexOf(raw[k]) >= 0) s[k] = raw[k];
    }
    if (raw.eliminationText != null) {
      const t = cleanText(raw.eliminationText);
      if (t) s.eliminationText = t;
    }
    return s;
  }

  // Every cosmetic value is pushed out as a CSS variable, so the HUD, the
  // crosshair and the hitmarkers react without duplicating the numbers.
  function paint(s, set) {
    set("--hud-opacity", String(s.hudOpacity));
    set("--hud-scale", String(s.hudScale));
    set("--hm-scale", String(s.hitScale));
    set("--hm-rot", s.hitRotation + "deg");
    set("--hm-opacity", String(s.hitOpacity));
    set("--hm-duration", s.hitDuration + "ms");
    set("--hm-color", s.hitColor);
    set("--hm-crit", s.hitCritColor);
    set("--hm-shield", s.hitShieldColor);
    set("--dmg-scale", String(s.dmgScale));
    set("--cx-color", s.cxColor);
    set("--cx-opacity", String(s.cxOpacity));
    set("--cx-dot", s.cxDot + "px");
    set("--cx-len", s.cxLength + "px");
    set("--cx-thick", s.cxThickness + "px");
    set("--cx-gap", s.cxGap + "px");
    set("--cx-outline", s.cxOutline + "px");
    set("--cx-spread", String(s.cxSpread));
    set("--cx-ads-scale", String(s.cxAdsScale));
    set("--cx-ads-color", s.cxAdsColor);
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
    // Effect overrides rebuild the post pipeline, so only push them when the
    // set actually changed. Otherwise every slider tick would rebuild it.
    let effectsTarget = null;
    let effectsSig = "";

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
          const sig = JSON.stringify(effects);
          if (quality !== effectsTarget || sig !== effectsSig) {
            effectsTarget = quality;
            effectsSig = sig;
            quality.setOptions(effects);
          }
        }
        // FOV, sharpening and colour correction have their own live path so a
        // slider drag does not rebuild the whole post chain every tick.
        if (quality.setLook) {
          quality.setLook({ sharpness: s.sharpness, colourblind: s.colourblind });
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
        if (player.setFov) player.setFov(s.fov);
      }
      const pads = window.__gamepads;
      if (pads && pads.setOptions) {
        pads.setOptions({ deadzone: s.padDeadzone, trigger: s.padTrigger });
      }
      try {
        if (typeof document !== "undefined" && document.documentElement) {
          const style = document.documentElement.style;
          paint(s, (k, v) => style.setProperty(k, v));
          const combat = window.__combat;
          if (combat && combat.refresh) combat.refresh();
          const crosshair = window.__crosshair;
          if (crosshair && crosshair.apply) crosshair.apply();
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
        if (["auto", "low", "balanced", "ultra", "rtx"].indexOf(value) < 0) return get();
        s.quality = value;
      } else if (typeof DEFAULTS[key] === "boolean") {
        s[key] = !!value;
      } else if (RANGES[key]) {
        const [lo, hi] = RANGES[key];
        const n = Number(value);
        s[key] = clamp(Number.isFinite(n) ? n : DEFAULTS[key], lo, hi);
      } else if (COLORS.indexOf(key) >= 0) {
        if (typeof value !== "string" || !COLOR_RE.test(value)) return get();
        s[key] = value.toLowerCase();
      } else if (ENUMS[key]) {
        if (ENUMS[key].indexOf(value) < 0) return get();
        s[key] = value;
      } else if (key === "eliminationText") {
        const t = cleanText(value);
        if (t) s.eliminationText = t;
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

    // ---- settings profiles -------------------------------------------------
    // Three named slots, so a player can keep a "competitive" and a "cinematic"
    // setup without rebuilding both by hand. Only known keys are restored, so
    // an old profile can never inject a stale field.
    const PROFILE_KEY = "shatter.settings.profiles.v1";
    function readProfiles() {
      try {
        const raw = localStorage.getItem(PROFILE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.slice(0, 3) : [];
      } catch (e) { return []; }
    }
    function writeProfiles(list) {
      try { localStorage.setItem(PROFILE_KEY, JSON.stringify(list.slice(0, 3))); } catch (e) { /* storage off */ }
    }
    function profiles() {
      const list = readProfiles();
      return [0, 1, 2].map((i) => ({ index: i, saved: !!(list[i] && list[i].saved), savedAt: list[i] ? list[i].savedAt : null }));
    }
    function saveProfile(i) {
      const idx = clamp(Math.round(Number(i) || 0), 0, 2);
      const list = readProfiles();
      list[idx] = { saved: true, savedAt: Date.now(), values: get() };
      writeProfiles(list);
      return true;
    }
    function loadProfile(i) {
      const idx = clamp(Math.round(Number(i) || 0), 0, 2);
      const list = readProfiles();
      const prof = list[idx];
      if (!prof || !prof.values) return false;
      s = Object.assign({}, DEFAULTS);
      for (const key of Object.keys(DEFAULTS)) {
        if (prof.values[key] !== undefined) s[key] = prof.values[key];
      }
      save();
      apply();
      return true;
    }

    return { get, set, reset, apply, onChange: (fn) => listeners.push(fn), profiles, saveProfile, loadProfile, DEFAULTS, KEY, RANGES, COLORS, ENUMS };
  }

  window.createSettings = create;
  window.SP_SETTINGS_DEFAULTS = DEFAULTS;
  window.SP_SETTINGS_KEY = KEY;
})();
