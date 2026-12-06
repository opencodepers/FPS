// Feel: the layer that sits on top of the match and makes it read. Camera
// impulses, shield fractures, shard fly-ins, kill chimes, match-point pressure,
// end-of-match cards, photo mode and subtitles. Everything is optional and
// guarded, so a missing module never breaks the game.
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const OP_BASE = { aegis: 392, kestrel: 494, vane: 349, nomad: 440, halcyon: 523, obsidian: 294 };

  function css() {
    if ($("sp-feel-css")) return;
    const s = document.createElement("style");
    s.id = "sp-feel-css";
    s.textContent = `
      /* Shield fracture: four glass edges that flash with the break. */
      #shield-fracture { position:fixed; inset:0; pointer-events:none; z-index:9; opacity:0; }
      #shield-fracture.on { animation:spFracture .42s ease-out both; }
      #shield-fracture i { position:absolute; inset:0; background-repeat:no-repeat; }
      #shield-fracture i:nth-child(1) { background:linear-gradient(115deg,transparent 48.6%,#c9b6ff 49.4%,transparent 50%) 0 0/60% 100%; }
      #shield-fracture i:nth-child(2) { background:linear-gradient(-115deg,transparent 48.6%,#c9b6ff 49.4%,transparent 50%) 100% 0/60% 100%; }
      #shield-fracture i:nth-child(3) { background:linear-gradient(70deg,transparent 49%,#8fe6ff 49.6%,transparent 50.2%) 0 100%/55% 60%; }
      #shield-fracture i:nth-child(4) { background:linear-gradient(-70deg,transparent 49%,#8fe6ff 49.6%,transparent 50.2%) 100% 100%/55% 60%; }
      @keyframes spFracture { 0% { opacity:0; } 12% { opacity:.85; } 100% { opacity:0; } }

      /* Heartbeat low-health tell. */
      #low-hp.on { animation:spHeart 1.05s ease-in-out infinite; }
      @keyframes spHeart { 0%,100% { opacity:.25; } 12% { opacity:.7; } 22% { opacity:.35; } 34% { opacity:.62; } }

      /* Kill feed row stamp. */
      .kf { animation:spKf .22s cubic-bezier(.2,1.4,.4,1); }
      @keyframes spKf { from { transform:translateX(-14px) scale(.9); opacity:0; } to { transform:none; opacity:1; } }

      /* Match point and end cards. */
      #sp-point { position:fixed; left:50%; top:18%; transform:translateX(-50%);
        padding:8px 16px; border:1px solid #ff5468; background:rgba(60,12,26,.86);
        color:#ffd9df; font:800 12px var(--body); letter-spacing:.22em; pointer-events:none;
        opacity:0; z-index:11; }
      #sp-point.on { animation:spPoint 2.6s ease-out both; }
      @keyframes spPoint { 0% { opacity:0; transform:translate(-50%,-8px); } 12%,80% { opacity:1; transform:translate(-50%,0); } 100% { opacity:0; } }

      #sp-best { position:fixed; left:50%; top:32%; transform:translateX(-50%); z-index:12;
        min-width:260px; padding:16px 20px; background:#251845; border:1px solid var(--line);
        clip-path:var(--cut-in); opacity:0; pointer-events:none; text-align:center; }
      #sp-best.on { animation:spBest 4s ease-out both; }
      @keyframes spBest { 0%,100% { opacity:0; transform:translate(-50%,-10px); } 8%,82% { opacity:1; transform:translate(-50%,0); } }
      #sp-best b { display:block; font:900 20px/1 var(--display); letter-spacing:.16em; color:var(--sun); }
      #sp-best span { display:block; margin-top:6px; color:var(--mute); font:700 12px var(--body); letter-spacing:.14em; }

      /* Emote wheel and pings. */
      #sp-emotes { position:fixed; left:50%; top:50%; transform:translate(-50%,-50%); z-index:14;
        display:none; grid-template-columns:repeat(2,88px); gap:8px; }
      #sp-emotes.on { display:grid; }
      #sp-emotes button { padding:16px 6px; background:rgba(37,24,69,.94); border:1px solid var(--line);
        color:var(--petal); font:800 12px var(--body); letter-spacing:.12em; cursor:pointer; clip-path:var(--cut-in); }
      #sp-emotes button:hover { background:var(--violet); color:#1a1030; }
      #sp-ping { position:fixed; left:50%; top:38%; transform:translateX(-50%); color:var(--sun);
        font:900 18px var(--display); letter-spacing:.2em; opacity:0; pointer-events:none; z-index:12; }
      #sp-ping.on { animation:spPing 1.1s ease-out both; }
      @keyframes spPing { 0% { opacity:0; transform:translate(-50%,6px); } 18%,60% { opacity:1; transform:translate(-50%,0); } 100% { opacity:0; } }

      /* Subtitles from the toast / elimination stream. */
      #sp-subs { position:fixed; left:50%; bottom:26px; transform:translateX(-50%); z-index:13;
        max-width:min(620px,80vw); padding:6px 12px; background:rgba(10,6,20,.78);
        color:#fff; font:700 12px/1.4 var(--body); letter-spacing:.04em; text-align:center;
        opacity:0; transition:opacity .12s; pointer-events:none; }
      #sp-subs.on { opacity:1; }

      /* Photo mode: drop the HUD except the frame. */
      body.sp-photo #hud, body.sp-photo #battle-hud, body.sp-photo #crosshair,
      body.sp-photo #tk-tag, body.sp-photo #tk-carry, body.sp-photo #gunhint,
      body.sp-photo #minimap, body.sp-photo #toast, body.sp-photo #tk-touch { display:none !important; }
      body.sp-photo #sp-photo-frame { display:block; }
      #sp-photo-frame { display:none; position:fixed; inset:22px; border:1px solid rgba(255,241,220,.55); pointer-events:none; z-index:20; }
      #sp-photo-frame::before, #sp-photo-frame::after { content:""; position:absolute; width:18px; height:18px; border:2px solid var(--sun); }
      #sp-photo-frame::before { left:-1px; top:-1px; border-right:0; border-bottom:0; }
      #sp-photo-frame::after { right:-1px; bottom:-1px; border-left:0; border-top:0; }
      body.sp-photo-1 { filter:grayscale(1) contrast(1.1); }
      body.sp-photo-2 { filter:sepia(.5) saturate(1.2); }
      body.sp-photo-3 { filter:contrast(1.25) saturate(1.35) hue-rotate(-8deg); }

      /* HUD ticks: score stamp, ammo roll, crosshair breath, toast unfurl. */
      #bh-team-a.pop, #bh-team-b.pop { animation:spStamp .24s cubic-bezier(.2,1.6,.4,1); }
      @keyframes spStamp { 0% { transform:scale(1.55); } 100% { transform:scale(1); } }
      #ammo.sp-tick { animation:spTick .12s ease-out; }
      @keyframes spTick { 0% { transform:translateY(5px); opacity:.4; } 100% { transform:none; opacity:1; } }
      #crosshair { animation:spBreathe 3.3s ease-in-out infinite; }
      @keyframes spBreathe { 0%,100% { opacity:.94; } 50% { opacity:1; } }
      #toast.on { animation:spUnfurl .26s cubic-bezier(.2,.9,.2,1); }
      @keyframes spUnfurl { 0% { transform:translateX(-50%) scaleY(.4); opacity:0; } 100% { transform:translateX(-50%) scaleY(1); opacity:1; } }
      #hub:not([hidden]) .hub-panel { animation:spRails .3s cubic-bezier(.2,.9,.2,1); }
      @keyframes spRails { 0% { transform:translateY(14px); opacity:0; } 100% { transform:none; opacity:1; } }
      /* Only shimmer while the overlay is actually shown: an always-on
         animation overrides the .hidden opacity and paints the loading text
         over the match forever. */
      #status:not(.hidden) { animation:spShimmer 1.7s ease-in-out infinite; }
      @keyframes spShimmer { 0%,100% { opacity:.55; } 50% { opacity:.95; } }

      /* Shape-coded HUD: the numbers keep a glyph even in a colour-blind palette. */
      #bh-shard-count::before { content:"\\25C6 "; opacity:.55; }
      #ammo::before { content:"\\25AE "; opacity:.45; }

      /* Vault hint when a climbable prop is right in front of you. */
      #sp-vault { position:fixed; left:50%; bottom:31%; transform:translateX(-50%);
        padding:5px 10px; border:1px solid rgba(255,241,220,.35); background:rgba(16,10,28,.8);
        color:var(--petal); font:800 12px var(--body); letter-spacing:.16em; opacity:0;
        transition:opacity .12s; pointer-events:none; z-index:10; }
      #sp-vault.on { opacity:1; }
      #sp-vault b { color:var(--sun); margin-right:5px; }

      /* Streamer mode: blur the names on the gate and the hub. */
      body.sp-streamer .g-name, body.sp-streamer #g-name, body.sp-streamer .hub-hero b { filter:blur(5px); }
    `;
    document.head.appendChild(s);
  }

  function boot() {
    css();
    const scene = window.__scene;
    const camera = window.__camera;
    const player = window.__player;
    if (!scene || !camera || !player) { setTimeout(boot, 500); return; }

    // ---- overlays ---------------------------------------------------------
    const fracture = document.createElement("div");
    fracture.id = "shield-fracture";
    fracture.innerHTML = "<i></i><i></i><i></i><i></i>";
    document.body.appendChild(fracture);
    const pointEl = document.createElement("div");
    pointEl.id = "sp-point";
    pointEl.textContent = "MATCH POINT";
    document.body.appendChild(pointEl);
    const bestEl = document.createElement("div");
    bestEl.id = "sp-best";
    document.body.appendChild(bestEl);
    const subs = document.createElement("div");
    subs.id = "sp-subs";
    document.body.appendChild(subs);
    const pingEl = document.createElement("div");
    pingEl.id = "sp-ping";
    document.body.appendChild(pingEl);
    const frameEl = document.createElement("div");
    frameEl.id = "sp-photo-frame";
    document.body.appendChild(frameEl);
    const vaultEl = document.createElement("div");
    vaultEl.id = "sp-vault";
    vaultEl.innerHTML = "<b>\u270B</b>SPACE \u00b7 VAULT";
    document.body.appendChild(vaultEl);
    const emotes = document.createElement("div");
    emotes.id = "sp-emotes";
    emotes.innerHTML = ["SALUTE", "SHATTER", "POINT", "SHRUG"]
      .map((t) => "<button type=\"button\">" + t + "</button>").join("");
    document.body.appendChild(emotes);

    // ---- camera impulses --------------------------------------------------
    let roll = 0, punch = 0, dip = 0, kick = 0, lean = 0, lastStep = 0, rollKick = 0, over = 0;
    scene.onBeforeRenderObservable.add(() => {
      const st = player.state || {};
      const moving = st.speed > 5.2 && st.grounded;
      // Slide roll.
      const wantRoll = st.slide > 0 ? 0.045 : 0;
      roll += (wantRoll - roll) * 0.16;
      // Sprint footfall punch: a 1.6 cm dip per step.
      if (moving) {
        const cadence = 0.42 - Math.min(0.14, st.speed * 0.008);
        lastStep += scene.getEngine().getDeltaTime() / 1000;
        if (lastStep > cadence) {
          lastStep = 0;
          punch = -0.016;
        }
      }
      punch *= 0.82;
      // Landing dip, scaled by the fall speed the controller recorded.
      if (st.justLanded) {
        dip = Math.min(0.16, (st.landSpeed || 0) * 0.09);
        over = -0.018 * (st.landSpeed || 0);
        // Hard landings get a small body roll, not just a dip.
        if (st.landSpeed > 0.7) rollKick = 0.06 * st.landSpeed;
      }
      dip *= 0.86;
      over *= 0.9;
      rollKick *= 0.86;
      // First-step lean.
      const wantLean = moving && st.drive > 0.6 ? 0.02 : 0;
      lean += (wantLean - lean) * 0.12;
      camera.rotation.z += roll;
      camera.rotation.x += lean;
      camera.position.y += punch + dip + over;
      camera.rotation.z += rollKick;
      // FOV kick decays back to the controller's value.
      kick *= 0.86;
      if (Math.abs(kick) > 0.01) camera.fov += kick;
      // Death cam: a slow zoom, no orbit fighting the controller.
      if (st.down > 0) camera.fov += (0.62 - camera.fov / 60) * 0.02;
    });

    // ---- shield fracture --------------------------------------------------
    const combat = window.__combat;
    if (combat && combat.shieldBreak) {
      const orig = combat.shieldBreak;
      combat.shieldBreak = function () {
        const out = orig.apply(this, arguments);
        fracture.classList.remove("on");
        void fracture.offsetWidth;
        fracture.classList.add("on");
        if (window.__gamepads && window.__gamepads.rumble) window.__gamepads.rumble(0.35, 90);
        return out;
      };
    }

    // ---- shards fly to the HUD -------------------------------------------
    const shardEl = $("bh-shard-count");
    let lastShards = 0;
    function shardFly(n) {
      if (!shardEl) return;
      const r = shardEl.getBoundingClientRect();
      for (let i = 0; i < Math.min(5, n); i++) {
        const dot = document.createElement("i");
        dot.style.cssText = "position:fixed;left:50%;top:50%;width:6px;height:6px;border-radius:50%;" +
          "background:#7cf6d2;box-shadow:0 0 8px #7cf6d2;z-index:12;pointer-events:none;transition:transform .5s cubic-bezier(.2,.8,.3,1),opacity .5s;";
        document.body.appendChild(dot);
        const jx = (Math.random() - 0.5) * 120;
        const jy = (Math.random() - 0.5) * 90;
        requestAnimationFrame(() => {
          dot.style.transform = "translate(" + (r.left + 12 - innerWidth / 2 + jx) + "px," + (r.top + 10 - innerHeight / 2 + jy) + "px) scale(.5)";
          dot.style.opacity = "0";
        });
        setTimeout(() => dot.remove(), 620);
      }
    }

    // ---- slow-mo, chime, duck on a kill ----------------------------------
    const battle = window.__battle;
    const audio = window.__audio;
    const opId = () => (window.__loadout ? window.__loadout.operator().id : "aegis");
    function killBeat(n) {
      if (audio && audio.killChime) audio.killChime(opId(), n || 1);
      if (audio && audio.duck) audio.duck(190, 0.6);
      if (window.__gamepads && window.__gamepads.rumble) window.__gamepads.rumble(0.28, 70);
      if (window.__spSlowmo) window.__spSlowmo(0.34, 0.2);
    }
    if (battle && battle.playerHit) {
      const orig = battle.playerHit;
      battle.playerHit = function (bot, amount, opts) {
        const out = orig.apply(this, arguments);
        if (out && out.killed) killBeat(1);
        return out;
      };
    }
    if (battle && battle.propHit) {
      const orig = battle.propHit;
      battle.propHit = function (mesh) {
        const out = orig.apply(this, arguments);
        // A thrown prop visibly dents for a beat on contact.
        if (mesh && mesh.scaling) {
          const sx = mesh.scaling.x, sy = mesh.scaling.y, sz = mesh.scaling.z;
          mesh.scaling.set(sx * 0.93, sy * 0.86, sz * 0.93);
          setTimeout(() => { if (mesh.scaling) mesh.scaling.set(sx, sy, sz); }, 90);
        }
        if (out && out.killed) killBeat(2);
        return out;
      };
    }
    if (battle && battle.boostPlayer) {
      const orig = battle.boostPlayer;
      battle.boostPlayer = function () {
        const out = orig.apply(this, arguments);
        kick = 0.075;
        return out;
      };
    }

    // ---- match state: shards, match point, final card --------------------
    let pointShown = false;
    let seriesShown = false;
    let prevDown = 0;
    let replay = null, replayChunks = [];
    setInterval(() => {
      if (!window.__battle || !window.__battle.state) return;
      let st;
      try { st = window.__battle.state(); } catch (e) { return; }
      if (st.shards > lastShards) { shardFly(st.shards - lastShards); lastShards = st.shards; }
      if (st.started && audio && audio.roomBed) audio.roomBed(true);
      if (st.started && audio && audio.ambience) audio.ambience(true);
      if (st.started) startReplay();
      // Respawn reads as a drop back into the body.
      if (prevDown > 0 && st.down === 0) { dip = 0.14; kick = 0.045; }
      prevDown = st.down;
      const top = Math.max(st.score[0], st.score[1]);
      if (st.started && st.target > 0 && top === st.target - 1 && !pointShown) {
        pointShown = true;
        pointEl.classList.remove("on");
        void pointEl.offsetWidth;
        pointEl.classList.add("on");
        if (audio && audio.duck) audio.duck(400, 0.7);
      }
      if (st.seriesOver && !seriesShown) {
        seriesShown = true;
        if (audio && audio.roomBed) audio.roomBed(false);
        if (audio && audio.ambience) audio.ambience(false);
        if (audio && audio.bell) audio.bell();
        if (window.__spSlowmo) window.__spSlowmo(0.25, 1.1);
        const tk = window.__tkStats ? window.__tkStats.line() : null;
        bestEl.innerHTML = "<b>MATCH OVER</b><span>" +
          (tk ? "BEST THROW " + Math.round(tk.bestPower * 100) + "%" + (tk.bestLabel ? " \\u00b7 " + tk.bestLabel : "") +
            " \\u00b7 GALLERY " + (tk.galleryBest || 0) + " PTS" : "GOOD RUN") + "</span>";
        bestEl.classList.remove("on");
        void bestEl.offsetWidth;
        bestEl.classList.add("on");
      }
      if (!st.seriesOver) seriesShown = false;
      if (st.score[0] === 0 && st.score[1] === 0) pointShown = false;
    }, 300);

    // ---- photo mode, emotes, pings --------------------------------------
    let photoFilter = 0;
    addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (e.code === "KeyP" && window.__spGameStarted) {
        photoFilter = (photoFilter + 1) % 5;
        body.classList.toggle("sp-photo", photoFilter > 0);
        body.classList.remove("sp-photo-1", "sp-photo-2", "sp-photo-3");
        if (photoFilter > 0) body.classList.add("sp-photo-" + (photoFilter > 3 ? 3 : photoFilter));
      }
      if (e.code === "KeyV" && window.__spGameStarted) emotes.classList.toggle("on");
      if (e.code === "KeyN" && window.__spGameStarted) {
        pingEl.textContent = "NICE";
        pingEl.classList.remove("on");
        void pingEl.offsetWidth;
        pingEl.classList.add("on");
      }
    });
    emotes.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => {
        emotes.classList.remove("on");
        pingEl.textContent = b.textContent;
        pingEl.classList.remove("on");
        void pingEl.offsetWidth;
        pingEl.classList.add("on");
        if (audio && audio.confirm) audio.confirm("normal");
      });
    });

    // ---- subtitles from the toast stream --------------------------------
    const toast = $("toast");
    if (toast) {
      let timer = 0;
      new MutationObserver(() => {
        const text = (toast.textContent || "").trim();
        if (!text) return;
        subs.textContent = text;
        subs.classList.add("on");
        clearTimeout(timer);
        timer = setTimeout(() => subs.classList.remove("on"), 1800);
      }).observe(toast, { childList: true, characterData: true, subtree: true });
    }

    // ---- 8-second replay buffer -----------------------------------------
    function startReplay() {
      if (replay) return;
      // Re-encoding the canvas in the background is the one hidden cost that
      // hurts a weak laptop most: no replay buffer below LOW.
      const q = window.__quality && window.__quality.state ? window.__quality.state() : null;
      if (q && (q.profile === "potato" || q.profile === "low")) return;
      const canvas = scene.getEngine().getRenderingCanvas();
      if (!canvas || !canvas.captureStream || typeof MediaRecorder === "undefined") return;
      try {
        const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
        const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime });
        rec.ondataavailable = (e) => {
          if (!e.data || !e.data.size) return;
          replayChunks.push(e.data);
          if (replayChunks.length > 8) replayChunks.shift();
        };
        rec.start(1000);
        replay = rec;
      } catch (e) { replay = null; }
    }
    addEventListener("keydown", (e) => {
      if (e.code !== "F9" || !replayChunks.length) return;
      try {
        const blob = new Blob(replayChunks, { type: "video/webm" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "shatter-replay.webm";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (err) { /* recorder */ }
    });

    // ---- ammo odometer -------------------------------------------------
    const ammoEl = $("ammo");
    if (ammoEl) {
      new MutationObserver(() => {
        ammoEl.classList.remove("sp-tick");
        void ammoEl.offsetWidth;
        ammoEl.classList.add("sp-tick");
      }).observe(ammoEl, { childList: true, characterData: true, subtree: true });
    }

    // ---- vault hint ------------------------------------------------------
    setInterval(() => {
      const st = player.state || {};
      const d = window.__destruction;
      const fwd = camera.getDirection(BABYLON.Axis.Z);
      const p = st.pos || player.position;
      const ahead = new BABYLON.Vector3(p.x + fwd.x * 1.2, 0.6, p.z + fwd.z * 1.2);
      const near = !!(d && d.propNear && d.propNear(ahead, 1.0));
      vaultEl.classList.toggle("on", near && !!st.grounded && st.speed > 1.2 && !(st.down > 0));
    }, 180);

    // ---- adaptive trigger pulse on ADS ----------------------------------
    let adsOn = false;
    setInterval(() => {
      const a = typeof player.aim === "number" ? player.aim : 0;
      if (!adsOn && a > 0.55) {
        adsOn = true;
        if (window.__gamepads && window.__gamepads.trigger) window.__gamepads.trigger(0.6);
      } else if (adsOn && a < 0.3) adsOn = false;
    }, 120);

    // ---- streamer mode ---------------------------------------------------
    const applyStreamer = () => {
      const s = window.__settings && window.__settings.get ? window.__settings.get() : null;
      body.classList.toggle("sp-streamer", !!(s && s.streamer));
    };
    applyStreamer();
    if (window.__settings && window.__settings.onChange) window.__settings.onChange(applyStreamer);

    return { ready: true };
  }

  window.__spFeel = boot();
})();
