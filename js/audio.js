// Audio: one WebAudio bus for the whole match. Real CC0 foley from Kenney
// (footsteps, impacts, glass, punches) where a sample exists, and synthesised
// gunshots/explosions/whizzes where it does not, so the game never waits on a
// download and works with the audio folder missing.
//
// Classic script: exposes window.createAudio and never throws without a
// WebAudio implementation.
(() => {
  "use strict";

  const BASE = "audio/";
  // Every group is a random pick, so repeated shots are not the same file.
  const SAMPLES = {
    step_concrete: ["step_concrete_1.ogg", "step_concrete_2.ogg", "step_concrete_3.ogg"],
    step_wood: ["step_wood_1.ogg", "step_wood_2.ogg"],
    step_sand: ["step_sand_1.ogg", "step_sand_2.ogg"],
    impact_metal: ["impact_metal_1.ogg", "impact_metal_2.ogg"],
    impact_stone: ["impact_stone_1.ogg", "impact_stone_2.ogg"],
    impact_wood: ["impact_wood_1.ogg", "impact_wood_2.ogg"],
    impact_sand: ["impact_sand_1.ogg"],
    hit_flesh: ["hit_flesh_1.ogg"],
    hit_shield: ["hit_shield_1.ogg"],
    shatter: ["shatter_1.ogg"],
  };
  const IMPACT_SAMPLE = {
    metal: "impact_metal",
    stone: "impact_stone",
    wood: "impact_wood",
    sand: "impact_sand",
    body: "impact_stone",
    wall: "impact_stone",
    glass: "impact_metal",
    cardboard: "impact_wood",
    plastic: "impact_metal",
  };
  // Concrete / wood / sand reuse the footstep groups.
  const STEP_SAMPLE = {
    concrete: "step_concrete",
    metal: "impact_metal",
    wood: "step_wood",
    sand: "step_sand",
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MAX_VOICES = 28;

  function create(scene, camera) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    let ctx = null;
    let master = null;
    let noiseBuf = null;
    let muted = false;
    let volume = 0.5;
    let voices = 0;
    // One-shots share a voice cap. A pile of simultaneous impacts should thin
    // out, not clip the master bus into a buzz.
    function takeVoice(dur) {
      if (voices >= MAX_VOICES) return false;
      voices++;
      setTimeout(() => { voices = Math.max(0, voices - 1); }, Math.max(50, (dur || 0.2) * 1000));
      return true;
    }
    // Channels: effect bus and a slow music bed, both under the master gain.
    let sfxBus = null;
    let musicBus = null;
    let sfxVolume = 1;
    let musicVolume = 0.3;
    // Room tail on a parallel send: a short feedback delay, tuned by
    // js/audio-space.js from the map and the listener's position.
    let roomDelay = null;
    let roomFeedback = null;
    let roomTone = null;
    let roomWet = null;
    let lowFilter = null;
    let spaceKind = "outdoor";
    let music = null;
    const bank = {};       // group -> [AudioBuffer]
    const last = {};       // gate timestamps
    const tmpA = new BABYLON.Vector3();
    const tmpB = new BABYLON.Vector3();
    const tmpC = new BABYLON.Vector3();

    function init() {
      if (ctx) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.28;
      master.connect(comp);
      comp.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = sfxVolume;
      sfxBus.connect(master);
      musicBus = ctx.createGain();
      musicBus.gain.value = musicVolume;
      musicBus.connect(master);
      // The send is fed post-bus so every effect shares one room.
      roomDelay = ctx.createDelay(0.5);
      roomDelay.delayTime.value = 0.07;
      roomFeedback = ctx.createGain();
      roomFeedback.gain.value = 0.22;
      roomTone = ctx.createBiquadFilter();
      roomTone.type = "lowpass";
      roomTone.frequency.value = 4200;
      roomWet = ctx.createGain();
      roomWet.gain.value = 0.1;
      sfxBus.connect(roomDelay);
      roomDelay.connect(roomTone);
      roomTone.connect(roomFeedback);
      roomFeedback.connect(roomDelay);
      roomTone.connect(roomWet);
      roomWet.connect(master);
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.2), ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      loadSamples();
    }

    function unlock() {
      init();
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      // The saved mix could not be applied before the context existed.
      const s = window.__settings && window.__settings.get ? window.__settings.get() : null;
      if (s) {
        setVolume(s.volume);
        setSfxVolume(s.sfx);
        setMusicVolume(s.music);
        setMuted(s.muted);
      } else if (musicVolume > 0) {
        startMusic();
      }
    }
    // Browsers only allow audio after a gesture: the first click or key starts
    // the context, and every later call rides on it.
    addEventListener("pointerdown", unlock, true);
    addEventListener("keydown", unlock, true);
    addEventListener("touchstart", unlock, true);

    function loadSamples() {
      if (!ctx || typeof fetch !== "function") return;
      for (const group of Object.keys(SAMPLES)) {
        for (const file of SAMPLES[group]) {
          fetch(BASE + file)
            .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing"))))
            .then((buf) => ctx.decodeAudioData(buf))
            .then((decoded) => {
              (bank[group] || (bank[group] = [])).push(decoded);
            })
            .catch(() => { /* synth fallback covers it */ });
        }
      }
    }

    // Distance and stereo position relative to the camera, so a shot from the
    // left is heard on the left.
    function space(pos) {
      if (!pos || !camera) return { gain: 1, pan: 0 };
      const fwd = camera.getDirection(BABYLON.Axis.Z);
      fwd.y = 0;
      if (fwd.lengthSquared() < 1e-5) return { gain: 1, pan: 0 };
      fwd.normalize();
      const right = tmpB.set(fwd.z, 0, -fwd.x);
      const to = tmpA.copyFrom(pos).subtract(camera.position);
      const dist = to.length();
      const flat = tmpC.set(to.x, 0, to.z);
      if (flat.lengthSquared() < 1e-5) return { gain: 1, pan: 0 };
      flat.normalize();
      return {
        gain: 1 / (1 + dist * 0.15),
        pan: clamp(BABYLON.Vector3.Dot(flat, right), -1, 1) * 0.8,
      };
    }

    function output(gain, pan) {
      const g = ctx.createGain();
      g.gain.value = gain;
      const bus = sfxBus || master;
      if (ctx.createStereoPanner && pan) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p);
        p.connect(bus);
      } else {
        g.connect(bus);
      }
      return g;
    }

    function sample(group, opts) {
      if (!ctx || muted) return false;
      const list = bank[group];
      if (!list || !list.length) return false;
      const o = opts || {};
      const sp = space(o.pos);
      const src = ctx.createBufferSource();
      src.buffer = list[(Math.random() * list.length) | 0];
      src.playbackRate.value = o.rate || (0.94 + Math.random() * 0.12);
      src.connect(output((o.vol == null ? 1 : o.vol) * sp.gain, sp.pan));
      src.start(ctx.currentTime + (o.delay || 0));
      return true;
    }

    function noise(opts) {
      if (!ctx || muted) return;
      const o = opts;
      if (!takeVoice(o.dur)) return;
      const sp = o.pos ? space(o.pos) : { gain: 1, pan: 0 };
      const t = ctx.currentTime + (o.delay || 0);
      const dur = o.dur || 0.2;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = o.type || "bandpass";
      f.frequency.setValueAtTime(o.f0 || 1200, t);
      if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f1), t + dur);
      f.Q.value = o.q == null ? 0.8 : o.q;
      const g = ctx.createGain();
      const peak = (o.gain == null ? 0.4 : o.gain) * sp.gain;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + (o.attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(output(1, sp.pan));
      // Long sounds (blasts) start at the top of the buffer, short ones take a
      // random offset so repeated impacts do not phase into one another.
      src.start(t, dur > 0.5 ? 0 : Math.random() * 0.25, dur + 0.05);
    }

    function tone(opts) {
      if (!ctx || muted) return;
      const o = opts;
      if (!takeVoice(o.dur)) return;
      const sp = o.pos ? space(o.pos) : { gain: 1, pan: 0 };
      const t = ctx.currentTime + (o.delay || 0);
      const dur = o.dur || 0.2;
      const osc = ctx.createOscillator();
      osc.type = o.type || "sine";
      osc.frequency.setValueAtTime(o.f0 || 120, t);
      if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(16, o.f1), t + dur);
      const g = ctx.createGain();
      const peak = (o.gain == null ? 0.3 : o.gain) * sp.gain;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(output(1, sp.pan));
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    function gate(name, ms) {
      const now = performance.now();
      if (last[name] && now - last[name] < ms) return false;
      last[name] = now;
      return true;
    }

    // ---- weapons ---------------------------------------------------------
    function shot(kind, pos) {
      if (!ctx || muted) return;
      if (kind === "pistol") {
        noise({ pos, dur: 0.14, type: "bandpass", f0: 2400, f1: 700, q: 0.7, gain: 0.8 });
        noise({ pos, dur: 0.045, type: "highpass", f0: 4200, gain: 0.35 });
        tone({ pos, type: "square", f0: 190, f1: 70, dur: 0.1, gain: 0.3 });
      } else {
        noise({ pos, dur: 0.19, type: "bandpass", f0: 1600, f1: 420, q: 0.6, gain: 0.9 });
        noise({ pos, dur: 0.055, type: "highpass", f0: 3600, gain: 0.3 });
        tone({ pos, type: "triangle", f0: 120, f1: 44, dur: 0.17, gain: 0.5 });
      }
    }

    function knife(pos) {
      if (!ctx || muted) return;
      noise({ pos, dur: 0.2, type: "bandpass", f0: 900, f1: 2600, q: 1.4, gain: 0.24, attack: 0.03 });
    }

    function throwNade(pos) {
      noise({ pos, dur: 0.16, type: "bandpass", f0: 700, f1: 320, q: 1.2, gain: 0.2 });
    }

    function bounce(pos) {
      if (!gate("bounce", 90)) return;
      if (sample("impact_metal", { pos, vol: 0.28, rate: 1.5 })) return;
      noise({ pos, dur: 0.09, type: "bandpass", f0: 1800, f1: 900, q: 2, gain: 0.2 });
    }

    // `occ` is the occlusion result from js/audio-space.js: a blast behind a wall
    // keeps its low end and loses the crack that carries.
    function explosion(pos, occ) {
      if (!ctx || muted) return;
      const o = occ || {};
      const gain = o.gain == null ? 1 : Math.max(0.05, Math.min(1, o.gain));
      const top = o.lowpass && o.lowpass < 9000 ? Math.min(900, o.lowpass * 0.12) : 900;
      noise({ pos, dur: 1.15, type: "lowpass", f0: top, f1: 70, q: 0.9, gain: 0.95 * gain });
      noise({ pos, dur: 0.4, type: "bandpass", f0: 320, q: 0.5, gain: 0.55 * gain });
      tone({ pos, type: "sine", f0: 84, f1: 26, dur: 0.9, gain: 0.8 * gain });
    }

    function whiz(pos) {
      if (!gate("whiz", 55)) return;
      noise({ pos, dur: 0.22, type: "bandpass", f0: 2600, f1: 700, q: 4.5, gain: 0.32, attack: 0.02 });
    }

    function impact(kind, pos) {
      if (!gate("impact", 35)) return;
      const group = IMPACT_SAMPLE[kind] || "impact_stone";
      if (sample(group, { pos, vol: 0.5, rate: 0.9 + Math.random() * 0.25 })) return;
      noise({ pos, dur: 0.1, type: "bandpass", f0: 1600, f1: 600, q: 1.2, gain: 0.25 });
    }

    function hit(kind) {
      if (kind === "shield") {
        if (sample("hit_shield", { vol: 0.7 })) return;
        tone({ type: "triangle", f0: 880, f1: 520, dur: 0.09, gain: 0.16 });
      } else if (sample("hit_flesh", { vol: 0.85, rate: kind === "head" ? 1.12 : 1 })) {
        return;
      } else {
        noise({ dur: 0.07, type: "bandpass", f0: 700, q: 1.4, gain: 0.25 });
      }
    }

    function shatter(pos) {
      if (sample("shatter", { pos, vol: 0.75, rate: 0.95 + Math.random() * 0.2 })) return;
      noise({ pos, dur: 0.35, type: "highpass", f0: 2200, gain: 0.3 });
    }

    // Tactical reloads are shorter and keep the chambered round; an empty
    // reload adds the charging handle. The weapon passes its own identity, so a
    // shotgun and a DMR do not share one magazine sound.
    function reload(kind) {
      if (!ctx || muted) return;
      const empty = kind === "empty";
      const pitch = kind === "shotgun" ? 0.82 : kind === "sniper" ? 0.9 : 1;
      noise({ dur: 0.05, type: "highpass", f0: 2600 * pitch, gain: 0.22 });
      noise({ dur: 0.06, type: "highpass", f0: 1900 * pitch, gain: 0.2, delay: empty ? 0.55 : 0.4 });
      noise({ dur: 0.05, type: "highpass", f0: 3200 * pitch, gain: 0.26, delay: empty ? 1.05 : 0.72 });
      if (empty) {
        tone({ type: "triangle", f0: 320, f1: 190, dur: 0.09, gain: 0.12, delay: 1.12 });
        noise({ dur: 0.07, type: "bandpass", f0: 2400, f1: 1200, q: 2.4, gain: 0.14, delay: 1.2 });
      }
    }

    function reloadFor(weapon, kind) {
      const w = String(weapon || "ar");
      const flavour = w === "shotgun" ? "shotgun" : w === "sniper" ? "sniper" : kind === "empty" ? "empty" : "tactical";
      reload(flavour);
    }

    function switchTo() {
      if (!ctx || muted) return;
      noise({ dur: 0.045, type: "highpass", f0: 3000, gain: 0.22 });
      noise({ dur: 0.05, type: "bandpass", f0: 1400, q: 2, gain: 0.16, delay: 0.09 });
    }

    function step(kind, pos) {
      if (!gate("step", 60)) return;
      const group = STEP_SAMPLE[kind] || "step_concrete";
      if (sample(group, { pos, vol: 0.42, rate: 0.92 + Math.random() * 0.16 })) return;
      noise({ pos, dur: 0.08, type: "lowpass", f0: 900, gain: 0.18 });
    }

    // Pixel dissolve: a short high shimmer, like the body turning to static.
    function dissolve(pos) {
      if (!ctx || muted) return;
      noise({ pos, dur: 0.5, type: "bandpass", f0: 1800, f1: 5200, q: 3, gain: 0.14, attack: 0.05 });
      noise({ pos, dur: 0.3, type: "highpass", f0: 3000, gain: 0.1, delay: 0.1 });
    }

    function hurt() {
      if (!gate("hurt", 120)) return;
      if (sample("hit_flesh", { vol: 0.7, rate: 0.82 })) return;
      tone({ type: "sine", f0: 90, f1: 55, dur: 0.16, gain: 0.3 });
    }

    // ---- combat feedback --------------------------------------------------
    // Hit confirmation: a short tick that rises in pitch with the quality of
    // the hit, so body, head and shield reads are distinguishable without a
    // sample bank.
    function confirm(kind) {
      if (!ctx || muted) return;
      if (!gate("confirm", 35)) return;
      if (kind === "crit") {
        tone({ type: "square", f0: 1180, f1: 1560, dur: 0.055, gain: 0.075 });
      } else if (kind === "shield") {
        tone({ type: "triangle", f0: 740, f1: 620, dur: 0.07, gain: 0.08 });
      } else if (kind === "elim") {
        tone({ type: "triangle", f0: 620, f1: 940, dur: 0.16, gain: 0.14 });
        tone({ type: "sine", f0: 940, f1: 1240, dur: 0.2, gain: 0.1, delay: 0.07 });
      } else {
        tone({ type: "sine", f0: 980, f1: 900, dur: 0.045, gain: 0.06 });
      }
    }

    function elim(streak) {
      if (!ctx || muted) return;
      const n = Math.max(1, Math.min(4, streak || 1));
      for (let i = 0; i < n; i++) {
        tone({ type: "triangle", f0: 520 + i * 180, f1: 700 + i * 180, dur: 0.12, gain: 0.1, delay: i * 0.07 });
      }
    }

    function lowHp() {
      if (!ctx || muted) return;
      if (!gate("lowhp", 1600)) return;
      tone({ type: "sine", f0: 190, f1: 120, dur: 0.22, gain: 0.13 });
    }

    function shieldBreak() {
      if (!ctx || muted) return;
      noise({ dur: 0.32, type: "highpass", f0: 2400, f1: 5200, gain: 0.24, attack: 0.01 });
      tone({ type: "triangle", f0: 1320, f1: 420, dur: 0.26, gain: 0.16 });
    }

    // Duck the whole mix under a big moment, then bring it back.
    function duck(ms, depth) {
      if (!ctx || !master || muted) return false;
      const t = ctx.currentTime;
      const to = Math.max(0.0001, volume * (depth == null ? 0.55 : depth));
      try {
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(to, t + 0.02);
        master.gain.linearRampToValueAtTime(volume, t + (ms == null ? 180 : ms) / 1000);
      } catch (e) { /* context closed */ }
      return true;
    }

    // A kill chime: each operator owns a base note, each chain link steps up.
    function killChime(operatorId, streak) {
      if (!ctx || muted) return false;
      const bases = { aegis: 392, kestrel: 494, vane: 349, nomad: 440, halcyon: 523, obsidian: 294 };
      const base = bases[operatorId] || 440;
      const step = Math.max(0, (streak || 1) - 1) * 46;
      tone({ type: "triangle", f0: base + step, f1: base + step + 60, dur: 0.14, gain: 0.11 });
      tone({ type: "sine", f0: base * 1.5 + step, f1: base * 1.5 + step, dur: 0.2, gain: 0.06, delay: 0.05 });
      return true;
    }

    // A room tone bed: 58 Hz plus a breath of filtered noise, looped.
    let roomSrc = null, roomNoise = null, roomGain = null;
    function roomBed(on) {
      if (!ctx || muted) return false;
      if (!on) {
        if (roomGain) { try { roomGain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4); } catch (e) {} }
        const src = roomSrc, n = roomNoise, g = roomGain;
        roomSrc = roomNoise = roomGain = null;
        setTimeout(() => { try { src && src.stop(); n && n.stop(); g && g.disconnect(); } catch (e) {} }, 500);
        return true;
      }
      if (roomSrc) return true;
      roomGain = ctx.createGain();
      roomGain.gain.value = 0.014;
      roomGain.connect(master);
      roomSrc = ctx.createOscillator();
      roomSrc.type = "sine";
      roomSrc.frequency.value = 58;
      roomSrc.connect(roomGain);
      roomSrc.start();
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + (Math.random() * 2 - 1) * 0.02) * 0.985; d[i] = last; }
      roomNoise = ctx.createBufferSource();
      roomNoise.buffer = buf; roomNoise.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 240;
      const ng = ctx.createGain(); ng.gain.value = 0.05;
      roomNoise.connect(lp); lp.connect(ng); ng.connect(roomGain);
      roomNoise.start();
      return true;
    }

    function bell() {
      if (!ctx || muted) return false;
      tone({ type: "triangle", f0: 880, f1: 880, dur: 0.8, gain: 0.14 });
      tone({ type: "sine", f0: 1320, f1: 1310, dur: 0.7, gain: 0.08, delay: 0.02 });
      return true;
    }

    function casing(pos) {
      if (!ctx || muted) return false;
      return tone({ type: "square", f0: 1500 + Math.random() * 700, f1: 700, dur: 0.05, gain: 0.035, pos });
    }

    // Effort: a short, low grunt under a jump or a heavy landing.
    function effort(kind, strength) {
      if (!ctx || muted) return false;
      const k = Math.max(0.2, Math.min(1, strength == null ? 0.5 : strength));
      noise({ dur: kind === "land" ? 0.16 : 0.1, type: "bandpass", f0: kind === "land" ? 240 : 320, q: 1.1, gain: 0.05 * k });
      return true;
    }

    // Distant battle bed: far rifle cracks at a lazy cadence.
    let ambTimer = 0;
    function ambience(on) {
      if (!ctx) return false;
      if (!on) { clearTimeout(ambTimer); ambTimer = 0; return true; }
      if (ambTimer) return true;
      const tick = () => {
        if (!ctx || muted) { ambTimer = setTimeout(tick, 2000); return; }
        const a = Math.random() * Math.PI * 2;
        const d = 22 + Math.random() * 14;
        noise({ dur: 0.12, type: "lowpass", f0: 420, gain: 0.05,
          pos: { x: Math.cos(a) * d, y: 1.4, z: Math.sin(a) * d } });
        ambTimer = setTimeout(tick, 1500 + Math.random() * 3200);
      };
      ambTimer = setTimeout(tick, 1200);
      return true;
    }

    // A short breath under sustained sprinting.
    function breath() {
      if (!ctx || muted) return false;
      noise({ dur: 0.24, type: "bandpass", f0: 520, q: 0.9, gain: 0.045 });
      return true;
    }

    // ---- telekinesis -----------------------------------------------------
    // A low hum while a prop is held: the weight sets the pitch, so a crate and
    // a desk are heard before they are seen. One oscillator, faded in and out.
    let carry = null;
    function carryStart(kind) {
      if (!ctx || muted) return false;
      carryStop();
      const hz = kind === "heavy" ? 46 : kind === "light" ? 88 : 64;
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = hz;
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 300;
      f.Q.value = 3.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.045, ctx.currentTime + 0.12);
      o.connect(f);
      f.connect(g);
      g.connect(sfxBus || master);
      o.start();
      carry = { o, f, g };
      return true;
    }

    function carryStop() {
      if (!carry) return false;
      const c = carry;
      carry = null;
      try {
        c.g.gain.cancelScheduledValues(ctx.currentTime);
        c.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04);
        c.o.stop(ctx.currentTime + 0.18);
      } catch (e) { /* already stopped */ }
      return true;
    }

    // The throw itself: a short air cut, heavier for a heavy prop.
    function throwProp(kind, pos) {
      if (!ctx || muted) return false;
      const heavy = kind === "heavy";
      noise({ pos, dur: heavy ? 0.26 : 0.18, type: "bandpass", f0: heavy ? 900 : 1600, f1: 220, q: 1.4, gain: heavy ? 0.4 : 0.3, attack: 0.01 });
      if (heavy) tone({ pos, type: "sine", f0: 120, f1: 48, dur: 0.22, gain: 0.22 });
      return true;
    }

    function whoosh(pos) {
      if (!ctx || muted) return false;
      noise({ pos, dur: 0.22, type: "bandpass", f0: 2200, f1: 300, q: 1.6, gain: 0.28, attack: 0.01 });
      return true;
    }

    // A thrown prop landing: a body weight under the material sample. `body`
    // means it hit a fighter, so it also gets the flesh confirm.
    function propThump(kind, pos) {
      if (!ctx || muted) return false;
      if (kind === "body") hit("normal");
      else if (kind) impact(kind, pos);
      noise({ pos, dur: 0.18, type: "lowpass", f0: 340, f1: 90, q: 0.8, gain: 0.5 });
      tone({ pos, type: "sine", f0: 96, f1: 36, dur: 0.24, gain: 0.32 });
      return true;
    }

    // ---- juice pass: charge, chain, catch and whiff ----------------------
    // Charge is heard before it is seen: three steps per weight, each one a
    // tighter, brighter interval. Crossing 100% adds the octave.
    function chargeTier(kind, tier) {
      if (!ctx || muted) return false;
      const base = kind === "heavy" ? 116 : kind === "light" ? 232 : 174;
      const step = tier >= 3 ? 2 : tier === 2 ? 1.5 : tier === 1 ? 1.25 : 1;
      const hz = base * step;
      tone({ type: "sine", f0: hz, f1: hz * 1.015, dur: tier >= 3 ? 0.22 : 0.14, gain: tier >= 3 ? 0.085 : 0.05 });
      if (tier >= 2) tone({ type: "triangle", f0: hz * 2, f1: hz * 2.02, dur: 0.1, gain: 0.028 });
      if (tier >= 3) tone({ type: "sine", f0: hz * 4, f1: hz * 4, dur: 0.18, gain: 0.02, delay: 0.02 });
      return true;
    }

    // A perfect throw feeds the next one: each consecutive perfect steps the
    // chime up a semitone, then resets after a miss.
    function perfectStreak(n) {
      if (!ctx || muted) return false;
      const base = 620;
      const step = Math.min(12, Math.max(0, (n || 1) - 1));
      const hz = base * Math.pow(2, step / 12);
      tone({ type: "triangle", f0: hz, f1: hz * 1.5, dur: 0.16, gain: 0.1 });
      tone({ type: "sine", f0: hz * 2, f1: hz * 2.6, dur: 0.24, gain: 0.055, delay: 0.05 });
      return true;
    }

    function chainClack(n, pos) {
      if (!ctx || muted) return false;
      const step = Math.min(6, Math.max(0, (n || 1) - 1));
      noise({ pos, dur: 0.05, type: "bandpass", f0: 1700 + step * 130, q: 2.4, gain: 0.14 });
      tone({ pos, type: "square", f0: 420 + step * 55, f1: 300 + step * 40, dur: 0.06, gain: 0.05 });
      return true;
    }

    function tkCatch(pos) {
      if (!ctx || muted) return false;
      noise({ pos, dur: 0.08, type: "highpass", f0: 2800, gain: 0.16 });
      tone({ pos, type: "triangle", f0: 980, f1: 1460, dur: 0.12, gain: 0.08 });
      return true;
    }

    function tkWhiff() {
      if (!ctx || muted) return false;
      noise({ dur: 0.2, type: "bandpass", f0: 900, f1: 260, q: 1.2, gain: 0.11, attack: 0.02 });
      return true;
    }

    // ---- juice pass: weapon stage feedback ------------------------------
    function lowAmmo() {
      if (!ctx || muted) return false;
      if (!gate("lowammo", 420)) return false;
      tone({ type: "square", f0: 1160, f1: 620, dur: 0.035, gain: 0.055 });
      noise({ dur: 0.05, type: "highpass", f0: 3200, gain: 0.07, delay: 0.03 });
      return true;
    }

    function reloadStage(i) {
      if (!ctx || muted) return false;
      const stage = Math.max(0, Math.min(2, i | 0));
      noise({ dur: 0.05, type: "highpass", f0: 2500 + stage * 650, gain: 0.12 });
      tone({ type: "triangle", f0: 210 - stage * 25, f1: 160 - stage * 20, dur: 0.05, gain: 0.05 });
      return true;
    }

    function meleeHit() {
      if (!ctx || muted) return false;
      noise({ dur: 0.1, type: "bandpass", f0: 520, f1: 180, q: 1.2, gain: 0.35 });
      tone({ type: "sine", f0: 150, f1: 52, dur: 0.16, gain: 0.24 });
      return true;
    }

    function wallbang(pos) {
      if (!ctx || muted) return false;
      noise({ pos, dur: 0.08, type: "bandpass", f0: 1500, f1: 500, q: 1.6, gain: 0.16 });
      return true;
    }

    // ---- juice pass: emotional stingers ----------------------------------
    function shieldTinnitus() {
      if (!ctx || muted) return false;
      tone({ type: "sine", f0: 3150, f1: 3050, dur: 1.1, gain: 0.028, attack: 0.01 });
      tone({ type: "sine", f0: 4720, f1: 4680, dur: 0.85, gain: 0.012, delay: 0.04 });
      return true;
    }

    function matchPoint() {
      if (!ctx || muted) return false;
      tone({ type: "sine", f0: 72, f1: 38, dur: 0.9, gain: 0.3 });
      tone({ type: "triangle", f0: 144, f1: 76, dur: 0.5, gain: 0.1, delay: 0.04 });
      return true;
    }

    function defeat() {
      if (!ctx || muted) return false;
      tone({ type: "sawtooth", f0: 300, f1: 110, dur: 0.7, gain: 0.08 });
      noise({ dur: 0.5, type: "lowpass", f0: 800, f1: 180, gain: 0.1, delay: 0.1 });
      return true;
    }

    // ---- juice pass: office life ----------------------------------------
    let officeTimer = 0;
    function officeAmbience(on) {
      if (!ctx) return false;
      if (!on) { clearTimeout(officeTimer); officeTimer = 0; return true; }
      if (officeTimer) return true;
      const tick = () => {
        if (!ctx || muted) { officeTimer = setTimeout(tick, 2400); return; }
        const pick = Math.random();
        if (pick < 0.34) {
          // A phone rings twice, far down the corridor.
          const pos = { x: (Math.random() - 0.5) * 26, y: 1.8, z: (Math.random() - 0.5) * 26 };
          tone({ pos, type: "sine", f0: 1180, f1: 1180, dur: 0.15, gain: 0.02 });
          tone({ pos, type: "sine", f0: 1180, f1: 1180, dur: 0.15, gain: 0.02, delay: 0.2 });
        } else if (pick < 0.68) {
          // The coffee machine finishes its cycle.
          noise({ dur: 0.5, type: "lowpass", f0: 360, gain: 0.025 });
          tone({ type: "sine", f0: 180, f1: 210, dur: 0.35, gain: 0.018, delay: 0.3 });
        } else {
          // Someone typing, then stopping.
          for (let i = 0; i < 5; i++) noise({ dur: 0.025, type: "highpass", f0: 2800, gain: 0.02, delay: i * 0.07 });
        }
        officeTimer = setTimeout(tick, 4200 + Math.random() * 6200);
      };
      officeTimer = setTimeout(tick, 1800);
      return true;
    }

    function doorSlam(pos) {
      if (!ctx || muted) return false;
      noise({ pos, dur: 0.08, type: "lowpass", f0: 1200, f1: 280, gain: 0.16 });
      tone({ pos, type: "sine", f0: 120, f1: 60, dur: 0.12, gain: 0.12 });
      return true;
    }

    function chairRoll(pos) {
      if (!ctx || muted) return false;
      noise({ pos, dur: 0.25, type: "bandpass", f0: 900, f1: 1500, q: 3, gain: 0.045, attack: 0.05 });
      return true;
    }

    // ---- second pass -----------------------------------------------------
    // Dynamic music: the bed leans forward when the player is ahead and drops
    // back when behind, without swapping tracks or loading another loop.
    function musicIntensity(level) {
      const v = Math.max(-1, Math.min(1, Number(level) || 0));
      if (!ctx || !musicBus) return v;
      const target = Math.max(0.0001, musicVolume * (0.72 + Math.max(0, v) * 0.5));
      try { musicBus.gain.setTargetAtTime(target, ctx.currentTime, 0.8); } catch (e) { /* closed */ }
      return v;
    }

    function killChoir(n) {
      if (!ctx || muted) return false;
      const root = 196;
      const count = Math.max(1, Math.min(4, n || 1));
      for (let i = 0; i < count; i++) {
        const hz = root * Math.pow(2, i / 4);
        tone({ type: "triangle", f0: hz, f1: hz * 1.01, dur: 0.7, gain: 0.035, delay: i * 0.02 });
        tone({ type: "sine", f0: hz * 2, f1: hz * 2, dur: 0.55, gain: 0.018, delay: 0.06 + i * 0.02 });
      }
      return true;
    }

    // A radio squelch: the bark is text in the HUD, the sound is the net.
    function radioBark() {
      if (!ctx || muted) return false;
      noise({ dur: 0.045, type: "highpass", f0: 2400, gain: 0.055 });
      tone({ type: "square", f0: 720, f1: 480, dur: 0.035, gain: 0.025, delay: 0.02 });
      return true;
    }

    // Footsteps crossfade between materials instead of snapping: the old
    // surface plays under the new one for one step.
    function stepBlend(from, to, pos) {
      if (!ctx || muted) return false;
      const a = STEP_SAMPLE[from] || "step_concrete";
      const b = STEP_SAMPLE[to] || "step_concrete";
      sample(a, { pos, vol: 0.2, rate: 0.96 });
      sample(b, { pos, vol: 0.24, rate: 1.02 });
      return true;
    }

    function replaySting() {
      if (!ctx || muted) return false;
      tone({ type: "triangle", f0: 740, f1: 990, dur: 0.1, gain: 0.08 });
      tone({ type: "sine", f0: 1480, f1: 1480, dur: 0.16, gain: 0.04, delay: 0.05 });
      return true;
    }

    function roundWin() {
      if (!ctx || muted) return false;
      tone({ type: "triangle", f0: 392, f1: 523, dur: 0.2, gain: 0.1 });
      tone({ type: "sine", f0: 659, f1: 784, dur: 0.25, gain: 0.06, delay: 0.08 });
      return true;
    }

    function doorCreak(pos) {
      if (!ctx || muted) return false;
      if (!gate("doorcreak", 900)) return false;
      noise({ pos, dur: 0.3, type: "bandpass", f0: 620, f1: 1100, q: 5, gain: 0.035, attack: 0.06 });
      return true;
    }

    // Low-health mix: rather than layering another beep over the existing
    // warning, the effect bus itself closes down, so the world sounds like it
    // is coming through a wall until health recovers.
    function lowHealthMix(on) {
      if (!ctx || !sfxBus || !master) return false;
      if (!lowFilter) {
        lowFilter = ctx.createBiquadFilter();
        lowFilter.type = "lowpass";
        lowFilter.frequency.value = 20000;
        lowFilter.Q.value = 0.4;
        try { sfxBus.disconnect(); } catch (e) { /* not connected */ }
        sfxBus.connect(lowFilter);
        lowFilter.connect(master);
      }
      const t = ctx.currentTime;
      lowFilter.frequency.cancelScheduledValues(t);
      lowFilter.frequency.setTargetAtTime(on ? 1700 : 20000, t, 0.25);
      return true;
    }

    function setMuted(on) {
      muted = !!on;
      if (muted) carryStop();
      if (master) master.gain.value = muted ? 0 : volume;
      if (volume > 0 && musicVolume > 0) startMusic();
    }

    // One master bus: the settings panel writes here.
    function setVolume(v) {
      const n = Number(v);
      volume = Math.max(0, Math.min(1, Number.isFinite(n) ? n : volume));
      if (master) master.gain.value = muted ? 0 : volume;
      return volume;
    }

    function toggleMute() {
      setMuted(!muted);
      if (!muted) switchTo();
      return muted;
    }

    // ---- channels -------------------------------------------------------
    // A slow, quiet pad under the match, so the music channel controls
    // something real. It starts only after a gesture has created the context.
    function startMusic() {
      if (!ctx || !musicBus || music || musicVolume <= 0) return;
      const g = ctx.createGain();
      g.gain.value = 0.12;
      g.connect(musicBus);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 640;
      filter.Q.value = 0.6;
      filter.connect(g);
      const notes = [110, 164.81, 220, 329.63];
      const oscs = [];
      notes.forEach((hz, i) => {
        const osc = ctx.createOscillator();
        osc.type = i % 2 ? "triangle" : "sine";
        osc.frequency.value = hz;
        const og = ctx.createGain();
        og.gain.value = 0.16 / (i + 1);
        osc.connect(og);
        og.connect(filter);
        osc.start();
        oscs.push(osc);
      });
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.03;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start();
      music = { g, filter, oscs, lfo };
    }

    function stopMusic() {
      if (!music) return;
      try {
        for (const o of music.oscs) o.stop();
        music.lfo.stop();
        music.g.disconnect();
      } catch (e) { /* already stopped */ }
      music = null;
    }

    function setSfxVolume(v) {
      const n = Number(v);
      sfxVolume = Math.max(0, Math.min(1, Number.isFinite(n) ? n : sfxVolume));
      if (sfxBus) sfxBus.gain.value = sfxVolume;
      if (roomWet) roomWet.gain.value = Math.min(0.6, roomWet.gain.value);
      return sfxVolume;
    }

    // Zone reverb: a room is short and tight, outdoors is a long quiet tail.
    // Called a few times a second with the listener's zone, not per sound.
    function setSpace(zone) {
      const z = zone || {};
      spaceKind = z.kind || "outdoor";
      if (!ctx || !roomWet) return spaceKind;
      const wet = z.wet == null ? 0.1 : z.wet;
      roomWet.gain.value = wet * Math.max(0.2, sfxVolume);
      roomFeedback.gain.value = Math.max(0.05, Math.min(0.5, z.decay == null ? 0.2 : z.decay));
      roomTone.frequency.value = Math.max(600, Math.min(9000, z.lowpass || 4200));
      return spaceKind;
    }

    function setMusicVolume(v) {
      const n = Number(v);
      musicVolume = Math.max(0, Math.min(1, Number.isFinite(n) ? n : musicVolume));
      if (musicBus) musicBus.gain.value = musicVolume;
      if (musicVolume > 0) startMusic();
      else stopMusic();
      return musicVolume;
    }

    return {
      shot, knife, throwNade, bounce, explosion, whiz, impact, hit, shatter,
      reload, reloadFor, switchTo, step, hurt, dissolve,
      confirm, elim, lowHp, shieldBreak,
      carryStart, carryStop, propThump, throwProp, whoosh,
      duck, killChime, breath, roomBed, bell, casing, effort, ambience,
      chargeTier, perfectStreak, chainClack, tkCatch, tkWhiff,
      lowAmmo, reloadStage, meleeHit, wallbang, shieldTinnitus, matchPoint, defeat,
      officeAmbience, doorSlam, chairRoll,
      musicIntensity, killChoir, radioBark, stepBlend, replaySting, roundWin, doorCreak, lowHealthMix,
      setMuted, toggleMute, setVolume, setSfxVolume, setMusicVolume, setSpace,
      get space() { return spaceKind; },
      get volume() { return volume; },
      get sfxVolume() { return sfxVolume; },
      get musicVolume() { return musicVolume; },
      get muted() { return muted; },
      get ready() { return !!ctx; },
    };
  }

  window.createAudio = create;
})();
