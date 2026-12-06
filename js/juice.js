// Screen-space game feel: floating damage numbers, the directional damage arc
// and the hit vignette. One module because all three need the same world ->
// screen projection and a DOM node per instance.
//
// Pure presentation: nothing here touches damage maths or movement.
(() => {
  "use strict";

  const NUMBER_MAX = 28;
  const NUMBER_LIFE = 0.8;
  const BURST_WINDOW = 0.3;      // hits on one target this close share a number
  const BASE_SIZE = { normal: 17, crit: 22, shield: 15, shard: 21, heal: 17 };

  function create(scene, camera) {
    const engine = scene.getEngine();
    let layer = document.getElementById("fx-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "fx-layer";
      document.body.appendChild(layer);
    }
    const viewport = new BABYLON.Viewport(0, 0, engine.getRenderWidth(), engine.getRenderHeight());
    const projected = new BABYLON.Vector3();

    const read = () => (window.__settings && window.__settings.get
      ? window.__settings.get()
      : (window.SP_SETTINGS_DEFAULTS || {}));

    function colorFor(kind, s) {
      if (kind === "crit") return s.dmgCritColor || "#ffd27a";
      if (kind === "shield") return s.dmgShieldColor || "#b58aff";
      if (kind === "heal") return "#58e0a0";
      return s.dmgColor || "#ff8a1f";
    }

    // ---- damage numbers ---------------------------------------------------
    const nums = [];
    for (let i = 0; i < NUMBER_MAX; i++) {
      const el = document.createElement("div");
      el.className = "fx-num";
      el.style.opacity = "0";
      layer.appendChild(el);
      nums.push({ el, pos: new BABYLON.Vector3(), t: 0, life: NUMBER_LIFE, anim: "pop", live: false });
    }
    let next = 0;
    const bursts = new Map();     // target -> running total for combined mode
    const totals = new Map();     // target -> per-hit burst, total printed at the end

    function paint(n, amount, kind, s, prefix, life) {
      n.life = life;
      n.t = 0;
      n.live = true;
      n.anim = s.dmgAnimation || "pop";
      n.pos.y += 0.2;
      n.el.textContent = (prefix || "") + Math.round(amount);
      n.el.className = "fx-num" + (kind && kind !== "normal" ? " " + kind : "") + " anim-" + n.anim;
      n.el.style.color = colorFor(kind, s);
      n.el.style.fontSize = Math.round((BASE_SIZE[kind] || BASE_SIZE.normal) * (s.dmgScale || 1)) + "px";
      n.el.style.opacity = "1";
      n.el.style.transform = "translate(-50%,-50%) scale(1.3)";
    }

    function spawn(point, amount, kind, s, prefix, life) {
      const n = nums[next++ % nums.length];
      n.pos.copyFrom(point);
      n.pos.x += (Math.random() - 0.5) * 0.4;
      n.pos.z += (Math.random() - 0.5) * 0.4;
      // Nearer hits read bigger; far ones shrink instead of staying shouty.
      const cam = scene.activeCamera || camera;
      n.distScale = cam ? Math.max(0.62, 1 - BABYLON.Vector3.Distance(point, cam.position) / 55) : 1;
      paint(n, amount, kind, s, prefix, life);
      return n;
    }

    /** A number rising off a hit point. `opts`: {kind, prefix, target, life} */
    function damage(point, amount, opts) {
      if (!point || !(amount > 0)) return;
      const s = read();
      if (s.dmgNumbers === false) return;
      const o = opts || {};
      const life = Math.max(0.15, o.life || (s.dmgDuration || 800) / 1000);
      const kind = o.kind || "normal";
      const target = o.target;

      // Combined: a burst of hits on one target reads as a single total.
      if (target && s.dmgGrouping === "combined") {
        const b = bursts.get(target);
        if (b && b.t > 0) {
          b.amount += amount;
          b.t = BURST_WINDOW;
          b.num.pos.copyFrom(point);
          b.num.pos.y += 0.2;
          b.num.life = life;
          b.num.t = 0;
          b.num.el.textContent = (o.prefix || "") + Math.round(b.amount);
          return;
        }
        const num = spawn(point, amount, kind, s, o.prefix, life);
        bursts.set(target, { num, amount, t: BURST_WINDOW });
        return;
      }

      spawn(point, amount, kind, s, o.prefix, life);

      // Individual hits can still end with one total for the burst.
      if (s.dmgTotal && target) {
        const t0 = totals.get(target);
        if (t0 && t0.t > 0) {
          t0.amount += amount;
          t0.count += 1;
          t0.t = BURST_WINDOW;
          t0.point.copyFrom(point);
        } else {
          totals.set(target, { point: point.clone(), amount, count: 1, t: BURST_WINDOW });
        }
      }
    }

    // ---- directional damage ----------------------------------------------
    const dirEl = document.getElementById("dmg-dir");
    const vigEl = document.getElementById("dmg-vig");
    let dirTimer = 0;

    /** `angle` is radians clockwise from the top of the screen (camera forward). */
    function hurt(angle, amount) {
      const s = read();
      dirTimer = 0.85;
      if (dirEl && s.dmgDirection !== false) {
        dirEl.style.setProperty("--ang", (Number(angle) || 0).toFixed(3) + "rad");
        dirEl.classList.add("on");
        dirEl.classList.toggle("big", (Number(amount) || 0) >= 18);
      }
      if (vigEl) {
        vigEl.classList.remove("on");
        void vigEl.offsetWidth;   // restart the flash even on a second hit
        vigEl.classList.add("on");
      }
    }

    function update(dt) {
      const w = engine.getRenderWidth();
      const h = engine.getRenderHeight();
      viewport.width = w;
      viewport.height = h;
      const cam = scene.activeCamera || camera;
      const t = scene.getTransformMatrix();
      const fwd = cam.getDirection ? cam.getDirection(BABYLON.Axis.Z) : BABYLON.Axis.Z;

      for (const [key, b] of bursts) {
        b.t -= dt;
        if (b.t <= 0) bursts.delete(key);
      }
      for (const [key, b] of totals) {
        b.t -= dt;
        if (b.t > 0) continue;
        totals.delete(key);
        if (b.count >= 2) spawn(b.point, b.amount, "normal", read(), "= ", 0.95);
      }

      for (const n of nums) {
        if (!n.live) continue;
        n.t += dt;
        if (n.t >= n.life) {
          n.live = false;
          n.el.style.opacity = "0";
          continue;
        }
        const k = n.t / n.life;
        // Float is a slow rise; pop snaps out then settles; minimal barely moves.
        if (n.anim === "float") n.pos.y += dt * 1.2;
        else if (n.anim === "minimal") n.pos.y += dt * 0.5;
        else n.pos.y += dt * 0.95;
        BABYLON.Vector3.ProjectToRef(n.pos, BABYLON.Matrix.Identity(), t, viewport, projected);
        // Projected points behind the camera fold back onto the screen.
        const ahead = (n.pos.x - cam.position.x) * fwd.x
          + (n.pos.y - cam.position.y) * fwd.y
          + (n.pos.z - cam.position.z) * fwd.z;
        if (ahead <= 0.05 || projected.z < 0 || projected.z > 1) {
          n.el.style.opacity = "0";
          continue;
        }
        const scale = n.anim === "minimal" ? 1 : n.anim === "float" ? 1.05 : 1.25 - 0.3 * k;
        n.el.style.left = projected.x.toFixed(1) + "px";
        n.el.style.top = projected.y.toFixed(1) + "px";
        n.el.style.opacity = String(Math.max(0, 1 - k * k * k));
        n.el.style.transform = "translate(-50%,-50%) scale(" + (scale * (n.distScale || 1)).toFixed(2) + ")";
      }
      if (dirTimer > 0) {
        dirTimer -= dt;
        if (dirTimer <= 0 && dirEl) dirEl.classList.remove("on", "big");
      }
    }

    function clear() {
      for (const n of nums) {
        n.live = false;
        n.el.style.opacity = "0";
      }
      bursts.clear();
      totals.clear();
      if (dirEl) dirEl.classList.remove("on", "big");
      if (vigEl) vigEl.classList.remove("on");
      dirTimer = 0;
    }

    return { damage, hurt, update, clear };
  }

  window.createJuice = create;
})();
