// Telekinesis: grab, carry, charge, throw.
//
// The prop's size sets the weight class. Light props fly far and hum high;
// heavy props need both hands, slow your walk, land short and hit hard. Holding
// charges the throw, the reticle bracket and tag name what is in reach, and the
// readout above the feet shows the charge. Distant props are dragged in, a
// thrown prop can be caught, and the last throw can be recalled.
//
// No physics engine: one carried body at a time, gravity after release, and the
// collider entry follows the mesh so the hole it leaves is not an invisible wall.
(() => {
  "use strict";
  const REACH = 8;            // instant pick range
  const DRAG_REACH = 14;      // props inside this get dragged instead of refused
  const HOLD = 1.9;           // metres in front of the player while carried
  const THROW = 13;           // launch speed at full charge, medium prop
  const LIFT = 3.2;
  const GRAVITY = 26;
  const BOUNCE = 0.32;
  const DRAG = 0.76;
  const LIMIT = 22.5;
  const SETTLE = 0.9;
  const CHARGE = 0.9;         // seconds of holding for full power
  const SCAN = 0.07;          // target scan period
  const MAX_RADIUS = 2.1;
  const CATCH_RANGE = 2.6;
  const RECALL_TIME = 3.2;    // seconds a throw stays recallable
  const SELF_PULL_CD = 3.5;
  const SKIP = /^(impact|fx|mp\d|bot\d|dummy|sc[A-Z]|floor|tk)/;
  const BODY = /Body\.002|Barrel|Scope|Metal Parts|Rivets|Straps|mannequin/i;
  const RAYS = [[0, 0], [34, 0], [-34, 0], [0, 30], [0, -30]];

  const WEIGHTS = {
    light: { id: "light", label: "LIGHT", throw: 1.14, lift: 1.12, speed: 1.0, power: 0.85, rumble: 0.06 },
    medium: { id: "medium", label: "MEDIUM", throw: 1.0, lift: 1.0, speed: 0.92, power: 1.0, rumble: 0.1 },
    heavy: { id: "heavy", label: "HEAVY", throw: 0.82, lift: 0.86, speed: 0.76, power: 1.45, rumble: 0.18 },
  };

  function weightOf(radius) {
    if (radius <= 0.55) return WEIGHTS.light;
    if (radius <= 1.15) return WEIGHTS.medium;
    return WEIGHTS.heavy;
  }

  function create(scene, camera, opts) {
    const player = opts.player;
    const colliders = opts.colliders || [];
    const destruction = opts.destruction || null;
    const toast = document.getElementById("toast");
    const engine = scene.getEngine();
    const ui = {
      tag: document.getElementById("tk-tag"),
      tagName: document.querySelector("#tk-tag b"),
      tagMeta: document.querySelector("#tk-tag small"),
      reach: document.getElementById("tk-reach"),
      carry: document.getElementById("tk-carry"),
      carryName: document.getElementById("tk-carry-name"),
      carryMeta: document.getElementById("tk-carry-meta"),
      power: document.getElementById("tk-power-fill"),
      touch: document.getElementById("tk-touch"),
      combo: document.getElementById("tk-combo"),
    };

    let held = null;
    let aim = null;
    let aimList = [];
    let aimIndex = 0;
    let pull = null;           // { mesh, t, from } for a dragged prop
    let lastThrown = null;
    let lastThrownAt = 0;
    let selfPullCd = 0;
    let combo = 0;
    let comboT = 0;
    let scanIn = 0;
    let toastIn = 0;
    let trailAt = 0;
    const flying = [];
    const platforms = [];   // props deliberately dropped as stand-on steps
    const dir = new BABYLON.Vector3();
    const point = new BABYLON.Vector3();
    const tmp = new BABYLON.Vector3();

    const cfg = () => {
      const s = window.__settings && window.__settings.get ? window.__settings.get() : null;
      return s || window.SP_SETTINGS_DEFAULTS || {};
    };
    const emit = (type, data) => {
      if (!window.__spTkEvent) return;
      try { window.__spTkEvent(type, data || {}); } catch (e) { /* presentation only */ }
    };
    const mods = () => {
      const l = window.__loadout && window.__loadout.mods ? window.__loadout.mods() : null;
      const base = l && l.tk ? l.tk : { reach: 1, throw: 1, power: 1, carry: 1 };
      const grip = window.__tkGrip ? 1.08 : 1;
      return { reach: base.reach * grip, throw: base.throw * grip, power: base.power, carry: base.carry };
    };
    const modeRules = () => {
      const b = window.__battle && window.__battle.mode ? window.__battle.mode() : null;
      return b || null;
    };

    function say(text) {
      if (!toast) return;
      toast.textContent = text;
      toast.classList.add("on");
      toastIn = 1.5;
    }

    function underPlayer(mesh) {
      for (let n = mesh; n; n = n.parent) if (n.name === "mannequin") return true;
      return false;
    }

    const grabbable = (m) => !!m.isPickable && m.isEnabled() && m.getTotalVertices && m.getTotalVertices() > 0
      && !SKIP.test(m.name || "") && !BODY.test(m.name || "") && !underPlayer(m);

    function colliderFor(mesh) {
      let best = null;
      let bestDist = 1.2;
      const bb = mesh.getBoundingInfo().boundingBox;
      const centre = bb.centerWorld;
      for (const c of colliders) {
        if (c.mesh === mesh) return c;
        if (c.mesh) continue;
        const d = Math.hypot((c.min.x + c.max.x) / 2 - centre.x, (c.min.z + c.max.z) / 2 - centre.z);
        if (d < bestDist) { bestDist = d; best = c; }
      }
      return best;
    }

    function worldBounds(mesh) {
      mesh.computeWorldMatrix(true);
      const info = mesh.getBoundingInfo();
      info.update(mesh.getWorldMatrix());
      return info.boundingBox;
    }

    function syncCollider(mesh, c) {
      if (!c) return;
      const bb = worldBounds(mesh);
      c.min.copyFrom(bb.minimumWorld);
      c.max.copyFrom(bb.maximumWorld);
    }

    function labelOf(mesh) {
      return String(mesh.name || "PROP")
        .replace(/[_.]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^TK /i, "")
        .trim()
        .toUpperCase()
        .slice(0, 22) || "PROP";
    }

    function screenRay(dx, dy) {
      const w = engine.getRenderWidth();
      const h = engine.getRenderHeight();
      const ray = scene.createPickingRay(w / 2 + dx, h / 2 + dy, BABYLON.Matrix.Identity(), camera);
      ray.length = Math.max(REACH, DRAG_REACH) * 3;
      return ray;
    }

    // Five rays in a shallow cone, so a prop slightly off the reticle still
    // reads. The list is ordered by how close each hit sits to the centre.
    function scanTargets() {
      const out = [];
      for (const [dx, dy] of RAYS) {
        const pick = scene.pickWithRay(screenRay(dx, dy), grabbable);
        if (!pick || !pick.hit || !pick.pickedMesh) continue;
        const mesh = pick.pickedMesh;
        if (out.some((t) => t.mesh === mesh)) continue;
        const radius = mesh.getBoundingInfo().boundingSphere.radiusWorld;
        const prop = !destruction || !destruction.hasProp || destruction.hasProp(mesh);
        if (!prop && radius > MAX_RADIUS) continue;
        const dist = BABYLON.Vector3.Distance(camera.position, pick.pickedPoint);
        out.push({
          mesh,
          point: pick.pickedPoint,
          distance: dist,
          radius,
          big: radius > MAX_RADIUS,
          weight: weightOf(radius),
          label: labelOf(mesh),
          tag: mesh.metadata && mesh.metadata.tkTag ? String(mesh.metadata.tkTag) : null,
        });
      }
      return out;
    }

    function currentTarget() {
      if (!aimList.length) return null;
      if (aimIndex >= aimList.length) aimIndex = 0;
      return aimList[aimIndex];
    }

    function setText(el, text) {
      if (el && el.__tk !== text) { el.__tk = text; el.textContent = text; }
    }

    function hideHud() {
      if (ui.tag) ui.tag.classList.remove("on", "big");
      if (ui.carry) ui.carry.classList.remove("on");
      if (ui.reach) ui.reach.classList.remove("on");
      glow(null);
    }

    // ---- preview geometry -------------------------------------------------
    let arcMesh = null;
    let landRing = null;
    let sheen = null;
    let sheenMesh = null;
    function glow(mesh) {
      if (sheenMesh === mesh) return;
      try {
        if (!sheen) sheen = new BABYLON.HighlightLayer("tkSheen", scene);
        if (sheenMesh) sheen.removeMesh(sheenMesh);
        sheenMesh = mesh || null;
        if (sheenMesh) {
          sheen.addMesh(sheenMesh, BABYLON.Color3.FromHexString("#ffd27a"));
        }
      } catch (e) { /* highlight layer unsupported */ }
    }
    function ensurePreview() {
      if (!arcMesh) {
        const seed = [];
        for (let i = 0; i < 23; i++) seed.push(new BABYLON.Vector3(0, -50, 0));
        arcMesh = BABYLON.MeshBuilder.CreateLines("tkArc", { points: seed, updatable: true }, scene);
        arcMesh.color = BABYLON.Color3.FromHexString("#ffd27a");
        arcMesh.isPickable = false;
        arcMesh.alpha = 0.7;
        arcMesh.setEnabled(false);
      }
      if (!landRing) {
        landRing = BABYLON.MeshBuilder.CreateTorus("tkLand", { diameter: 0.9, thickness: 0.045, tessellation: 24 }, scene);
        const m = new BABYLON.StandardMaterial("tkLandMat", scene);
        m.emissiveColor = BABYLON.Color3.FromHexString("#ffd27a");
        m.disableLighting = true;
        m.alpha = 0.85;
        landRing.material = m;
        landRing.isPickable = false;
        landRing.setEnabled(false);
      }
    }

    function hidePreview() {
      if (arcMesh) arcMesh.setEnabled(false);
      if (landRing) landRing.setEnabled(false);
    }

    // A cheap ballistic preview: the same gravity the throw uses, drawn as a
    // dotted line (a plain line, but it reads as an arc) with a landing ring.
    function paintPreview(weight, charge) {
      ensurePreview();
      const c = Math.min(1, charge);
      const perfect = c >= 0.92;
      const power = (0.55 + 0.45 * c) * (perfect ? 1.12 : 1);
      const rules = modeRules();
      const g = GRAVITY * (rules && rules.gravity ? rules.gravity : 1);
      const speed = THROW * weight.throw * power * mods().throw;
      const f = player.state.facing;
      const from = new BABYLON.Vector3(
        player.state.pos.x + Math.sin(f) * (held ? held.reach : HOLD),
        player.state.pos.y + 0.9,
        player.state.pos.z + Math.cos(f) * (held ? held.reach : HOLD)
      );
      // Match release exactly: the throw uses the camera direction (pitch
      // included) plus the same lift, so an upward aim lands where the arc says.
      const aimDir = camera.getDirection(BABYLON.Axis.Z).normalize();
      const v = aimDir.scale(speed);
      v.y += LIFT * weight.lift * (0.7 + 0.3 * power);
      if (landRing && landRing.material) {
        landRing.material.emissiveColor = BABYLON.Color3.FromHexString(perfect ? "#fff3c4" : "#ffd27a");
      }
      const pts = [from.clone()];
      const p = from.clone();
      let landed = false;
      for (let i = 0; i < 22; i++) {
        if (!landed) {
          v.y -= g * 0.035;
          p.addInPlace(v.scale(0.035));
          if (p.y < 0.05) { p.y = 0.05; landed = true; }
        }
        pts.push(p.clone());
      }
      BABYLON.MeshBuilder.CreateLines("tkArc", { points: pts, instance: arcMesh });
      arcMesh.setEnabled(true);
      const end = pts[pts.length - 1];
      landRing.position.set(end.x, Math.max(0.03, end.y), end.z);
      landRing.setEnabled(true);
    }

    function releaseSensitivity(body) {
      if (body && body.sens != null && player.setSensitivity) {
        player.setSensitivity(body.sens);
        body.sens = null;
      }
    }

    function rumble(strength) {
      const pads = window.__gamepads;
      if (pads && pads.rumble) { try { pads.rumble(strength, 70); } catch (e) { /* no pad */ } }
    }

    function attach(target) {
      const mesh = target.mesh;
      mesh.unfreezeWorldMatrix();
      mesh.computeWorldMatrix(true);
      // Debris and other unregistered bits carry without a collider: stealing
      // a nearby crate's box would make it an invisible wall.
      const registered = !destruction || !destruction.hasProp || destruction.hasProp(mesh);
      const collider = registered ? colliderFor(mesh) : null;
      if (collider) { collider.min.set(0, 0, 0); collider.max.set(0, 0, 0); }
      const rest = mesh.position.y - worldBounds(mesh).minimumWorld.y;
      const s = cfg();
      const weight = target.weight || weightOf(target.radius);
      const body = {
        mesh,
        collider,
        rest: rest + 0.015,
        offset: s.carrySway === false ? new BABYLON.Vector3() : mesh.position.subtract(target.point || mesh.position).scaleInPlace(0.35),
        prev: mesh.position.clone(),
        velocity: new BABYLON.Vector3(),
        spin: new BABYLON.Vector3(),
        reach: Math.min(3.8, Math.max(HOLD, (target.radius || 0.4) * 1.9)),
        weight,
        label: target.label || labelOf(mesh),
        charge: 0,
        sens: null,
        aim: false,
        registered,
        lastFacing: player.state.facing,
      };
      const scale = Number(s.carrySensitivity);
      if (player.setSensitivity && Number.isFinite(scale) && scale !== 1 && player.getSensitivity) {
        body.sens = player.getSensitivity();
        player.setSensitivity(body.sens * scale);
      }
      // A live grenade: hold its fuse and send it back.
      if (mesh.metadata && mesh.metadata.tkNade != null && window.__weapon && window.__weapon.grabNade) {
        body.nade = window.__weapon.grabNade(mesh);
      }
      held = body;
      if (player.setCarryScale) player.setCarryScale(weight.speed * mods().carry);
      if (destruction) destruction.hold(mesh, true);
      if (window.__audio && window.__audio.carryStart) window.__audio.carryStart(weight.id);
      rumble(weight.rumble);
      emit("grab", { label: body.label, weight: weight.id, pos: mesh.position.clone() });
      say("CARRYING " + body.label + " — " + weight.label);
      paintHud();
      return true;
    }

    // A prop 8–14 m out is dragged in over a short beat instead of refused.
    function beginPull(target) {
      const mesh = target.mesh;
      mesh.unfreezeWorldMatrix();
      const collider = colliderFor(mesh);
      if (collider) { collider.min.set(0, 0, 0); collider.max.set(0, 0, 0); }
      if (destruction) destruction.hold(mesh, true);
      pull = { mesh, target, t: 0, from: mesh.position.clone() };
      if (window.__audio && window.__audio.impact) window.__audio.impact("stone", mesh.position);
      say("PULLING " + target.label);
      return true;
    }

    function catchIncoming() {
      const pos = player.state.pos;
      for (let i = flying.length - 1; i >= 0; i--) {
        const body = flying[i];
        const d = BABYLON.Vector3.Distance(body.mesh.position, new BABYLON.Vector3(pos.x, pos.y + 1, pos.z));
        if (d > CATCH_RANGE) continue;
        const close = new BABYLON.Vector3(pos.x - body.mesh.position.x, 0, pos.z - body.mesh.position.z).normalize();
        if (BABYLON.Vector3.Dot(body.velocity, close) <= 0) continue;
        flying.splice(i, 1);
        if (body.trail) { body.trail.dispose(); body.trail = null; }
        if (destruction) destruction.hold(body.mesh, true);
        attach({
          mesh: body.mesh, point: body.mesh.position, radius: body.mesh.getBoundingInfo().boundingSphere.radiusWorld,
          weight: body.weight, label: body.label,
        });
        say("CAUGHT — " + body.label);
        emit("catch", { label: body.label, pos: body.mesh.position.clone() });
        if (window.__tkStats) window.__tkStats.record("catch");
        rumble(0.3);
        return true;
      }
      return false;
    }

    // The last throw comes back if it is still nearby and the player presses R
    // at nothing.
    function recall() {
      if (!lastThrown || performance.now() - lastThrownAt > RECALL_TIME * 1000) return false;
      const d = BABYLON.Vector3.Distance(lastThrown.mesh.position, player.state.pos);
      if (d > DRAG_REACH) return false;
      if (flying.includes(lastThrown)) {
        flying.splice(flying.indexOf(lastThrown), 1);
        if (lastThrown.trail) { lastThrown.trail.dispose(); lastThrown.trail = null; }
      }
      emit("recall", { mesh: lastThrown.mesh, label: lastThrown.label });
      beginPull({
        mesh: lastThrown.mesh, radius: lastThrown.radius || 0.4,
        weight: lastThrown.weight, label: lastThrown.label,
        point: lastThrown.mesh.position.clone(),
      });
      lastThrown = null;
      return true;
    }

    // Pull yourself to a heavy anchor: a short, cooldown-gated lunge.
    function selfPull(target) {
      if (selfPullCd > 0 || !target) return false;
      const to = target.point.subtract(player.state.pos);
      to.y = Math.max(0, to.y * 0.3);
      to.normalize();
      player.state.vel.addInPlace(to.scale(9.5));
      player.state.vel.y += 2.2;
      selfPullCd = SELF_PULL_CD;
      if (window.__audio && window.__audio.whoosh) window.__audio.whoosh();
      rumble(0.3);
      say("KINETIC PULL");
      return true;
    }

    function grab(quiet) {
      if (!window.__spGameStarted) return false;
      if (held) return true;
      if (catchIncoming()) return true;
      const target = currentTarget();
      if (!target) {
        if (!quiet) {
          if (recall()) return true;
          // Air pull: with nothing under the reticle, a prop already in flight
          // becomes an anchor and drags you toward it.
          if (!player.state.grounded && flying.length) {
            let best = null;
            let bestD = DRAG_REACH;
            for (const b of flying) {
              const d = BABYLON.Vector3.Distance(b.mesh.position, player.state.pos);
              if (d > 1.2 && d < bestD) { bestD = d; best = b; }
            }
            if (best) {
              if (selfPull({ point: best.mesh.position.clone() })) {
                say("AIR PULL");
                if (window.__tkStats) window.__tkStats.record("airpull");
                return true;
              }
            }
          }
          const t = scanTargets()[0];
          if (t && !t.big && t.distance > REACH) return beginPull(t);
          if (t && !t.big) return selfPull(t);
          // Nothing to lift: a crate, kit or rifle on the floor still answers.
          const flag = window.__battle && window.__battle.yankFlag ? window.__battle.yankFlag() : false;
          if (flag) { rumble(0.2); return true; }
          const pulled = window.__pickups && window.__pickups.magnet
            ? window.__pickups.magnet(player.state.pos, 12) : null;
          if (pulled) { say("PULLED " + pulled); rumble(0.18); return true; }
          // A prop in reach but behind a wall has its own answer.
          const p = player.state.pos;
          let blocked = false;
          for (const m of scene.meshes) {
            if (!grabbable(m)) continue;
            if (Math.hypot(m.position.x - p.x, m.position.z - p.z) > DRAG_REACH) continue;
            blocked = true;
            break;
          }
          say(blocked ? "NO LINE OF SIGHT — MOVE" : "NOTHING TO PICK UP — LOOK AT SOMETHING");
          emit("whiff", { blocked });
        }
        return false;
      }
      if (target.big) {
        if (!quiet) say("TOO BIG TO CARRY");
        return false;
      }
      if (target.distance > REACH * 1.05) {
        if (!quiet) return beginPull(target);
        return beginPull(target);
      }
      return attach(target);
    }

    function release(forceDrop) {
      if (!held) return false;
      const body = held;
      held = null;
      window.__tkHeavy = false;
      if (player.setCarryScale) player.setCarryScale(1);
      if (body.nade) {
        dir.copyFrom(camera.getDirection(BABYLON.Axis.Z)).normalize();
        if (window.__weapon && window.__weapon.rethrowNade) window.__weapon.rethrowNade(body.mesh, dir);
        releaseSensitivity(body);
        if (window.__audio && window.__audio.carryStop) window.__audio.carryStop();
        say("GRENADE RETURNED");
        paintHud();
        return true;
      }
      if (forceDrop) {
        body.velocity.setAll(0);
        // Air drop: put the prop under the feet as a platform to land on.
        // This is the setup for a skystep, not a throw.
        const airborne = !player.state.grounded && !player.state.down;
        if (airborne) {
          body.mesh.position.set(player.state.pos.x, Math.max(0.12, player.state.pos.y - 0.95), player.state.pos.z);
          body.platformUntil = performance.now() + 2600;
          platforms.push(body);
        }
        syncCollider(body.mesh, body.collider);
        releaseSensitivity(body);
        if (window.__audio && window.__audio.carryStop) window.__audio.carryStop();
        if (destruction) destruction.hold(body.mesh, false);
        if (airborne) emit("skystep", { pos: body.mesh.position.clone() });
        say(airborne ? "SKYSTEP" : "DROPPED");
        if (airborne && window.__tkStats) window.__tkStats.record("skystep");
        paintHud();
        return true;
      }
      const charge = Math.min(1, body.charge || 0);
      const tap = charge < 0.16;
      // Releasing in the top of the charge bar is a skill beat, not a bigger tap.
      const perfect = !tap && charge >= 0.92;
      const crouch = player.state.slide > 0;
      // A live barrier feeds the throw; sprinting adds momentum.
      const barrier = window.__gadgets && window.__gadgets.state().barrier > 0;
      const momentum = 1 + Math.min(0.3, (player.state.speed || 0) * 0.03);
      dir.copyFrom(camera.getDirection(BABYLON.Axis.Z)).normalize();
      // Looking down with a charged prop turns the throw into a slam. The chase
      // camera only pitches about 13 degrees down, so the threshold has to sit
      // inside that range or the move is unreachable.
      const slam = !tap && charge > 0.3 && dir.y < -0.45;
      const power = (tap ? 0.42 : 0.55 + 0.45 * charge) * (perfect ? 1.12 : 1);
      const speed = THROW * body.weight.throw * power * mods().throw * (crouch ? 0.8 : 1) * (barrier ? 1.15 : 1) * momentum;
      // Soft landing: dropping the prop under a fast fall puts a body between
      // you and the floor.
      const falling = !player.state.grounded && player.state.vel && player.state.vel.y < -3.5;
      if (falling) {
        body.mesh.position.set(player.state.pos.x, Math.max(0.12, player.state.pos.y - 0.7), player.state.pos.z);
        body.velocity.setAll(0);
        body.platformUntil = performance.now() + 2600;
        platforms.push(body);
        say("SKYSTEP");
        emit("skystep", { pos: body.mesh.position.clone() });
        if (window.__tkStats) window.__tkStats.record("skystep");
      } else if (slam) {
        body.velocity.set(dir.x * speed * 0.32, -17, dir.z * speed * 0.32);
        body.slam = true;
        if (window.__tkStats) window.__tkStats.record("slam");
      } else {
        body.velocity.scaleInPlace(0.45).addInPlace(dir.scale(speed));
        body.velocity.y += LIFT * body.weight.lift * (crouch ? 0.35 : (0.7 + 0.3 * power));
      }
      body.spin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      body.radius = body.mesh.getBoundingInfo().boundingSphere.radiusWorld;
      body.mesh.metadata = Object.assign({}, body.mesh.metadata, {
        tkStrike: {
          power: body.weight.power * (perfect ? 1.12 : 1),
          combo: combo + 1,
          from: body.mesh.position.clone(),
          at: performance.now(),
        },
      });
      flying.push(body);
      lastThrown = body;
      lastThrownAt = performance.now();
      syncCollider(body.mesh, body.collider);
      releaseSensitivity(body);
      if (window.__audio && window.__audio.carryStop) window.__audio.carryStop();
      if (window.__audio && window.__audio.throwProp) window.__audio.throwProp(body.weight.id, body.mesh.position);
      rumble(body.weight.rumble * 0.6);
      if (perfect) {
        emit("perfect", { power, label: body.label, weight: body.weight.id, pos: body.mesh.position.clone() });
        say("PERFECT THROW — " + Math.round(power * 100) + "%");
        if (window.__audio && window.__audio.killChime) window.__audio.killChime();
        rumble(0.22);
        if (window.__tkStats) window.__tkStats.record("perfect");
      } else if (slam) {
        say("SLAM");
      } else {
        say((tap ? "TOSSED" : "THROWN") + " — " + Math.round(power * 100) + "%");
      }
      // A loud throw pulls the room's attention.
      if (window.__battle && window.__battle.hear) window.__battle.hear(body.mesh.position, 18);
      if (window.__tkStats) window.__tkStats.record("throw", { label: body.label, weight: body.weight.id, power });
      hidePreview();
      paintHud();
      return true;
    }

    // Redirection: a thrown prop bounces off a wall with a kept angle instead of
    // dying there. One short probe per body per frame, and only above a speed
    // that makes the bounce read.
    function bounceOffWall(body, dt) {
      const speed = body.velocity.length();
      if (speed < 5.5) return;
      body.bounceCd = (body.bounceCd || 0) - dt;
      if (body.bounceCd > 0) return;
      body.bounceCd = 0.1;
      const ray = new BABYLON.Ray(body.mesh.position, body.velocity.normalizeToNew(), 0.45);
      const pick = scene.pickWithRay(ray, (m) => m !== body.mesh && m.isPickable && !BODY.test(m.name || ""));
      if (!pick || !pick.hit) return;
      const n = pick.getNormal(true);
      if (!n) return;
      const v = body.velocity;
      const d = BABYLON.Vector3.Dot(v, n);
      v.subtractInPlace(n.scale(2 * d)).scaleInPlace(0.55);
      v.y = Math.max(0.4, v.y);
      body.mesh.position.addInPlace(n.scale(0.06));
      if (window.__audio && window.__audio.propThump) window.__audio.propThump("stone", body.mesh.position);
    }

    function trailFor(body) {
      if (body.trail) return body.trail;
      const pts = [];
      for (let i = 0; i < 8; i++) pts.push(body.mesh.position.clone());
      const mesh = BABYLON.MeshBuilder.CreateLines("tkTrail", { points: pts, updatable: true }, scene);
      // The trail carries the weight class: heavy props leave a longer, hotter
      // ribbon, light ones a thin amber thread.
      const heavy = body.weight && body.weight.id === "heavy";
      mesh.color = BABYLON.Color3.FromHexString(heavy ? "#ff9d4d" : "#ffd27a");
      mesh.alpha = heavy ? 0.55 : body.weight && body.weight.id === "light" ? 0.22 : 0.35;
      mesh.isPickable = false;
      body.trail = mesh;
      return mesh;
    }

    function drop() {
      if (!held) return false;
      return release(true);
    }

    // Hook the destruction layer: a thrown prop that connects answers with a
    // distinct marker, a material thump and rumble.
    if (destruction && destruction.setHitHook) {
      destruction.setHitHook((info) => {
        if (!info) return;
        const s = cfg();
        if (s.propMarkers !== false && window.__combat && window.__combat.hit) {
          window.__combat.hit({ prop: true, shield: !!info.shield, quiet: true });
        }
        if (info.tk && (info.kind === "body" || info.broke || info.kill)) {
          combo += 1;
          comboT = 4;
          if (window.__tkStats) window.__tkStats.record("chain", { n: combo });
          emit("chain", { n: combo, at: info.at ? info.at.clone() : null });
          if (ui.combo) {
            ui.combo.textContent = "\u00d7" + combo + " CHAIN";
            ui.combo.classList.add("on");
            ui.combo.classList.remove("pop");
            void ui.combo.offsetWidth;
            ui.combo.classList.add("pop");
          }
        }
        emit("propHit", {
          label: info.mesh && info.mesh.name, kind: info.kind, broke: !!info.broke,
          at: info.at ? info.at.clone() : null, shield: !!info.shield,
        });
        if (window.__audio) {
          if (window.__audio.propThump) window.__audio.propThump(info.kind, info.at);
          else if (window.__audio.impact) window.__audio.impact(info.kind, info.at);
        }
        // A barrel is a promise: break it and the room answers.
        const md = (info.broke && info.mesh && info.mesh.metadata) || null;
        if (md && md.tkExplosive && window.__battle && window.__battle.explode) {
          window.__battle.explode(info.at, 4.6, 95, 8);
          if (window.__audio && window.__audio.explosion) window.__audio.explosion(info.at);
        } else if (md && md.tkSmoke && window.__battle && window.__battle.gadgetBlast) {
          window.__battle.gadgetBlast(info.at, 5.4, { stumble: 0.8 });
          if (window.__fx && window.__fx.dustPuff) window.__fx.dustPuff(info.at, 20, 2.2);
        }
        if (window.__tkStats) {
          window.__tkStats.record(info.kill ? "kill" : "hit", {
            kind: info.kind,
            broke: !!info.broke,
            at: info.at,
          });
        }
        rumble(Math.min(0.45, 0.12 + (info.speed || 0) * 0.012));
      });
    }

    addEventListener("keydown", (e) => {
      if (!window.__spGameStarted) return;
      const keys = window.__keys;
      const isDrop = keys ? keys.matches("interact", e) : e.code === "KeyE";
      const isGrab = keys ? keys.matches("grab", e) : e.code === "KeyR";
      // The interact key is the deliberate drop: in the air it plants the prop
      // under your feet as a skystep platform instead of throwing it.
      if (isDrop && held) { drop(); return; }
      // Switching weapons while carrying drops the prop where you stand.
      if (/^Digit[1-4]$/.test(e.code) && held) { drop(); return; }
      if (!isGrab || e.repeat) return;
      if (cfg().grabToggle) { if (held) release(); else grab(); }
      else if (!held) grab();
    });
    addEventListener("keyup", (e) => {
      const keys = window.__keys;
      const isGrab = keys ? keys.matches("grab", e) : e.code === "KeyR";
      if (!isGrab || cfg().grabToggle) return;
      if (held) release();
    });
    addEventListener("mousedown", (e) => {
      if (e.button !== 2 || !held) return;
      held.aim = true;
      if (player.setSensitivity && player.getSensitivity) player.setSensitivity(player.getSensitivity() * 0.45);
    });
    addEventListener("mouseup", (e) => {
      if (e.button !== 2 || !held || !held.aim) return;
      held.aim = false;
      if (player.setSensitivity && player.getSensitivity) player.setSensitivity(player.getSensitivity() / 0.45);
    });
    addEventListener("wheel", (e) => {
      if (!aimList.length || held || !window.__spGameStarted) return;
      aimIndex = (aimIndex + (e.deltaY > 0 ? 1 : -1) + aimList.length) % aimList.length;
      e.preventDefault();
    }, { passive: false });
    addEventListener("blur", () => { if (held) release(); });

    if (ui.touch) {
      ui.touch.addEventListener("pointerdown", (e) => { e.preventDefault(); grab(); });
      const up = (e) => { e.preventDefault(); if (held) release(); };
      ui.touch.addEventListener("pointerup", up);
      ui.touch.addEventListener("pointercancel", up);
      ui.touch.addEventListener("pointerleave", up);
    }

    function paintHud() {
      const s = cfg();
      const on = s.tkHud !== false && !!window.__spGameStarted;
      if (!on) { hideHud(); return; }
      if (held) {
        const toggle = !!s.grabToggle;
        if (ui.tag) ui.tag.classList.remove("on", "big");
        if (ui.reach) ui.reach.classList.remove("on");
        setText(ui.carryName, held.label);
        setText(ui.carryMeta, held.weight.label + (toggle ? " · PRESS R TO THROW" : " · RELEASE TO THROW") + " · " + Math.round((held.charge || 0) * 100) + "%");
        if (ui.power) ui.power.style.width = Math.round((held.charge || 0) * 100) + "%";
        if (ui.carry) ui.carry.classList.add("on");
        return;
      }
      if (ui.carry) ui.carry.classList.remove("on");
      if (ui.reach) ui.reach.classList.toggle("on", !!aim && !aim.big);
      // A soft rim on the prop under the reticle, so the arena teaches itself.
      glow(aim && !aim.big ? (aimList[aimIndex] ? aimList[aimIndex].mesh : null) : null);
      if (!aim) { if (ui.tag) ui.tag.classList.remove("on", "big"); return; }
      setText(ui.tagName, aim.label);
      setText(ui.tagMeta, aim.big
        ? "TOO BIG TO CARRY"
        : (aim.tag ? aim.tag + " · " : "") + aim.weight.label + (aim.distance > REACH ? " · PULL" : (s.grabToggle ? " · PRESS R" : " · HOLD R")));
      if (ui.tag) { ui.tag.classList.add("on"); ui.tag.classList.toggle("big", aim.big); }
    }

    function update(dt) {
      if (toastIn > 0) {
        toastIn -= dt;
        if (toastIn <= 0 && toast) toast.classList.remove("on");
      }
      if (comboT > 0) {
        comboT -= dt;
        if (comboT <= 0) {
          combo = 0;
          if (ui.combo) ui.combo.classList.remove("on");
        }
      }
      if (window.__spGameStarted && !held && !pull) {
        scanIn -= dt;
        if (scanIn <= 0) {
          scanIn = SCAN;
          aimList = scanTargets();
          if (aimIndex >= aimList.length) aimIndex = 0;
          aim = currentTarget();
          if (aim) {
            aim = {
              label: aim.label, weight: aim.weight, big: aim.big,
              tag: aim.tag, distance: aim.distance,
            };
          }
        }
      } else if (held || pull || !window.__spGameStarted) {
        aimList = [];
        aim = null;
        scanIn = 0;
      }

      if (pull) {
        pull.t += dt / 0.4;
        const to = player.state.pos;
        const dest = new BABYLON.Vector3(to.x, to.y + 0.8, to.z);
        const k = 1 - Math.exp(-10 * dt);
        pull.mesh.position.addInPlace(dest.subtract(pull.mesh.position).scale(k));
        if (pull.t >= 1) {
          const t = pull.target;
          pull = null;
          attach({ mesh: t.mesh, point: t.mesh.position, radius: t.radius, weight: t.weight, label: t.label });
        }
        paintHud();
        return;
      }

      if (selfPullCd > 0) selfPullCd = Math.max(0, selfPullCd - dt);
      if (player && player.state && player.state.down > 0 && held) release(true);

      if (held && held.registered && destruction && destruction.hasProp && !destruction.hasProp(held.mesh)) {
        // The prop came apart in your hands.
        release(true);
        return;
      }

      if (held) {
        glow(null);
        const before = held.charge || 0;
        held.charge = Math.min(1, before + dt / CHARGE);
        // One event per threshold crossing, so audio never restarts every frame.
        const tier = held.charge >= 1 ? 3 : held.charge >= 0.8 ? 2 : held.charge >= 0.5 ? 1 : 0;
        if (tier > (held.tier || 0)) {
          held.tier = tier;
          emit("chargeTier", { tier, weight: held.weight.id, label: held.label });
        }
        const f = player.state.facing;
        const sway = cfg().carrySway !== false;
        point.set(
          player.state.pos.x + Math.sin(f) * held.reach,
          player.state.pos.y + 0.9,
          player.state.pos.z + Math.cos(f) * held.reach
        );
        if (sway) {
          // Carry inertia: a hard turn swings the prop wide instead of pinning
          // it to the reticle.
          let turn = f - (held.lastFacing || f);
          while (turn > Math.PI) turn -= Math.PI * 2;
          while (turn < -Math.PI) turn += Math.PI * 2;
          held.swing = (held.swing || 0) * Math.exp(-8 * dt) + turn * 1.4;
          held.lastFacing = f;
          point.addInPlace(new BABYLON.Vector3(Math.cos(f), 0, -Math.sin(f)).scale(held.swing));
          point.addInPlace(held.offset);
        }
        // Suspended, not welded: a small live wobble makes the prop read as
        // held by a field. Vertical is heavier for a heavy prop, lateral freer.
        const w = performance.now() / 1000;
        const amp = held.weight.id === "heavy" ? 0.6 : 1;
        point.x += Math.sin(w * 2.3 + held.reach) * 0.014 * amp;
        point.y += Math.sin(w * 1.6 + 1.1) * 0.009 * amp;
        point.z += Math.cos(w * 1.9) * 0.01 * amp;
        const k = 1 - Math.exp(-(sway ? 18 : 42) * dt);
        const pos = held.mesh.position;
        const dx = (point.x - pos.x) * k, dy = (point.y - pos.y) * k, dz = (point.z - pos.z) * k;
        pos.set(pos.x + dx, pos.y + dy, pos.z + dz);
        held.velocity.set(dx / Math.max(dt, 1e-3), dy / Math.max(dt, 1e-3), dz / Math.max(dt, 1e-3));
        held.prev.copyFrom(pos);
        window.__tkHeavy = held.weight.id === "heavy";
        // Charging shows the arc and the landing ring.
        if (held.charge > 0.05) paintPreview(held.weight, held.charge);
      } else {
        hidePreview();
      }

      trailAt -= dt;
      for (let i = flying.length - 1; i >= 0; i--) {
        const body = flying[i];
        if (destruction) destruction.strike(body.mesh, body.velocity);
        bounceOffWall(body, dt);
        const pos = body.mesh.position;
        const rules = modeRules();
        const g = GRAVITY * (rules && rules.gravity ? rules.gravity : 1);
        body.velocity.y -= g * dt;
        pos.addInPlace(body.velocity.scale(dt));
        // Tumble: heavy props roll slower, light ones flip end over end.
        if (body.spin) {
          body.mesh.rotation.x += body.spin.x * dt;
          body.mesh.rotation.y += body.spin.y * dt;
          body.mesh.rotation.z += body.spin.z * dt;
        }
        if (pos.y < body.rest) {
          pos.y = body.rest;
          if (body.slam && !body.slammed) {
            body.slammed = true;
            if (destruction && destruction.blast) destruction.blast(pos, 3.4, 3.2, 6);
            if (window.__spBlast) window.__spBlast(pos, 3.4);
            if (window.__audio && window.__audio.explosion) window.__audio.explosion(pos);
            emit("slamImpact", { pos: pos.clone(), radius: 3.4, weight: body.weight.id });
            // Stand close to your own slam and it launches you. This is the
            // rocket-jump read: the blast is a movement tool, not only damage.
            const pl = player.state.pos;
            const away = new BABYLON.Vector3(pl.x - pos.x, 0, pl.z - pos.z);
            const d = away.length();
            if (d < 4 && player.state.vel) {
              if (d > 1e-3) away.scaleInPlace(1 / d);
              else away.setAll(0);
              const push = 1 - d / 4;
              player.state.vel.x += away.x * 4.5 * push;
              player.state.vel.z += away.z * 4.5 * push;
              player.state.vel.y += 3.2 + 5.6 * push;
              say("KINETIC LAUNCH");
              if (window.__tkStats) window.__tkStats.record("launch");
              rumble(0.4);
            }
            rumble(0.3);
          }
          body.velocity.y *= -BOUNCE;
          body.velocity.x *= DRAG;
          body.velocity.z *= DRAG;
          if (window.__audio && window.__audio.propThump && body.velocity.length() > 3) {
            window.__audio.propThump("stone", pos);
          }
        }
        if (pos.x < -LIMIT || pos.x > LIMIT) { pos.x = Math.max(-LIMIT, Math.min(LIMIT, pos.x)); body.velocity.x *= -BOUNCE; }
        if (pos.z < -LIMIT || pos.z > LIMIT) { pos.z = Math.max(-LIMIT, Math.min(LIMIT, pos.z)); body.velocity.z *= -BOUNCE; }
        syncCollider(body.mesh, body.collider);
        // Prop surf: standing on a moving crate carries you with it, and the
        // jump inherits its velocity through window.__tkSurf.
        const pl = player.state.pos;
        const top = body.mesh.getBoundingInfo().boundingBox.maximumWorld.y;
        const onIt = Math.hypot(body.mesh.position.x - pl.x, body.mesh.position.z - pl.z) < 0.85
          && pl.y > top - 0.28 && pl.y < top + 0.55;
        if (onIt && player.state.grounded) {
          window.__tkSurf = { vx: body.velocity.x, vz: body.velocity.z, at: performance.now() };
        }
        if (body.velocity.lengthSquared() > 9 && onIt) {
          pl.x += body.velocity.x * dt * 0.55;
          pl.z += body.velocity.z * dt * 0.55;
        }
        // Landed on a TK platform: the next jump is a skystep.
        if (body.platformUntil && performance.now() < body.platformUntil && onIt) {
          window.__tkStep = { at: performance.now() };
        } else if (body.platformUntil && performance.now() >= body.platformUntil) {
          body.platformUntil = 0;
        }
        // A short amber trail makes the path readable.
        // A fast prop skimming the floor kicks up a trail before it hits.
        if (pos.y < body.rest + 0.3 && body.velocity.lengthSquared() > 36) {
          const now = performance.now();
          if (!body.skimAt || now - body.skimAt > 110) {
            body.skimAt = now;
            emit("skim", { pos: pos.clone(), speed: body.velocity.length(), weight: body.weight.id });
          }
        }
        if (trailAt <= 0 && body.velocity.lengthSquared() > 9) {
          const trail = trailFor(body);
          const pts = trail.getVerticesData(BABYLON.VertexBuffer.PositionKind);
          if (pts && pts.length >= 24) {
            for (let n = 0; n < 21; n += 3) { pts[n] = pts[n + 3]; pts[n + 1] = pts[n + 4]; pts[n + 2] = pts[n + 5]; }
            pts[21] = pos.x; pts[22] = pos.y; pts[23] = pos.z;
            trail.updateVerticesData(BABYLON.VertexBuffer.PositionKind, pts);
          }
        }
        if (pos.y <= body.rest + 0.01 && body.velocity.lengthSquared() < SETTLE) {
          body.velocity.setAll(0);
          flying.splice(i, 1);
          if (body.trail) { body.trail.dispose(); body.trail = null; }
          if (destruction) destruction.hold(body.mesh, false);
        }
      }
      if (trailAt <= 0) trailAt = 0.045;

      // Platforms keep working after the body settles out of `flying`.
      for (let i = platforms.length - 1; i >= 0; i--) {
        const b = platforms[i];
        if (!b.platformUntil || performance.now() >= b.platformUntil) { platforms.splice(i, 1); continue; }
        const top = b.mesh.getBoundingInfo().boundingBox.maximumWorld.y;
        const pl = player.state.pos;
        if (Math.hypot(b.mesh.position.x - pl.x, b.mesh.position.z - pl.z) < 0.85
          && pl.y > top - 0.28 && pl.y < top + 0.55) {
          window.__tkStep = { at: performance.now() };
        }
      }

      paintHud();
    }

    return {
      update,
      tryGrab: () => grab(true),
      releaseHold: () => (held ? release() : false),
      drop,
      recall,
      target: () => (aim ? Object.assign({}, aim) : null),
      // Damage absorption: a carried prop soaks part of an incoming hit, then
      // takes the damage itself. Returns how much was absorbed.
      absorb(amount, fromPos) {
        if (!held || !amount) return 0;
        const bb = worldBounds(held.mesh);
        const c = bb.centerWorld;
        if (fromPos) {
          const to = new BABYLON.Vector3(c.x - fromPos.x, c.y - fromPos.y, c.z - fromPos.z).normalize();
          const f = player.state.facing;
          const facing = new BABYLON.Vector3(Math.sin(f), 0, Math.cos(f));
          if (BABYLON.Vector3.Dot(to, facing) < 0.15) return 0;
        }
        const take = Math.min(amount * 0.6, held.weight.id === "heavy" ? 60 : 34);
        if (destruction && destruction.hurtMesh) destruction.hurtMesh(held.mesh, take * 0.12);
        if (window.__audio && window.__audio.impact) window.__audio.impact("stone", c);
        return take;
      },
      state: () => ({
        held: held ? held.mesh.name : null,
        weight: held ? held.weight.id : null,
        charge: held ? held.charge : 0,
        flying: flying.length,
        aim: aim ? aim.label : null,
        pulling: !!pull,
      }),
    };
  }

  window.createGrab = create;
})();
