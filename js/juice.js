// Screen-space game feel: floating damage numbers, the directional damage arc
// and the hit vignette. One module because all three need the same world ->
// screen projection and a DOM node per instance.
//
// Pure presentation: nothing here touches damage maths or movement.
(() => {
  "use strict";

  const NUMBER_MAX = 22;
  const NUMBER_LIFE = 0.8;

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

    // ---- damage numbers ---------------------------------------------------
    const nums = [];
    for (let i = 0; i < NUMBER_MAX; i++) {
      const el = document.createElement("div");
      el.className = "fx-num";
      el.style.opacity = "0";
      layer.appendChild(el);
      nums.push({ el, pos: new BABYLON.Vector3(), t: 0, life: NUMBER_LIFE, live: false });
    }
    let next = 0;

    /** A number rising off a hit point. `opts`: {kind:"shield"|"shard"|"kill", color, prefix} */
    function damage(point, amount, opts) {
      if (!point || !(amount > 0)) return;
      const o = opts || {};
      const n = nums[next++ % nums.length];
      n.pos.copyFrom(point);
      n.pos.y += 0.2;
      n.pos.x += (Math.random() - 0.5) * 0.4;
      n.pos.z += (Math.random() - 0.5) * 0.4;
      n.t = 0;
      n.life = o.life || NUMBER_LIFE;
      n.live = true;
      n.el.textContent = (o.prefix || "") + Math.round(amount);
      n.el.className = "fx-num" + (o.kind ? " " + o.kind : "");
      n.el.style.color = o.color || "";
      n.el.style.opacity = "1";
      n.el.style.transform = "translate(-50%,-50%) scale(1.3)";
    }

    // ---- directional damage ----------------------------------------------
    const dirEl = document.getElementById("dmg-dir");
    const vigEl = document.getElementById("dmg-vig");
    let dirTimer = 0;

    /** `angle` is radians clockwise from the top of the screen (camera forward). */
    function hurt(angle, amount) {
      dirTimer = 0.85;
      if (dirEl) {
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
      for (const n of nums) {
        if (!n.live) continue;
        n.t += dt;
        if (n.t >= n.life) {
          n.live = false;
          n.el.style.opacity = "0";
          continue;
        }
        n.pos.y += dt * 1.2;
        BABYLON.Vector3.ProjectToRef(n.pos, BABYLON.Matrix.Identity(), t, viewport, projected);
        // Projected points behind the camera fold back onto the screen.
        const ahead = (n.pos.x - cam.position.x) * fwd.x
          + (n.pos.y - cam.position.y) * fwd.y
          + (n.pos.z - cam.position.z) * fwd.z;
        if (ahead <= 0.05 || projected.z < 0 || projected.z > 1) {
          n.el.style.opacity = "0";
          continue;
        }
        const k = n.t / n.life;
        n.el.style.left = projected.x.toFixed(1) + "px";
        n.el.style.top = projected.y.toFixed(1) + "px";
        n.el.style.opacity = String(Math.max(0, 1 - k * k * k));
        n.el.style.transform = "translate(-50%,-50%) scale(" + (1.25 - 0.3 * k).toFixed(2) + ")";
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
      if (dirEl) dirEl.classList.remove("on", "big");
      if (vigEl) vigEl.classList.remove("on");
      dirTimer = 0;
    }

    return { damage, hurt, update, clear };
  }

  window.createJuice = create;
})();
