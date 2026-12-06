// Hitscan rifle: shader muzzle flash, tracer, impact ring + sparks, hit marker,
// screen shake, recoil, ammo. The rifle itself is baked onto DEF-hand.R, so the
// muzzle is measured once in that bone's frame and follows every pose.
//
// Classic script: uses the global BABYLON build and exposes window.createWeapon.
(() => {
  "use strict";

  const RATE = 0.115;        // seconds between shots (~8.7/s)
  const RIFLE_DAMAGE = 11;   // per hit, against the shield first (js/shields.js)
  const SHARD_COOLDOWN = 0.45;
  const MAG = 30;
  const RELOAD = 1.45;       // seconds to reload once the magazine is dry
  const RANGE = 120;         // metres before a miss falls off
  const RECOIL_PITCH = 0.013;
  const RECOIL_YAW = 0.005;
  const SHAKE_PER_SHOT = 0.055;
  const SHAKE_DECAY = 3.6;
  const FOV_KICK = 0.012;      // momentary zoom-out per shot, on top of the aim fov
  const BLOOM_SHOT = 5.5;      // crosshair spread added per shot, in pixels
  const MARK_MAX = 20;
  // Every rifle part in the baked GLB; also keeps the gun out of its own ray.
  const RIFLE_RE = /Body\.002|Barrel|Scope|Metal Parts|Rivets|Straps/i;

  // Four slots share one hitscan pipeline. Ammo is tracked per slot, so
  // switching back to the rifle keeps the magazine where it was left.
  const SLOT_DEFS = [
    { key: "rifle", label: "RIFLE", ammo: MAG, rate: RATE, damage: RIFLE_DAMAGE, reload: RELOAD, recoil: 1, auto: true },
    { key: "pistol", label: "PISTOL", ammo: 12, rate: 0.24, damage: 20, reload: 1.05, recoil: 0.8, auto: false },
    { key: "knife", label: "KNIFE", ammo: 0, rate: 0.46, damage: 44, reload: 0, recoil: 0.3, auto: false },
    { key: "grenade", label: "GRENADE", ammo: 2, rate: 0.9, damage: 0, reload: 0, recoil: 0.5, auto: false },
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // The equipped weapon is a slot-0 variant (AR/SMG/shotgun/DMR), so the
  // armoury changes ammo, cadence, damage, recoil and range without a second
  // viewmodel. Operator and collection modifiers scale it on top.
  function savedGun() {
    try { return localStorage.getItem("shatter.gun") || "ar"; } catch (e) { return "ar"; }
  }

  function emissive(name, hex, alpha, scene) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.emissiveColor = BABYLON.Color3.FromHexString(hex);
    m.diffuseColor = BABYLON.Color3.Black();
    m.specularColor = BABYLON.Color3.Black();
    m.disableLighting = true;
    if (alpha != null) m.alpha = alpha;
    m.freeze();
    return m;
  }

  function create(scene, opts) {
    const camera = opts.camera;
    const player = opts.player;
    const battle = opts.battle || null;
    const skinned = opts.skinned;
    const fx = opts.fx || (window.createFx ? window.createFx(scene, camera) : null);
    const juice = window.__juice || null;
    const progress = window.__progress || null;
    const engine = scene.getEngine();
    const ammoEl = document.getElementById("ammo");
    const crossEl = document.getElementById("crosshair");
    const reloadEl = document.getElementById("reload");
    const reloadFill = document.getElementById("reload-fill");
    const toastEl = document.getElementById("toast");
    const gunHintEl = document.getElementById("gunhint");
    const forceFire = /[?&]fire=1/.test(location.search);
    const fireLog = forceFire || /[?&]firelog=1/.test(location.search);
    const audio = opts.audio || window.__audio || null;
    const we = (type, data) => {
      if (!window.__spWeaponEvent) return;
      try { window.__spWeaponEvent(type, data || {}); } catch (e) { /* presentation */ }
    };
    const loadout = window.__loadout || null;
    const MODS = loadout ? loadout.mods() : { damage: 1, reload: 1, speed: 1 };
    // Weapon identity and the equipped attachments: cadence, recoil pattern,
    // reload style and sprint-to-fire all come from js/handling.js.
    const HANDLING = window.spHandling || null;
    const WP = window.spWeaponPose || null;
    const ATTACH = window.__attachments || null;
    // Attachment recoil is a multiplier on the weapon's own pattern.
    let recoilMul = 1;
    const identityOf = (slotIndex) => (HANDLING
      ? (slotIndex === 0 ? HANDLING.forSlot("rifle", SLOT_DEFS[0].key) : HANDLING.forSlot(SLOT_DEFS[slotIndex].key))
      : null);
    const GADGETS = window.createGadgets ? window.createGadgets() : null;
    window.__gadgets = GADGETS;
    const variant = window.spVariant ? window.spVariant(savedGun()) : null;
    if (variant) {
      SLOT_DEFS[0] = Object.assign(SLOT_DEFS[0], {
        key: variant.id, label: variant.label, ammo: variant.ammo, rate: variant.rate,
        damage: variant.damage, reload: variant.reload, recoil: variant.recoil, auto: variant.auto,
      });
    }
    // Fold the saved attachment rig into the primary before the first magazine
    // is built, so the armoury changes the gun on the next deploy.
    if (ATTACH) {
      if (ATTACH.slot().weapon !== SLOT_DEFS[0].key) ATTACH.setWeapon(SLOT_DEFS[0].key);
      const rig = ATTACH.stats();
      if (rig) {
        SLOT_DEFS[0].ammo = Math.max(1, rig.mag);
        SLOT_DEFS[0].reload = rig.reload;
        const stock = HANDLING ? HANDLING.base(SLOT_DEFS[0].key).recoil.pitch : 0;
        recoilMul = stock > 0 && rig.recoil ? rig.recoil.pitch / stock : 1;
      }
    }
    const wnameEl = document.getElementById("wname");
    const slotsEl = document.getElementById("slots");
    // The baked rifle can be hidden (the other three slots hold props instead).
    const rifleParts = opts.rifleParts || [];
    const colliders = opts.colliders || [];
    const destruction = opts.destruction || null;

    const bones = skinned && skinned.skeleton ? skinned.skeleton.bones : [];
    const hand = bones.find((b) => b.name === "DEF-hand.R") || null;
    if (!hand) return null;

    const handWorld = () => {
      skinned.computeWorldMatrix(true);
      return skinned.getWorldMatrix().multiply(hand.getAbsoluteMatrix());
    };

    // ---- muzzle ----------------------------------------------------------
    // The rifle is skinned, so its mesh bounds are the PRE-SKIN rest geometry:
    // measuring the barrel tip from them put the flash 16 m above and behind the
    // player (seen in the fire log). The gun is welded to DEF-hand.R, so the
    // muzzle is the hand plus the rifle's length along the facing direction,
    // which is where the aim clip holds the barrel.
    const MUZZLE_REACH = 0.55;
    const muzzleAt = new BABYLON.Vector3();
    const handAt = new BABYLON.Vector3();
    function muzzle() {
      if (!hand) return muzzleAt.copyFrom(camera.position);
      skinned.computeWorldMatrix(true);
      BABYLON.Vector3.TransformCoordinatesToRef(hand.getAbsolutePosition(), skinned.getWorldMatrix(), handAt);
      const f = player.state.facing;
      return muzzleAt.set(
        handAt.x + Math.sin(f) * MUZZLE_REACH,
        handAt.y + 0.03,
        handAt.z + Math.cos(f) * MUZZLE_REACH
      );
    }

    // ---- bullet holes ----------------------------------------------------
    const markMat = emissive("impactMat", "#0b0b0d", 0.9, scene);
    const marks = [];
    for (let i = 0; i < MARK_MAX; i++) {
      const disc = BABYLON.MeshBuilder.CreateDisc("impact" + i, { radius: 0.032, tessellation: 8 }, scene);
      disc.material = markMat;
      disc.isPickable = false;
      disc.rotationQuaternion = BABYLON.Quaternion.Identity();
      disc.setEnabled(false);
      marks.push(disc);
    }
    let markNext = 0;

    // ---- practice dummies ------------------------------------------------
    // Wooden pop-ups down the spawn lane. Each is a post, a board and a head
    // parented to a root sitting on the floor, so a hit can tip the whole rig
    // about its base. It lies there for a moment, then springs back up, which
    // keeps the range shootable without a reset key.
    const FALL_TIME = 0.4;
    const DOWN_TIME = 2.4;
    const dummyMat = new BABYLON.StandardMaterial("dummyBoard", scene);
    dummyMat.diffuseColor = BABYLON.Color3.FromHexString("#c9a06a");
    dummyMat.specularColor = BABYLON.Color3.Black();
    const dummyPostMat = emissive("dummyPostMat", "#7a5b3a", null, scene);
    const dummyBullMat = emissive("dummyBullMat", "#b2382f", null, scene);
    const FALL = new BABYLON.Quaternion();
    const dummies = [];

    for (const [x, z] of [[0, 10.1], [-2.2, 6.6], [1.6, 4.4], [-1.6, 1.4], [1.4, -1.8]]) {
      const root = new BABYLON.TransformNode("dummy", scene);
      root.position.set(x, 0, z);
      root.rotationQuaternion = BABYLON.Quaternion.Identity();
      const part = (name, w, h, d, y, mat, zOff) => {
        const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
        m.parent = root;
        m.position.y = y;
        if (zOff) m.position.z = zOff;
        m.material = mat;
        m.receiveShadows = true;
        return m;
      };
      part("dummyPost", 0.12, 0.9, 0.12, 0.45, dummyPostMat);
      part("dummyBoard", 0.62, 0.78, 0.1, 1.34, dummyMat);
      part("dummyHead", 0.28, 0.28, 0.28, 1.87, dummyMat);
      const bull = BABYLON.MeshBuilder.CreateDisc("dummyBullseye", { radius: 0.13, tessellation: 16 }, scene);
      bull.parent = root;
      bull.position.set(0, 1.34, 0.055);
      bull.material = dummyBullMat;
      const dummy = { root, t: -1 };
      root.metadata = { dummy };
      dummies.push(dummy);
    }

    // The hit can land on any child, so walk up to the root that owns the pose.
    function dummyOf(mesh) {
      for (let n = mesh; n; n = n.parent) {
        if (n.metadata && n.metadata.dummy) return n.metadata.dummy;
      }
      return null;
    }

    function updateDummies(dt) {
      const ease = (k) => 1 - (1 - k) * (1 - k);
      for (const d of dummies) {
        if (d.t < 0) continue;
        d.t += dt;
        let angle = 0;
        if (d.t < FALL_TIME) angle = Math.PI / 2 * ease(d.t / FALL_TIME);
        else if (d.t < FALL_TIME + DOWN_TIME) angle = Math.PI / 2;
        else if (d.t < FALL_TIME * 2 + DOWN_TIME) angle = Math.PI / 2 * (1 - ease((d.t - FALL_TIME - DOWN_TIME) / FALL_TIME));
        else d.t = -1;
        // +X tips the top toward -Z, i.e. away from the shooter at spawn.
        BABYLON.Quaternion.RotationAxisToRef(BABYLON.Axis.X, angle, FALL);
        d.root.rotationQuaternion.copyFrom(FALL);
      }
    }

    // ---- state -----------------------------------------------------------
    let ammo = SLOT_DEFS[0].ammo;
    let slot = 0;
    const ammoLeft = SLOT_DEFS.map((d) => d.ammo);
    let cooldown = 0;
    let reloadTimer = 0;
    let trigger = false;
    let fireQueued = false;
    let shardQueued = false;
    let shardCooldown = 0;
    let rifleUp = false;
    let aimed = false;
    let shake = 0;
    let fovKick = 0;
    let bloom = 0;
    let shots = 0;
    let hits = 0;
    // Spray position resets after a beat without firing, which is what makes the
    // recoil pattern learnable. sprintFor is the settle timer after a sprint.
    let spray = 0;
    let sinceShot = 0;
    let sprintFor = 1;
    // Weapon inspect: seconds left, and its full length so the curve has a
    // start and an end. The camera is told through player.setInspect.
    let inspectT = 0;
    let inspectDur = 0;
    // Reload/raise presentation for the held props: both are timed by the same
    // timers the gameplay already runs, so the animation never drifts from the
    // magazine or the slot change.
    let reloadDur = 0;
    let raiseT = 0;
    let raiseDur = 0;
    let pendingReload = 0;
    let toastTimer = 0;
    const shakeOff = new BABYLON.Vector3();

    // ---- view models ------------------------------------------------------
    // The rifle is baked into the character; the pistol, knife and grenade are
    // small procedural props held in front of the right hand, so a slot change
    // is visible without a second skinned weapon.
    function partMat(name, hex, spec) {
      const m = new BABYLON.StandardMaterial(name, scene);
      m.diffuseColor = BABYLON.Color3.FromHexString(hex);
      m.specularColor = new BABYLON.Color3(spec == null ? 0.2 : spec, spec == null ? 0.2 : spec, spec == null ? 0.22 : spec);
      m.freeze();
      return m;
    }
    const steelMat = partMat("wpnSteel", "#4c4f55", 0.6);
    const darkMat = partMat("wpnDark", "#23242a", 0.16);
    const gripMat = partMat("wpnGrip", "#3a2a1e", 0.1);
    // Not frozen: the emissive blinks red while the fuse burns down.
    const nadeMat = partMat("wpnNade", "#4c5c3a", 0.14);

    function boxProp(parent, name, w, h, d, x, y, z, mat) {
      const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.parent = parent;
      m.position.set(x, y, z);
      m.material = mat;
      m.isPickable = false;
      return m;
    }

    const props = {};
    for (const key of ["knife", "pistol", "grenade"]) {
      const root = new BABYLON.TransformNode("vm_" + key, scene);
      root.rotationQuaternion = null;
      root.setEnabled(false);
      props[key] = root;
    }
    // Knife: blade ahead of the fist, guard and a wrapped grip behind it.
    boxProp(props.knife, "vmKnifeBlade", 0.028, 0.012, 0.34, 0, 0, 0.2, steelMat);
    boxProp(props.knife, "vmKnifeGuard", 0.09, 0.02, 0.02, 0, 0, 0.03, darkMat);
    boxProp(props.knife, "vmKnifeGrip", 0.036, 0.036, 0.12, 0, 0, -0.05, gripMat);
    // Pistol: slide, frame and a raked grip.
    boxProp(props.pistol, "vmPistolSlide", 0.048, 0.058, 0.27, 0, 0.03, 0.09, steelMat);
    boxProp(props.pistol, "vmPistolFrame", 0.042, 0.038, 0.16, 0, -0.02, 0.02, darkMat);
    const grip = boxProp(props.pistol, "vmPistolGrip", 0.042, 0.15, 0.06, 0, -0.1, -0.02, gripMat);
    grip.rotation.x = -0.28;
    // Grenade: a small olive sphere with a cap.
    const nadeBall = BABYLON.MeshBuilder.CreateSphere("vmNade", { diameter: 0.13, segments: 8 }, scene);
    nadeBall.parent = props.grenade;
    nadeBall.position.y = -0.02;
    nadeBall.material = nadeMat;
    nadeBall.isPickable = false;
    boxProp(props.grenade, "vmNadeCap", 0.05, 0.035, 0.05, 0, 0.06, 0, darkMat);
    // Shared armoury materials: the equipped skins recolour the props with the
    // same metal/polymer/rubber language the rifle follows (docs/WEAPON-SPEC.md).
    const styleLib = window.createWeaponLibrary ? window.createWeaponLibrary(scene) : null;
    function paintSkins() {
      if (!styleLib || !window.spApplySkin || !window.__loadout) return;
      const lo = window.__loadout;
      window.spApplySkin({ pistol: props.pistol }, lo.skinFor("pistol"), styleLib);
      window.spApplySkin({ knife: props.knife }, lo.skinFor("knife"), styleLib);
    }
    paintSkins();
    // The armoury can swap a skin mid-session without a reload.
    window.__applyLoadout = paintSkins;

    function placeProp(root, forward, up, side, pitch, pose) {
      const f = player.state.facing;
      const fx = Math.sin(f), fz = Math.cos(f);
      root.position.set(
        player.state.pos.x + fx * forward + fz * side,
        player.state.pos.y + up,
        player.state.pos.z + fz * forward - fx * side
      );
      // An inspect pose turns the prop in the hand; otherwise it stays sighted
      // down the facing direction like the baked rifle.
      root.position.y += pose ? pose.lift || 0 : 0;
      root.rotation.set(
        pitch + (pose ? pose.pitch : 0),
        f + (pose ? pose.yaw : 0),
        pose ? pose.roll : 0
      );
    }

    // ---- grenades ---------------------------------------------------------
    const NADES = 4;
    const nades = [];
    for (let i = 0; i < NADES; i++) {
      const mesh = BABYLON.MeshBuilder.CreateSphere("nade" + i, { diameter: 0.17, segments: 8 }, scene);
      mesh.material = nadeMat;
      // A live grenade can be picked out of the air and sent back.
      mesh.isPickable = true;
      mesh.metadata = { tkNade: i, tkTag: "LIVE" };
      mesh.setEnabled(false);
      nades.push({ mesh, live: false, fuse: 0, blink: 0, vel: new BABYLON.Vector3() });
    }
    const NADE_BOX = 0.09;
    const NADE_RADIUS = 6.2;
    const NADE_DAMAGE = 78;

    // ---- everything a shot may hit: scenery, dummies and bot bodies, but not
    // the rifle's own parts or this weapon's effects.
    const isPickable = (m) => m.isPickable && m.isEnabled()
      && !RIFLE_RE.test(m.name) && !/^impact|^fx/i.test(m.name);

    // What the bullet struck decides what it throws off (js/fx.js SURFACE).
    const FLOOR_RE = /floor|ground|sand|terrain|dune|nama|island|beach|^path$/i;
    const WOOD_RE = /crate|wood|plank|dummy|board|barrel|pallet/i;
    const METAL_RE = /metal|steel|pipe|rail|beam|vent|hatch/i;
    function surfaceKind(mesh) {
      const n = (mesh && mesh.name) || "";
      if (FLOOR_RE.test(n)) return "sand";
      if (WOOD_RE.test(n)) return "wood";
      if (METAL_RE.test(n)) return "metal";
      return "stone";
    }

    // A click is QUEUED, not only sampled: a quick click releases inside the
    // same frame, and polling a held flag dropped every one of them (measured:
    // mousePressed+mouseReleased back to back = 0 shots with the rifle up).
    // Mouse and keyboard share one binding table: FIRE can be a mouse button or
    // a key, and the four weapon slots can be either.
    const bound = (action, ev, fallback) => {
      const kb = window.__keys;
      if (kb) return kb.matches(action, ev);
      if (typeof fallback === "string" && fallback.indexOf("Mouse") === 0) {
        return ev.button === Number(fallback.slice(5));
      }
      return ev.code === fallback;
    };
    addEventListener("mousedown", (e) => {
      // No shooting at the lobby: the menus sit over the same window.
      if (window.__bindingKey || !window.__spGameStarted) return;
      if (bound("fire", e, "Mouse0")) {
        cancelInspect();
        trigger = true;
        fireQueued = true;
      }
      for (let i = 0; i < 4; i++) if (bound("slot" + (i + 1), e, "Digit" + (i + 1))) switchSlot(i);
    });
    addEventListener("mouseup", (e) => {
      if (window.__bindingKey) return;
      if (bound("fire", e, "Mouse0")) trigger = false;
    });
    addEventListener("keyup", (e) => {
      if (bound("fire", e, "Mouse0")) trigger = false;
    });
    addEventListener("blur", () => { trigger = false; });
    addEventListener("contextmenu", (e) => e.preventDefault());
    // Q spends a Shard on a shot that ignores shields.
    addEventListener("keydown", (e) => {
      if (e.repeat || window.__bindingKey) return;
      const on = (action, fallback) => bound(action, e, fallback);
      // FIRE can be bound to a key as well as a mouse button.
      if (on("fire", "Mouse0")) { cancelInspect(); trigger = true; fireQueued = true; }
      if (on("inspect", "KeyI")) startInspect();
      if (on("shard", "KeyQ")) queueShard();
      // The ability fires on its cooldown, the finisher needs a wounded target.
      if (on("ability", "KeyX")) useAbility();
      if (on("finisher", "KeyB") && battle && battle.finisher) battle.finisher();
      // Tactical reload: keep the round in the chamber and pay less time for it.
      if (on("reload", "KeyY")) startReload();
      // The grenade payload cycles: frag, flash, EMP, smoke.
      if (on("grenade", "KeyG")) cycleGrenadePayload();
      for (let i = 0; i < 4; i++) if (on("slot" + (i + 1), "Digit" + (i + 1))) switchSlot(i);
    });

    // Public action entry points, shared by keyboard and gamepad.
    function cycleGrenadePayload() {
      if (!GADGETS) return null;
      const g = GADGETS.cycleGrenade();
      showToast("GRENADE \u2014 " + g.name);
      return g;
    }

    function useAbility() {
      if (!GADGETS || !battle) return false;
      const a = GADGETS.useAbility();
      if (!a) { showToast("ABILITY RECHARGING"); return false; }
      if (a.id === "dash") {
        if (battle.boostPlayer) battle.boostPlayer(1.55, 0.7);
        if (window.__spSlowmo) window.__spSlowmo(0.6, 0.25);
        showToast("DASH");
      } else if (a.id === "barrier") showToast("BARRIER UP \u2014 5s");
      else if (a.id === "pulse" && battle.pulse) battle.pulse();
      return true;
    }

    function queueShard() { shardQueued = true; }

    // Callbacks the telekinesis layer uses: a prop kill pays part of the
    // ability back, and a thrown prop can smother a live grenade.
    function refundAbility() {
      return !!(window.__gadgets && window.__gadgets.refund && window.__gadgets.refund(0.25));
    }
    function smother(at, radius) {
      if (!at) return 0;
      let n = 0;
      const r = radius == null ? 2.6 : radius;
      for (const g of nades) {
        if (!g.live) continue;
        if (BABYLON.Vector3.Distance(g.mesh.position, at) > r) continue;
        g.live = false;
        g.mesh.setEnabled(false);
        n++;    
      }
      if (n && window.__audio && window.__audio.bounce) window.__audio.bounce(at);
      return n;
    }

    // Inspect: show the weapon off. The prop does the turn for the pistol, the
    // knife and the grenade; for the rifle the controller orbits the camera to
    // the side of the body. Firing or reloading takes the weapon back.
    function cancelInspect() {
      if (inspectT <= 0) return;
      inspectT = 0;
      if (player.setInspect) player.setInspect(false);
    }

    function startInspect() {
      if (!rifleUp || reloadTimer > 0 || inspectT > 0 || player.state.down > 0) return false;
      const identity = identityOf(slot);
      inspectDur = HANDLING && identity ? HANDLING.base(identity).inspect : 1.6;
      inspectT = inspectDur;
      trigger = false;
      fireQueued = false;
      we("inspectStart", { dur: inspectDur, kind: identityOf(slot) });
      if (player.setInspect) player.setInspect(true);
      return true;
    }

    // A manual reload: a tactical one is shorter and keeps the chambered round,
    // an empty one runs the full cycle. The weapon's identity sets both times.
    function startReload() {
      const def = SLOT_DEFS[slot];
      if (def.reload <= 0 || reloadTimer > 0 || ammo >= def.ammo) return false;
      cancelInspect();
      const identity = identityOf(slot);
      const rl = HANDLING && identity ? HANDLING.reloadFor(identity, ammo) : null;
      reloadDur = (rl ? rl.seconds : def.reload) * MODS.reload;
      reloadTimer = reloadDur;
      pendingReload = rl ? rl.to : def.ammo;
      fireQueued = false;
      we("reloadStart", { kind: identity || def.key, dur: reloadDur, empty: ammo <= 0 });
      setAmmoText("RELOADING");
      if (audio && audio.reloadFor) audio.reloadFor(identity || def.key, rl ? rl.kind : "tactical");
      else if (audio) audio.reload();
      if (reloadEl) reloadEl.classList.add("on");
      return true;
    }

    function setAmmoText(text) {
      if (ammoEl) ammoEl.textContent = text;
    }

    // Slot-aware ammo readout: the chips at the bottom show which one is up.
    function paintAmmo() {
      const d = SLOT_DEFS[slot];
      if (ammoEl) {
        ammoEl.textContent = d.key === "knife" ? "\u221E"
          : d.key === "grenade" ? ammo + " LEFT"
          : ammo + " / " + d.ammo;
      }
      if (wnameEl) wnameEl.textContent = d.label;
      if (slotsEl) {
        const names = ["RIFLE", "PISTOL", "KNIFE", "GRENADE"];
        for (let i = 0; i < slotsEl.children.length; i++) {
          slotsEl.children[i].classList.toggle("on", i === slot);
          // The chips show the bound key, so a remap is visible in the match.
          if (i < 4 && window.__keys && names[i]) {
            const code = window.__keys.codes("slot" + (i + 1))[0];
            slotsEl.children[i].textContent = (code ? window.__keys.label(code) : String(i + 1)) + " " + names[i];
          }
        }
      }
    }

    function setRifleVisible(on) {
      for (const m of rifleParts) m.setEnabled(!!on);
    }

    function switchSlot(i) {
      i = clamp(Math.round(i), 0, SLOT_DEFS.length - 1);
      if (i === slot) return;
      cancelInspect();
      ammoLeft[slot] = ammo;
      slot = i;
      ammo = ammoLeft[slot];
      if (reloadTimer > 0) we("reloadCancel", { kind: SLOT_DEFS[slot].key });
      reloadTimer = 0;
      pendingReload = 0;
      spray = 0;
      // Weapon swap time is part of the identity: a DMR takes longer to bring up
      // than a pistol, so switching is a decision rather than a free reset.
      const swapTo = HANDLING && identityOf(slot) ? HANDLING.base(identityOf(slot)).swap : 0.2;
      cooldown = Math.max(0.12, swapTo);
      raiseDur = cooldown;
      raiseT = raiseDur;
      shake = Math.min(shake + 0.012, 0.12);
      bloom = Math.max(bloom, 5);
      // Slot 0 is always the primary rifle body, whichever variant is loaded.
      setRifleVisible(slot === 0);
      if (reloadEl) reloadEl.classList.remove("on");
      if (ammoEl) { ammoEl.classList.remove("swap"); void ammoEl.offsetWidth; ammoEl.classList.add("swap"); }
      if (audio) audio.switchTo();
      paintAmmo();
    }

    // ---- pickups ----------------------------------------------------------
    // Taking a dropped rifle leaves the one in hand on the floor and loads the
    // taken one, so a swap is never free.
    function pickGun(newAmmo) {
      if (window.__pickups) {
        const f = player.state.facing;
        window.__pickups.spawnGun(
          new BABYLON.Vector3(
            player.state.pos.x + Math.sin(f) * 0.45,
            player.state.pos.y + 0.9,
            player.state.pos.z + Math.cos(f) * 0.45
          ),
          null,
          ammo
        );
      }
      slot = 0;
      ammoLeft[0] = Math.max(1, Math.min(SLOT_DEFS[0].ammo, Math.round(newAmmo) || 10));
      ammo = ammoLeft[0];
      if (reloadTimer > 0) we("reloadCancel", { kind: SLOT_DEFS[slot].key });
      reloadTimer = 0;
      cooldown = 0.25;
      setRifleVisible(true);
      if (reloadEl) reloadEl.classList.remove("on");
      if (audio) audio.switchTo();
      paintAmmo();
      showToast("RIFLE TAKEN — " + ammo + " ROUNDS");
    }

    // An ammo crate tops the current magazine back up.
    function refill() {
      const mag = SLOT_DEFS[slot].ammo;
      if (ammo >= mag) return false;
      ammo = mag;
      ammoLeft[slot] = ammo;
      if (reloadTimer > 0) we("reloadCancel", { kind: SLOT_DEFS[slot].key, refill: true });
      reloadTimer = 0;
      paintAmmo();
      we("refill", { ammo, mag });
      showToast(SLOT_DEFS[slot].label + " REFILLED");
      return true;
    }

    // ---- melee ------------------------------------------------------------
    function swingKnife() {
      cooldown = SLOT_DEFS[2].rate;
      shots++;
      if (progress) progress.shot("knife");
      const f = player.state.facing;
      const origin = new BABYLON.Vector3(player.state.pos.x, player.state.pos.y + 1.25, player.state.pos.z);
      const dir = new BABYLON.Vector3(Math.sin(f), 0, Math.cos(f));
      const ray = new BABYLON.Ray(origin, dir, 2.4);
      const pick = scene.pickWithRay(ray, isPickable);
      we("melee", { hit: !!(pick && pick.hit), point: pick && pick.hit ? pick.pickedPoint.clone() : null });
      if (audio) audio.knife(origin);
      shake = Math.min(shake + 0.02, 0.12);
      bloom = Math.max(bloom, 4);
      if (!pick || !pick.hit) return;
      const n = (pick.getNormal(true) || BABYLON.Axis.Y).normalize();
      const bot = battle ? battle.botOf(pick.pickedMesh) : null;
      const remote = !bot && battle ? battle.remoteOf(pick.pickedMesh) : null;
      if (!bot && !remote) {
        if (fx) fx.impactBurst(pick.pickedPoint, n, surfaceKind(pick.pickedMesh));
        if (audio) audio.impact(surfaceKind(pick.pickedMesh), pick.pickedPoint);
        // A knife opens a partition panel in a couple of swings.
        if (destruction) destruction.hit(pick.pickedMesh, pick.pickedPoint, n, 2);
        if (window.__tracks) {
          const wy = window.__waterY;
          if (wy != null && pick.pickedPoint.y < wy - 0.04) {
            window.__tracks.splash(pick.pickedPoint, 0.8, wy);
            if (window.__island && window.__island.wet) window.__island.wet(0.3);
          } else {
            window.__tracks.impact(pick.pickedPoint, n, surfaceKind(pick.pickedMesh), { weapon: "knife", dir });
          }
        }
        return;
      }
      const res = bot ? battle.playerHit(bot, SLOT_DEFS[2].damage * MODS.damage) : battle.playerHitRemote(remote, SLOT_DEFS[2].damage * MODS.damage);
      const hex = window.TEAM_HEX ? window.TEAM_HEX[bot ? bot.team : remote.team] : null;
      if (res.friendly) { showToast("FRIENDLY FIRE IS OFF"); return; }
      if (progress) progress.hit("knife", false);
      if (progress && res.broke) progress.shatter();
      if (res.killed && progress) progress.kill("knife", false);
      if (fx) fx.impactBurst(pick.pickedPoint, n, "body", hex);
      if (audio) audio.hit("flesh");
      const dealt = (res.absorbed || 0) + (res.leaked || 0);
      if (juice && dealt > 0) {
        juice.damage(pick.pickedPoint, dealt, {
          prefix: res.exposed ? "EXPOSED " : "",
          kind: res.leaked > 0 ? "shard" : "shield",
          target: bot ? "b" + bot.id : "r" + remote.id,
        });
      }
      if (res.broke) markShieldBreak();
      if (res.killed && bot && battle.killDir) battle.killDir(bot, ray.direction);
      markHit(res.killed, false, !(res.leaked > 0));
    }

    // ---- grenades ---------------------------------------------------------
    function throwGrenade() {
      if (ammo <= 0) {
        showToast("NO GRENADES LEFT");
        cooldown = 0.4;
        return;
      }
      ammo--;
      ammoLeft[slot] = ammo;
      shots++;
      cooldown = SLOT_DEFS[slot].rate;
      paintAmmo();
      const g = nades.find((n) => !n.live) || nades[0];
      const from = muzzle().clone();
      from.y += 0.06;
      const f = player.state.facing;
      const dir = aimed
        ? camera.getDirection(BABYLON.Axis.Z).normalize()
        : new BABYLON.Vector3(Math.sin(f), 0.2, Math.cos(f)).normalize();
      g.mesh.position.copyFrom(from);
      g.vel.copyFrom(dir.scale(11));
      g.vel.y += 2.4;
      g.type = GADGETS ? GADGETS.grenade().id : "frag";
      g.fuse = GADGETS ? GADGETS.grenade().fuse : 2.1;
      g.blink = 0;
      g.live = true;
      g.mesh.setEnabled(true);
      if (audio) audio.throwNade(from);
      shake = Math.min(shake + 0.02, 0.12);
      bloom = Math.max(bloom, 5);
    }

    // A carried grenade has its fuse held: it is yours until you send it back.
    function grabNade(mesh) {
      const g = nades.find((n) => n.mesh === mesh);
      if (!g || !g.live) return false;
      g.grabbed = true;
      return true;
    }

    function rethrowNade(mesh, dir) {
      const g = nades.find((n) => n.mesh === mesh);
      if (!g) return false;
      g.grabbed = false;
      g.live = true;
      g.fuse = Math.max(0.7, g.fuse || 0.7);
      g.vel.copyFrom(dir.scale(12));
      g.vel.y += 1.4;
      g.mesh.setEnabled(true);
      if (audio) audio.throwNade(g.mesh.position);
      return true;
    }

    function updateNades(dt) {
      for (const g of nades) {
        if (!g.live || g.grabbed) continue;
        g.fuse -= dt;
        g.vel.y -= 18 * dt;
        const p = g.mesh.position;
        p.addInPlace(g.vel.scale(dt));
        for (const c of colliders) {
          if (p.x < c.min.x - NADE_BOX || p.x > c.max.x + NADE_BOX
            || p.z < c.min.z - NADE_BOX || p.z > c.max.z + NADE_BOX
            || p.y < c.min.y - NADE_BOX || p.y > c.max.y + NADE_BOX) continue;
          const dxMin = p.x - (c.min.x - NADE_BOX);
          const dxMax = (c.max.x + NADE_BOX) - p.x;
          const dzMin = p.z - (c.min.z - NADE_BOX);
          const dzMax = (c.max.z + NADE_BOX) - p.z;
          const m = Math.min(dxMin, dxMax, dzMin, dzMax);
          if (m === dxMin) { p.x -= m; g.vel.x = -g.vel.x * 0.42; }
          else if (m === dxMax) { p.x += m; g.vel.x = -g.vel.x * 0.42; }
          else if (m === dzMin) { p.z -= m; g.vel.z = -g.vel.z * 0.42; }
          else { p.z += m; g.vel.z = -g.vel.z * 0.42; }
          g.vel.y *= 0.9;
          if (audio) audio.bounce(p);
        }
        if (p.y < 0.1) {
          p.y = 0.1;
          if (g.vel.y < -1.2 && audio) audio.bounce(p);
          g.vel.y = Math.abs(g.vel.y) * 0.42;
          g.vel.x *= 0.72;
          g.vel.z *= 0.72;
        }
        p.x = clamp(p.x, -21.2, 21.2);
        p.z = clamp(p.z, -21.2, 21.2);
        // Blink faster as the fuse runs out, then go off.
        g.blink += dt;
        nadeMat.emissiveColor = g.fuse < 0.7 && Math.floor(g.blink / 0.12) % 2 === 0
          ? BABYLON.Color3.FromHexString("#ff5a3c")
          : BABYLON.Color3.Black();
        if (g.fuse <= 0) {
          const at = p.clone();
          g.live = false;
          g.mesh.setEnabled(false);
          nadeMat.emissiveColor = BABYLON.Color3.Black();
          if (fx) fx.explosion(at);
          // A blast behind a wall arrives muffled: the room's own colliders
          // decide how much of it reaches the player.
          const occ = window.spAudioSpace
            ? window.spAudioSpace.occlusion(at, player.state.pos, colliders)
            : null;
          if (audio) audio.explosion(at, occ);
          // Foliage is thrown away from the blast and springs back.
          if (window.__island && window.__island.wind && window.__island.wind.blast) {
            window.__island.wind.blast(at, 9, 1.4);
          }
          // The payload decides what happens: frag kills, flash stumbles, EMP
          // drains shields. Only frags crater the ground and wreck the room.
          const gtype = g.type || "frag";
          if (gtype === "flash") {
            if (battle && battle.gadgetBlast) battle.gadgetBlast(at, 7.2, { stumble: 1.3 });
          } else if (gtype === "emp") {
            if (battle && battle.gadgetBlast) battle.gadgetBlast(at, 6.2, { shield: 62 });
          } else if (gtype === "frag" && battle && battle.explode) {
            battle.explode(at, NADE_RADIUS, NADE_DAMAGE, 9);
          }
          // The blast is also what wrecks the room: panels go, furniture goes,
          // debris gets thrown, and everything loose nearby is knocked about.
          if (gtype === "frag" && destruction) destruction.blast(at, NADE_RADIUS, 9, 9);
          // The ground remembers a blast: a scorch and a crater under it.
          if (gtype === "frag" && window.__tracks) {
            // No Axis.Down in this Babylon build: an undefined direction makes
            // pickWithRay throw inside the render loop.
            const down = new BABYLON.Ray(at, new BABYLON.Vector3(0, -1, 0), 8);
            const ground = scene.pickWithRay(down, (m) => !!m.isPickable && !/^nade|^fx|^tr_/i.test(m.name || ""));
            const wy = window.__waterY;
            if (ground && ground.hit && wy != null && ground.pickedPoint.y < wy - 0.05) {
              // A blast over the shallows throws water, not scorch and sand.
              window.__tracks.splash(ground.pickedPoint, 2.4, wy);
            } else if (ground && ground.hit) {
              const gn = (ground.getNormal(true) || BABYLON.Axis.Y).normalize();
              window.__tracks.scorch(ground.pickedPoint, gn, 1.9);
              window.__tracks.crater(ground.pickedPoint, gn, 1.1);
            }
          }
          // Blast shake is the biggest impulse in the game, so it gets its own
          // cap instead of the per-shot one.
          shake = Math.min(shake + 0.4, 0.5);
          fovKick = Math.min(fovKick + 0.05, 0.09);
          bloom = Math.min(bloom + 14, 18);
        }
      }
    }


    // A click with the rifle down used to do nothing at all, which reads as
    // "shooting is broken". Say what is missing instead.
    function showToast(text) {
      if (!toastEl) return;
      toastEl.textContent = text;
      toastEl.classList.add("on");
      toastTimer = 1.4;
    }

    function markHit(kill, head, shield) {
      // js/combat.js owns the markers; this module only reports the hit.
      we("hitmark", { kill: !!kill, head: !!head, shield: !!shield });
      if (window.__combat) window.__combat.hit({ kill: !!kill, head: !!head, shield: !!shield });
    }

    function markShieldBreak() {
      if (window.__combat) window.__combat.shieldBreak();
    }

    // A small readout under the reticle after a hit, so trading is readable.
    function showEnemyHealth(fighter, label) {
      if (!window.__combat || !fighter || !(fighter.maxHp > 0)) return;
      window.__combat.enemyHealth(fighter.hp / fighter.maxHp, label);
    }

    function placeMark(p, n) {
      const mark = marks[markNext++ % MARK_MAX];
      if (fx) fx.alignZ(n, mark.rotationQuaternion);
      mark.position.copyFrom(p.add(n.scale(0.012)));
      mark.setEnabled(true);
    }

    // Gun Game hands the player the next rung of the ladder.
    function gunGameStep(step) {
      if (step === "pistol") return switchSlot(1);
      if (step === "knife") return switchSlot(2);
      const v = window.spVariant ? window.spVariant(step) : null;
      if (!v) return switchSlot(0);
      SLOT_DEFS[0] = Object.assign(SLOT_DEFS[0], {
        key: v.id, label: v.label, ammo: v.ammo, rate: v.rate, damage: v.damage,
        reload: v.reload, recoil: v.recoil, auto: v.auto,
      });
      ammoLeft[0] = v.ammo;
      if (slot === 0) { ammo = v.ammo; paintAmmo(); }
      showToast(v.name + " \u2014 " + v.label);
      return switchSlot(0);
    }
    window.__gunGame = gunGameStep;

    function fire() {
      if (window.__tkHeavy) return;
      const tkRules = battle && battle.mode ? battle.mode() : null;
      if (tkRules && tkRules.propsOnly) return;
      if (battle && battle.scavenging && battle.scavenging()) return;
      if (battle && battle.propRung && battle.propRung()) return;
      if (inspectT > 0) return;
      const def = SLOT_DEFS[slot];
      if (def.key === "grenade") { throwGrenade(); return; }
      if (def.key === "knife") { swingKnife(); return; }
      ammo--;
      shots++;
      if (progress) progress.shot(def.key);
      paintAmmo();
      we("shot", { kind: def.key, ammo, mag: def.ammo });
      cooldown = def.rate;
      const rk = def.recoil;
      // Recoil is the weapon's own pattern, not one shared number: it climbs,
      // drifts left then right, and the spray resets when you stop firing.
      const identity = identityOf(slot);
      const kick = HANDLING && identity
        ? HANDLING.recoilAt(identity, spray)
        : { pitch: RECOIL_PITCH * rk, yaw: 0 };
      player.camPitch = clamp(player.camPitch - kick.pitch * recoilMul, -1.1, 1.1);
      player.camYaw += kick.yaw * recoilMul + (Math.random() - 0.5) * RECOIL_YAW * rk;
      spray += 1;
      sinceShot = 0;
      shake = Math.min(shake + SHAKE_PER_SHOT * rk, 0.12);
      // FOV punches out for a few frames and the crosshair blooms: the kick you
      // feel even when the camera recoil has already been re-centred by hand.
      fovKick = Math.min(fovKick + FOV_KICK * rk, FOV_KICK * 3);
      bloom = Math.min(bloom + BLOOM_SHOT * rk, 13);

      const from = muzzle().clone();
      // Over the shoulder the crosshair is a real reticle, so shoot where the
      // camera looks. In the chase camera the crosshair sits on the player’s own
      // back: that ray hit the floor ~5 m ahead and drew the impact over the
      // body, so hip fire leaves the muzzle level along the facing direction.
      let ray;
      if (aimed) {
        ray = scene.createPickingRay(engine.getRenderWidth() * 0.5, engine.getRenderHeight() * 0.5, BABYLON.Matrix.Identity(), camera);
      } else {
        const f = player.state.facing;
        ray = new BABYLON.Ray(from, new BABYLON.Vector3(Math.sin(f), 0, Math.cos(f)), RANGE);
      }
      const pick = scene.pickWithRay(ray, isPickable);
      const to = pick && pick.hit ? pick.pickedPoint.clone() : ray.origin.add(ray.direction.scale(RANGE));

      if (fx) {
        fx.muzzleFlash(from, Math.random() * 6.283, WP ? WP.flash(def.key) : null);
        fx.shotTracer(from, to, ammo === 0 ? "#ff7a2a" : null);
        const f = player.state.facing;
        fx.ejectShell(from, new BABYLON.Vector3(Math.cos(f), 0, -Math.sin(f)));
      }
      if (audio) audio.shot(def.key, from);
      // A round cracking past someone's head is a hit they can feel without
      // taking damage, so it gets its own cue at the miss point.
      if (audio && audio.whiz && battle && battle.state) {
        const st = battle.state();
        for (const b of st.bots || []) {
          if (!b.alive) continue;
          const miss = window.spAudioSpace
            ? window.spAudioSpace.whizz(from, ray.direction, { x: b.pos[0], y: b.pos[1] + 1.2, z: b.pos[2] })
            : null;
          if (miss && miss.active) {
            audio.whiz({ x: miss.at.x, y: miss.at.y, z: miss.at.z });
            break;
          }
        }
      }
      if (pick && pick.hit) {
        const n = (pick.getNormal(true) || BABYLON.Axis.Y).normalize();
        const bot = battle ? battle.botOf(pick.pickedMesh) : null;
        const remote = !bot && battle ? battle.remoteOf(pick.pickedMesh) : null;
        if (bot || remote) {
          // A combatant, not scenery: the shield rules decide what the hit does,
          // so no bullet hole is left on the body. Remote players run the same
          // rules and the relay carries the damage to their machine.
          // Damage zones: above the shoulders is a headshot, below the knee a
          // glancing hit. The rest of the body is the baseline round.
          const head = !!bot && (pick.pickedPoint.y - bot.pos.y) > 1.5;
          const low = !!bot && !head && (pick.pickedPoint.y - bot.pos.y) < 0.75;
          const zone = head ? 1.6 : low ? 0.8 : 1;
          const res = bot
            ? battle.playerHit(bot, def.damage * zone * MODS.damage, { head, weapon: def.key })
            : battle.playerHitRemote(remote, def.damage * zone * MODS.damage, { head, weapon: def.key });
          const team = bot ? bot.team : remote.team;
          const hex = window.TEAM_HEX ? window.TEAM_HEX[team] : null;
          if (res.friendly) showToast("FRIENDLY FIRE IS OFF");
          else {
            hits++;
            if (progress) progress.hit(def.key, head);
            if (progress && res.broke) progress.shatter();
            if (audio) audio.hit(res.leaked > 0 ? "flesh" : "shield");
            showEnemyHealth((bot || remote).fighter, bot ? "BOT " + bot.label : "OPERATOR");
            if (res.broke) markShieldBreak();
          }
          if (fx) fx.impactBurst(pick.pickedPoint, n, "body", hex);
          const dealt = (res.absorbed || 0) + (res.leaked || 0);
          if (juice && dealt > 0) {
            juice.damage(pick.pickedPoint, dealt, {
              kind: res.leaked > 0 ? "shard" : head ? "crit" : "shield",
              target: bot ? "b" + bot.id : "r" + remote.id,
              prefix: res.exposed ? "EXPOSED " : res.broke ? "BREAK " : "",
            });
          }
          if (res.killed && progress) progress.kill(def.key, head);
          if (res.killed && window.__spModeSession && window.__spModeSession.rules.ladder) {
            const step = window.__spModeSession.playerKill(def.key);
            if (step.upgraded && window.__gunGame) window.__gunGame(step.gun);
          }
          if (res.killed && bot && battle.killDir) battle.killDir(bot, ray.direction);
          markHit(res.killed, head, !(res.leaked > 0));
        } else {
          hits++;
          const dummy = dummyOf(pick.pickedMesh);
          if (dummy && dummy.t < 0) dummy.t = 0;
          const kind = surfaceKind(pick.pickedMesh);
          if (fx) {
            fx.impactBurst(pick.pickedPoint, n, kind);
            // A shallow hit on hard cover bounces the round off the surface.
            if ((kind === "metal" || kind === "stone") && Math.random() < (kind === "metal" ? 0.45 : 0.2)) {
              fx.ricochet(pick.pickedPoint, n, ray.direction);
            }
          }
          if (audio) audio.impact(kind, pick.pickedPoint);
          if (destruction) {
            // Walls and furniture chip, then break; shots that pass a desk or a
            // lamp rock it, so the room answers every fight in it.
            destruction.hit(pick.pickedMesh, pick.pickedPoint, n, 1);
            destruction.nudge(pick.pickedPoint, 1.5, 1);
          }
          placeMark(pick.pickedPoint, n);
          // The round, not the surface alone, sizes the mark it leaves. A hit
          // below the sea surface throws up water instead of a divot.
          if (window.__tracks) {
            const wy = window.__waterY;
            if (wy != null && pick.pickedPoint.y < wy - 0.04) {
              window.__tracks.splash(pick.pickedPoint, 1.15, wy);
            } else {
              window.__tracks.impact(pick.pickedPoint, n, kind, { weapon: def.key, dir: ray.direction });
            }
          }
        }
      }
      if (fireLog) {
        console.log("FIRE", shots, "ammo", ammo, "len", to.subtract(from).length().toFixed(1),
          "from", from.x.toFixed(2), from.y.toFixed(2), from.z.toFixed(2),
          "to", to.x.toFixed(2), to.y.toFixed(2), to.z.toFixed(2),
          "hit", pick && pick.hit ? pick.pickedMesh.name : "miss", "hits", hits);
      }
    }

    // Shard shot: same aim as the rifle, but the damage lands on health and
    // never touches the target's shield (js/shields.js handles that).
    function fireShard() {
      if (!battle) return;
      shardCooldown = SHARD_COOLDOWN;
      if (battle.playerShardReady() <= 0) {
        showToast("NO SHARDS — BREAK A SHIELD");
        return;
      }
      const from = muzzle().clone();
      let ray;
      if (aimed) {
        ray = scene.createPickingRay(engine.getRenderWidth() * 0.5, engine.getRenderHeight() * 0.5, BABYLON.Matrix.Identity(), camera);
      } else {
        const f = player.state.facing;
        ray = new BABYLON.Ray(from, new BABYLON.Vector3(Math.sin(f), 0, Math.cos(f)), RANGE);
      }
      const pick = scene.pickWithRay(ray, isPickable);
      const bot = pick && pick.hit ? battle.botOf(pick.pickedMesh) : null;
      const remote = !bot && pick && pick.hit ? battle.remoteOf(pick.pickedMesh) : null;
      const to = pick && pick.hit ? pick.pickedPoint.clone() : ray.origin.add(ray.direction.scale(RANGE));
      if (fx) {
        fx.muzzleFlash(from, Math.random() * 6.283);
        fx.shotTracer(from, to);
      }
      shake = Math.min(shake + 0.09, 0.16);
      fovKick = Math.min(fovKick + FOV_KICK * 2, FOV_KICK * 4);
      bloom = Math.min(bloom + 8, 15);
      if (bot || remote) {
        const res = bot ? battle.playerShardHit(bot) : battle.playerShardHitRemote(remote);
        const hex = window.TEAM_HEX ? window.TEAM_HEX[bot ? bot.team : remote.team] : null;
        if (res.friendly) showToast("FRIENDLY FIRE IS OFF");
        else if (fx) fx.impactBurst(pick.pickedPoint, (pick.getNormal(true) || BABYLON.Axis.Y).normalize(), "body", hex);
        if (juice && res.leaked > 0) juice.damage(pick.pickedPoint, res.leaked, { kind: "shard", target: bot ? "b" + bot.id : "r" + remote.id, life: 1.05, prefix: res.exposed ? "EXPOSED " : "" });
      } else {
        battle.playerShardMiss();
      }
      markHit(false, false, true);
    }

    function update(dt, up, aim) {
      // Raising or lowering the rifle is the game's weapon switch: kick the
      // crosshair and the ammo chip so the change is felt, not just seen.
      if (!!up !== rifleUp) {
        if (!up) cancelInspect();
        shake = Math.min(shake + 0.018, 0.12);
        if (up) bloom = Math.max(bloom, 7);
        rifleUp = !!up;
        if (crossEl) { crossEl.classList.remove("live"); void crossEl.offsetWidth; crossEl.classList.add("live"); }
        if (ammoEl) { ammoEl.classList.remove("swap"); void ammoEl.offsetWidth; ammoEl.classList.add("swap"); }
      }
      aimed = !!aim;
      if (inspectT > 0) {
        inspectT = Math.max(0, inspectT - dt);
        // Sprinting or aiming takes the weapon back: the show is for a still
        // moment, not something that fights the camera in a fight.
        if (inspectT > 0 && (aimed || player.state.speed > 5.2)) {
          inspectT = 0;
          if (player.setInspect) player.setInspect(false);
        } else if (inspectT <= 0 && player.setInspect) player.setInspect(false);
      }
      const inspectPose = inspectT > 0 && WP ? WP.inspect(inspectDur - inspectT, inspectDur) : null;
      shardCooldown = Math.max(0, shardCooldown - dt);
      if (shardQueued) {
        shardQueued = false;
        if (!rifleUp) showToast("HOLD F TO RAISE THE WEAPON");
        else if (slot !== 0) showToast("SHARDS FIRE FROM THE RIFLE — PRESS 1");
        else if (shardCooldown <= 0) fireShard();
      }
      if (crossEl) crossEl.classList.toggle("hidden", !rifleUp || inspectT > 0);
      cooldown = Math.max(0, cooldown - dt);
      const def = SLOT_DEFS[slot];
      if (raiseT > 0) raiseT = Math.max(0, raiseT - dt);
      if (reloadTimer > 0) {
        reloadTimer -= dt;
        if (reloadTimer <= 0) {
          ammo = Math.min(def.ammo, pendingReload || def.ammo);
          pendingReload = 0;
          ammoLeft[slot] = ammo;
          paintAmmo();
          we("reloadEnd", { kind: def.key, ammo, mag: def.ammo });
        }
      } else if (ammo <= 0 && def.reload > 0) {
        const identity = identityOf(slot);
        const rl = HANDLING && identity ? HANDLING.reloadFor(identity, ammo) : null;
        reloadDur = (rl ? rl.seconds : def.reload) * MODS.reload;
        reloadTimer = reloadDur;
        pendingReload = rl ? rl.to : def.ammo;
        we("reloadStart", { kind: identity || def.key, dur: reloadDur, empty: true });
        setAmmoText("RELOADING");
        fireQueued = false;
        if (audio && audio.reloadFor) audio.reloadFor(identity || def.key, rl ? rl.kind : "empty");
        else if (audio) audio.reload();
        // The spent magazine leaves the hand and lands on its own.
        if (fx) {
          const f = player.state.facing;
          fx.dropMag(
            new BABYLON.Vector3(
              player.state.pos.x + Math.sin(f) * 0.4,
              player.state.pos.y + 1.15,
              player.state.pos.z + Math.cos(f) * 0.4
            ),
            new BABYLON.Vector3(Math.sin(f), 0, Math.cos(f))
          );
        }
      } else if ((def.auto && trigger) || fireQueued || (forceFire && def.key === "rifle")) {
        const identity = identityOf(slot);
        const settle = HANDLING && identity ? HANDLING.base(identity).sprintToFire : 0;
        if (rifleUp && cooldown <= 0 && sprintFor >= settle) fire();
        else if (rifleUp && sprintFor < settle) {
          // Sprint-to-fire: the heavier the gun, the longer the settle. Saying
          // so once is better than a trigger that silently does nothing.
          if (cooldown <= 0) { cooldown = 0.28; showToast("SPRINTING \u2014 SETTLE"); }
        } else if (!rifleUp && cooldown <= 0) {
          cooldown = 0.6;
          showToast("HOLD F TO RAISE " + def.label + " \u00b7 1-4 SWITCH");
        }
        fireQueued = false;
      }
      // Sprint state feeds the weapon's own settle timer.
      if (player.state.grounded && player.state.speed > 4.6) sprintFor = 0;
      else sprintFor += dt;
      sinceShot += dt;
      const sprayReset = HANDLING && identityOf(slot) ? HANDLING.base(identityOf(slot)).recoil.reset : 0.34;
      if (sinceShot > sprayReset) spray = 0;
      // Says what is missing until the first shot lands, then stays out of the way.
      if (gunHintEl) gunHintEl.classList.toggle("on", !rifleUp && shots === 0);
      // Reload is a UI event, not just a label swap: a bar fills over the 1.45 s.
      if (reloadEl) reloadEl.classList.toggle("on", reloadTimer > 0);
      const rt = def.reload || 1;
      if (reloadFill) reloadFill.style.width = reloadTimer > 0 ? Math.round((1 - reloadTimer / rt) * 100) + "%" : "0%";
      if (ammoEl) ammoEl.classList.toggle("low", def.reload > 0 && ammo <= Math.max(2, Math.ceil(def.ammo * 0.2)) && reloadTimer <= 0);
      // Held props for the non-rifle slots, bobbing with the walk.
      const showProp = rifleUp && slot !== 0;
      const propKey = def.key;
      props.knife.setEnabled(showProp && propKey === "knife");
      props.pistol.setEnabled(showProp && propKey === "pistol");
      props.grenade.setEnabled(showProp && propKey === "grenade");
      if (showProp) {
        const bob = Math.sin(performance.now() / 150) * 0.01 * Math.min(1, player.state.speed / 5);
        // One pose composes the three held-weapon moments: the inspect turn, a
        // reload dip and the raise after a slot change.
        const rp = WP && reloadTimer > 0 && reloadDur > 0 ? WP.reload(reloadDur - reloadTimer, reloadDur) : null;
        const ra = WP && raiseDur > 0 ? WP.raise(raiseDur - raiseT, raiseDur).amount : 1;
        const pose = {
          pitch: (inspectPose ? inspectPose.pitch : 0) + (rp ? rp.tilt : 0),
          yaw: inspectPose ? inspectPose.yaw : 0,
          roll: (inspectPose ? inspectPose.roll : 0) + (rp ? rp.roll : 0),
          lift: (inspectPose ? inspectPose.lift : 0) - (rp ? rp.dip : 0) - 0.14 * (1 - ra),
        };
        const reach = inspectPose ? 0.06 : 0;
        const root = props[propKey];
        root.scaling.setAll(0.84 + 0.16 * ra);
        if (propKey === "knife") placeProp(props.knife, 0.5 + reach, 1.3 + bob, 0.2, -0.28, pose);
        else if (propKey === "pistol") placeProp(props.pistol, 0.5 + reach, 1.36 + bob, 0.16, 0.02, pose);
        else placeProp(props.grenade, 0.46 + reach, 1.34 + bob, 0.18, 0.1, pose);
      }
      if (GADGETS) GADGETS.tick(dt);
      updateNades(dt);
      updateDummies(dt);
      if (fx) fx.update(dt);

      // Camera kick: the controller wrote camera.fov earlier this frame, so the
      // shot's punch rides on top of it and decays before the next frame.
      if (fovKick > 0.0004) {
        camera.fov += fovKick;
        fovKick *= Math.exp(-9 * dt);
      } else fovKick = 0;
      if (bloom > 0.05) bloom *= Math.exp(-7 * dt);
      else bloom = 0;
      if (crossEl) crossEl.style.setProperty("--bloom", bloom.toFixed(2) + "px");

      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0 && toastEl) toastEl.classList.remove("on");
      }

      // Screen shake: the camera was already placed by the controller this
      // frame, so a decaying random offset here reads as an impulse and is
      // overwritten next frame.
      if (shake > 0) {
        const ss = window.__settings && window.__settings.get ? window.__settings.get().shakeScale : 1;
        shakeOff.set((Math.random() - 0.5) * shake * ss, (Math.random() - 0.5) * shake * 0.6 * ss, (Math.random() - 0.5) * shake * ss);
        camera.position.addInPlace(shakeOff);
        shake = Math.max(0, shake - dt * SHAKE_DECAY * shake - dt * 0.02);
      }
    }

    function reset() {
      cancelInspect();
      slot = 0;
      for (let i = 0; i < SLOT_DEFS.length; i++) ammoLeft[i] = SLOT_DEFS[i].ammo;
      ammo = ammoLeft[0];
      cooldown = 0;
      reloadTimer = 0;
      shots = 0;
      hits = 0;
      shake = 0;
      fovKick = 0;
      bloom = 0;
      for (const g of nades) { g.live = false; g.mesh.setEnabled(false); }
      setRifleVisible(true);
      if (reloadEl) reloadEl.classList.remove("on");
      paintAmmo();
    }

    paintAmmo();
    const activeSparks = () => (!fx || !fx.sparks ? -1
      : fx.sparks.getActiveCount ? fx.sparks.getActiveCount() : (fx.sparks.particles || []).length);
    return {
      update, fire, reset, pickGun, refill,
      setTrigger: (on) => { trigger = !!on; },
      queueFire: () => { fireQueued = true; },
      selectSlot: (i) => switchSlot(Number(i) || 0),
      cycleGrenadePayload, useAbility, queueShard, refundAbility, smother, grabNade, rethrowNade, inspect: startInspect,
      // Read-only snapshot; the battle HUD calls it from hit and death paths.
      state: () => ({ slot: SLOT_DEFS[slot].key, ammo, ammoText: SLOT_DEFS[slot].key === "knife" ? "inf" : ammo, reloadTimer, shots, hits, rifleUp, shake, queued: fireQueued, grenades: ammoLeft[3], live: nades.filter((g) => g.live).length, shards: battle ? battle.playerShardReady() : 0, down: dummies.filter((d) => d.t >= 0).length,
        identity: identityOf(slot), spray, sprintFor: +sprintFor.toFixed(2), reloadTactical: ammo > 0 && SLOT_DEFS[slot].reload > 0,
        inspect: inspectT > 0, inspectLeft: +inspectT.toFixed(2),
        muzzle: [+muzzle().x.toFixed(2), +muzzle().y.toFixed(2), +muzzle().z.toFixed(2)], hasMuzzle: !!hand, fx: !!fx, sparks: activeSparks() }),
    };
  }

  window.createWeapon = create;
})();
