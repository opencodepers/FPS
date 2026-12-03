// Carry and fling: point at anything in the arena, hold R to pick it up, walk
// around with it, let go to throw it. No physics engine — one kinematic body at
// a time, gravity after release, and the collider entry for that mesh follows it
// so the hole it leaves behind is not an invisible wall.
(() => {
  "use strict";
  const REACH = 8;          // how far the look-ray picks
  const HOLD = 1.9;         // metres in front of the camera while carried
  const THROW = 13;         // launch speed on release
  const LIFT = 3.2;
  const GRAVITY = 26;
  const BOUNCE = 0.32;
  const DRAG = 0.76;
  const LIMIT = 22.5;
  const SETTLE = 0.9;       // speed below which a thrown prop stops moving
  // Never grabbable: this weapon's effects, other operators, the lobby set and
  // the player's own body.
  const SKIP = /^(impact|fx|mp\d|bot\d|dummy|sc[A-Z]|floor)/;
  const BODY = /Body\.002|Barrel|Scope|Metal Parts|Rivets|Straps|mannequin/i;

  function create(scene, camera, opts) {
    const player = opts.player;
    const colliders = opts.colliders || [];
    // Optional: a thrown prop is a weapon, so it smashes what it lands on.
    const destruction = opts.destruction || null;
    const toast = document.getElementById("toast");
    const engine = scene.getEngine();

    let held = null;
    let toastIn = 0;
    const flying = [];
    const dir = new BABYLON.Vector3();
    const point = new BABYLON.Vector3();

    function say(text) {
      if (!toast) return;
      toast.textContent = text;
      toast.classList.add("on");
      toastIn = 1.4;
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
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      return best;
    }

    // Babylon only refreshes world-space bounds at render time, so a prop that
    // moved this frame would report its old box to the collider and the carry.
    function worldBounds(mesh) {
      mesh.computeWorldMatrix(true);
      const info = mesh.getBoundingInfo();
      info.update(mesh.getWorldMatrix());
      return info.boundingBox;
    }

    // The controller reads these boxes every frame, so a carried prop has to move
    // its box (or leave an invisible wall) and a thrown one has to carry it along.
    function syncCollider(mesh, c) {
      if (!c) return;
      const bb = worldBounds(mesh);
      c.min.copyFrom(bb.minimumWorld);
      c.max.copyFrom(bb.maximumWorld);
    }

    function grab() {
      const ray = scene.createPickingRay(engine.getRenderWidth() / 2, engine.getRenderHeight() / 2, BABYLON.Matrix.Identity(), camera);
      ray.length = REACH * 3;
      const pick = scene.pickWithRay(ray, grabbable);
      if (!pick || !pick.hit || !pick.pickedMesh) {
        say("NOTHING TO PICK UP — LOOK AT SOMETHING");
        return;
      }
      const mesh = pick.pickedMesh;
      mesh.unfreezeWorldMatrix();
      mesh.computeWorldMatrix(true);
      // A whole wall held in front of the camera covers the screen and hides the
      // fight. Crates, panels and rocks carry well; anything wall-sized does not.
      const radius = mesh.getBoundingInfo().boundingSphere.radiusWorld;
      if (radius > 2.1) {
        say("TOO BIG TO CARRY");
        return;
      }
      const collider = colliderFor(mesh);
      // Park the box while carried: the body sits in front of the camera and
      // would otherwise shove the player backwards every frame.
      if (collider) {
        collider.min.set(0, 0, 0);
        collider.max.set(0, 0, 0);
      }
      // Rest height: how far this mesh's origin sits above its own bottom. A
      // released prop lands on the floor instead of hovering at the height it
      // was picked up from — which is what left the box on top of a stack
      // hanging in mid-air. Merged furniture bakes its geometry in world space,
      // so the offset can be negative; that is fine.
      const rest = mesh.position.y - worldBounds(mesh).minimumWorld.y;
      held = {
        mesh,
        collider,
        rest: rest + 0.015,
        // Keep the grab point under the crosshair, but never let a far pick
        // shove the prop out of frame.
        offset: mesh.position.subtract(pick.pickedPoint).scaleInPlace(0.35),
        prev: mesh.position.clone(),
        velocity: new BABYLON.Vector3(),
        reach: Math.min(3.8, Math.max(HOLD, radius * 1.9)),
      };
      // The stack physics stops tracking it while it is in the air: grab owns
      // it until it lands, or the two systems fight over its position.
      if (destruction) destruction.hold(mesh, true);
      say("CARRYING " + (mesh.name || "PROP").toUpperCase().slice(0, 22) + " — RELEASE R TO THROW");
    }

    function release() {
      if (!held) return;
      const body = held;
      held = null;
      dir.copyFrom(camera.getDirection(BABYLON.Axis.Z)).normalize();
      body.velocity.scaleInPlace(0.45).addInPlace(dir.scale(THROW));
      body.velocity.y += LIFT;
      flying.push(body);
      syncCollider(body.mesh, body.collider);
      say("THROWN");
    }

    addEventListener("keydown", (e) => {
      if (e.code !== "KeyR" || e.repeat || !window.__spGameStarted) return;
      if (!held) grab();
    });
    addEventListener("keyup", (e) => {
      if (e.code === "KeyR" && held) release();
    });
    addEventListener("blur", () => { if (held) release(); });

    function update(dt) {
      if (toastIn > 0) {
        toastIn -= dt;
        if (toastIn <= 0 && toast) toast.classList.remove("on");
      }

      if (held) {
        // In front of the PLAYER, not the camera: the chase camera sits behind
        // him, so anchoring on it put the prop between the lens and his back.
        const f = player.state.facing;
        point.set(
          player.state.pos.x + Math.sin(f) * held.reach,
          player.state.pos.y + 0.9,
          player.state.pos.z + Math.cos(f) * held.reach
        ).addInPlace(held.offset);
        const k = 1 - Math.exp(-18 * dt);
        const pos = held.mesh.position;
        const dx = (point.x - pos.x) * k;
        const dy = (point.y - pos.y) * k;
        const dz = (point.z - pos.z) * k;
        pos.set(pos.x + dx, pos.y + dy, pos.z + dz);
        held.velocity.set(dx / Math.max(dt, 1e-3), dy / Math.max(dt, 1e-3), dz / Math.max(dt, 1e-3));
        held.prev.copyFrom(pos);
      }

      for (let i = flying.length - 1; i >= 0; i--) {
        const body = flying[i];
        if (destruction) destruction.strike(body.mesh, body.velocity);
        const pos = body.mesh.position;
        body.velocity.y -= GRAVITY * dt;
        pos.addInPlace(body.velocity.scale(dt));
        if (pos.y < body.rest) {
          pos.y = body.rest;
          body.velocity.y *= -BOUNCE;
          body.velocity.x *= DRAG;
          body.velocity.z *= DRAG;
        }
        if (pos.x < -LIMIT || pos.x > LIMIT) {
          pos.x = Math.max(-LIMIT, Math.min(LIMIT, pos.x));
          body.velocity.x *= -BOUNCE;
        }
        if (pos.z < -LIMIT || pos.z > LIMIT) {
          pos.z = Math.max(-LIMIT, Math.min(LIMIT, pos.z));
          body.velocity.z *= -BOUNCE;
        }
        syncCollider(body.mesh, body.collider);
        if (pos.y <= body.rest + 0.01 && body.velocity.lengthSquared() < SETTLE) {
          body.velocity.setAll(0);
          flying.splice(i, 1);
          // Back to the room: it can now hold other props up, or fall again if
          // something under it goes.
          if (destruction) destruction.hold(body.mesh, false);
        }
      }
    }

    return {
      update,
      state: () => ({ held: held ? held.mesh.name : null, flying: flying.length }),
    };
  }

  window.createGrab = create;
})();
