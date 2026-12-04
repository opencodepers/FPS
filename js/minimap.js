// Minimap: a top-down read of the fight. Projection is pure maths; the draw
// pass is a small 2D canvas so it costs nothing on the WebGL side.
(() => {
  "use strict";

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // World XZ to map pixels. North is -Z, so map Y is world Z; the player sits in
  // the middle of the disc and anything beyond the span is pinned to the rim.
  function project(world, center, span, radius) {
    const s = Math.max(1, span || 44);
    const dx = (world.x - center.x) / s;
    const dz = (world.z - center.z) / s;
    const len = Math.hypot(dx, dz);
    const off = len > 1;
    const k = off ? 1 / len : 1;
    return {
      x: +(dx * k * radius).toFixed(2),
      y: +(dz * k * radius).toFixed(2),
      off,
      // Compass bearing in degrees, 0 = north (-Z), clockwise.
      bearing: +(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360).toFixed(1),
    };
  }

  function create(opts) {
    const o = opts || {};
    const canvas = o.canvas || (typeof document !== "undefined" ? document.getElementById("minimap-canvas") : null);
    const battle = o.battle || null;
    const player = o.player || null;
    const settings = o.settings || null;
    const span = o.span || 44;
    const enabled = () => !settings || settings.get().minimap !== false;

    function drawCtx(ctx, w, h) {
      const r = Math.max(8, Math.min(w, h) / 2 - 4);
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(cx, cy);

      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(10, 11, 16, 0.62)";
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(255, 210, 122, 0.28)";
      ctx.stroke();

      // Range rings: 25% and 50% of the span.
      ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      for (const k of [0.33, 0.66]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * k, 0, Math.PI * 2);
        ctx.stroke();
      }

      const pos = player && player.state ? player.state.pos : { x: 0, y: 0, z: 0 };
      const center = { x: pos.x, z: pos.z };

      // Squad and enemies. Dead fighters stay as hollow dots for a beat.
      const st = battle && battle.state ? battle.state() : null;
      if (st && Array.isArray(st.bots)) {
        for (const b of st.bots) {
          const p = project({ x: b.pos[0], z: b.pos[2] }, center, span, r);
          ctx.beginPath();
          ctx.arc(p.x, p.y, b.alive ? 3.2 : 2, 0, Math.PI * 2);
          if (b.team === 0) {
            ctx.fillStyle = b.alive ? "rgba(110, 220, 255, 0.95)" : "rgba(110, 220, 255, 0.3)";
          } else {
            ctx.fillStyle = b.alive ? "rgba(255, 96, 112, 0.95)" : "rgba(255, 96, 112, 0.3)";
          }
          if (p.off) ctx.globalAlpha = 0.45;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // The player: a wedge pointing where the body faces.
      const facing = player && player.state ? player.state.facing || 0 : 0;
      ctx.rotate(-facing + Math.PI);
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.4, 4.6);
      ctx.lineTo(0, 2.6);
      ctx.lineTo(-4.4, 4.6);
      ctx.closePath();
      ctx.fillStyle = "#fff1dc";
      ctx.fill();

      ctx.restore();
      // North tick, drawn outside the rotation.
      ctx.save();
      ctx.translate(cx, cy - r - 1);
      ctx.fillStyle = "rgba(255, 241, 220, 0.7)";
      ctx.font = "8px Barlow Condensed, Arial Narrow, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("N", 0, 3);
      ctx.restore();
    }

    function update() {
      if (!canvas || !canvas.getContext) return;
      const on = enabled();
      const rootEl = canvas.closest ? canvas.closest("#minimap") : null;
      if (rootEl) rootEl.hidden = !on;
      if (!on) return;
      const w = canvas.width || 128;
      const h = canvas.height || 128;
      const ctx = canvas.getContext("2d");
      if (ctx) drawCtx(ctx, w, h);
    }

    return { update, drawCtx, project: (world, center) => project(world, center || { x: 0, z: 0 }, span, 56) };
  }

  window.spMinimap = { project, create };
  window.createMinimap = create;
})();
