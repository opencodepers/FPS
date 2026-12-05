// Combat feedback: the hit confirmation marks, elimination and multi-kill
// announcements, the enemy health readout, the shield-break flash and the
// low-health warning. Every lookup is deferred to call time so a settings
// change is picked up without rebuilding the module.
(() => {
  "use strict";

  const MAX_MARKS = 8;
  const MULTI_WINDOW = 3.2;      // seconds between eliminations that chain
  const MULTI_NAMES = { 2: "DOUBLE KILL", 3: "TRIPLE KILL", 4: "MULTI KILL", 5: "RAMPAGE" };

  // Which marker a hit earns. Kept pure so the tests can pin the precedence:
  // an elimination outranks a headshot, which outranks a shield hit.
  function pickVariant(o, s) {
    const hit = o || {};
    const cfg = s || {};
    if (hit.kill && cfg.hitElimMarker !== false) return "elim";
    if (hit.head && cfg.hitHeadMarker !== false) return "crit";
    if (hit.prop) return "prop";
    if (hit.shield) return "shield";
    return "normal";
  }

  function ensure(id, parent, html) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      el.innerHTML = html || "";
      (parent || document.body).appendChild(el);
    }
    return el;
  }

  function create(opts) {
    const o = opts || {};
    const settings = o.settings || window.__settings || null;
    const read = () => (settings && settings.get ? settings.get() : window.SP_SETTINGS_DEFAULTS);

    const layer = ensure("hitmarks");
    const banner = ensure("elim-banner", null, '<b></b><small></small>');
    const multi = ensure("multikill");
    const low = ensure("low-hp");
    const breakEl = ensure("shield-break");
    const enemy = ensure("enemy-health", null, '<b></b><i><u></u></i>');

    let bannerTimer = 0;
    let multiTimer = 0;
    let breakTimer = 0;
    let enemyTimer = 0;
    let killTimes = [];
    let lowOn = false;

    // ---- hit confirmations ------------------------------------------------
    function hit(hitInfo) {
      const s = read();
      if (!s.hitmarkers) return null;
      const variant = pickVariant(hitInfo, s);
      const el = document.createElement("div");
      const host = (hitInfo && hitInfo.root) || layer;
      el.className = "hm v-" + variant + (host === layer ? "" : " hm-inline");
      el.style.setProperty("--hm-duration", s.hitDuration + "ms");
      const hold = !!(hitInfo && hitInfo.hold);
      el.innerHTML = '<i class="hm-x"></i><i class="hm-ring"></i><i class="hm-dot"></i>';
      host.appendChild(el);
      // The animation only starts once the node is in the document.
      void el.offsetWidth;
      el.classList.add("on");
      // The settings preview holds a sample marker instead of flashing it.
      if (hold) el.classList.add("is-held");
      else setTimeout(() => el.remove(), s.hitDuration + 60);
      while (layer.children.length > MAX_MARKS && host === layer) layer.removeChild(layer.firstChild);
      if (s.hitSound && !(hitInfo && hitInfo.quiet) && window.__audio && window.__audio.confirm) window.__audio.confirm(variant);
      return variant;
    }

    // ---- eliminations and multi-kills ------------------------------------
    function elimination(victim) {
      const s = read();
      const now = performance.now() / 1000;
      killTimes.push(now);
      killTimes = killTimes.filter((t) => now - t <= MULTI_WINDOW);
      if (s.eliminationText) {
        const b = banner.querySelector("b");
        const small = banner.querySelector("small");
        if (b) b.textContent = s.eliminationText;
        if (small) small.textContent = victim ? victim.toUpperCase() : "";
        banner.classList.remove("on");
        void banner.offsetWidth;
        banner.classList.add("on");
        bannerTimer = 1.45;
      }
      if (s.multikill && killTimes.length >= 2) {
        multi.textContent = MULTI_NAMES[Math.min(5, killTimes.length)] || MULTI_NAMES[5];
        multi.classList.remove("on");
        void multi.offsetWidth;
        multi.classList.add("on");
        multiTimer = 1.9;
      }
      if (window.__audio && window.__audio.elim) window.__audio.elim(killTimes.length);
      return killTimes.length;
    }

    // ---- enemy health -----------------------------------------------------
    function enemyHealth(frac, name) {
      const s = read();
      if (!s.enemyHealth) return;
      const f = Math.max(0, Math.min(1, Number(frac) || 0));
      const b = enemy.querySelector("b");
      const u = enemy.querySelector("u");
      if (b) b.textContent = name || "TARGET";
      if (u) u.style.width = Math.round(f * 100) + "%";
      enemy.classList.toggle("low", f <= 0.3);
      enemy.classList.add("on");
      enemyTimer = 1.8;
    }

    // ---- low health -------------------------------------------------------
    function health(hp, max) {
      const s = read();
      const frac = max > 0 ? hp / max : 1;
      const on = !!s.lowHealthWarn && frac > 0 && frac <= s.lowHealthAt;
      if (on !== lowOn) {
        lowOn = on;
        low.classList.toggle("on", on);
        if (on && window.__audio && window.__audio.lowHp) window.__audio.lowHp();
      }
    }

    function shieldBreak() {
      const s = read();
      if (!s.shieldBreakFx) return;
      breakEl.classList.remove("on");
      void breakEl.offsetWidth;
      breakEl.classList.add("on");
      breakTimer = 0.7;
      if (window.__audio && window.__audio.shieldBreak) window.__audio.shieldBreak();
    }

    function update(dt) {
      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0) banner.classList.remove("on");
      }
      if (multiTimer > 0) {
        multiTimer -= dt;
        if (multiTimer <= 0) multi.classList.remove("on");
      }
      if (breakTimer > 0) {
        breakTimer -= dt;
        if (breakTimer <= 0) breakEl.classList.remove("on");
      }
      if (enemyTimer > 0) {
        enemyTimer -= dt;
        if (enemyTimer <= 0) enemy.classList.remove("on", "low");
      }
    }

    // A settings change may switch a tell off; drop anything already showing.
    function refresh() {
      const s = read();
      if (!s.hitmarkers) layer.textContent = "";
      if (!s.enemyHealth) { enemy.classList.remove("on", "low"); enemyTimer = 0; }
      if (!s.lowHealthWarn) { lowOn = false; low.classList.remove("on"); }
      if (!s.shieldBreakFx) { breakEl.classList.remove("on"); breakTimer = 0; }
      if (!s.multikill) { multi.classList.remove("on"); multiTimer = 0; killTimes = []; }
    }

    function clear() {
      layer.textContent = "";
      banner.classList.remove("on");
      multi.classList.remove("on");
      low.classList.remove("on");
      breakEl.classList.remove("on");
      enemy.classList.remove("on", "low");
      bannerTimer = multiTimer = breakTimer = enemyTimer = 0;
      killTimes = [];
      lowOn = false;
    }

    return { hit, elimination, enemyHealth, health, shieldBreak, update, refresh, clear, read };
  }

  window.createCombat = create;
  window.SP_PICK_HIT = pickVariant;
})();
