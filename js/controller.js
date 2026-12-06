// Third-person character controller: capsule-vs-AABB collision with real stair
// handling, acceleration/friction, walk/sprint/jump, and a spring-arm camera.
//
// The arena is axis-aligned boxes plus planar sloped surfaces. Ground probing
// on boxes is an exact AABB test; slopes are height functions over convex
// footprints shared with the mesh and the foot IK, so what you see, stand on
// and see the camera collide with is the same surface. Only tops within the
// step limit can be climbed; a taller face blocks.
(() => {
  "use strict";

  const RADIUS = 0.36;
  const HEIGHT = 1.74;
  const STEP = 0.45;          // highest rise the controller climbs on its own
  const MIN_TREAD = 0.18;     // a step needs a standable tread, not a thin lip
  const GRAVITY = 22;
  const JUMP_SPEED = 7.7;
  const WALK_SPEED = 2.0;
  const SPRINT_SPEED = 7.4;
  const CAM_DIST = 4.3;
  const AIM_DIST = 1.75;       // right-click: tight over-the-shoulder view
  const AIM_SIDE = 0.52;
  const AIM_FOV = 0.62;
  // Inspecting a weapon borrows the camera for a beat: it swings to the side of
  // the body and pulls in, so the held gun is readable without a viewmodel.
  const INSPECT_YAW = 1.05;    // radians the view orbits while inspecting
  const INSPECT_PULL = 0.52;   // fraction of the chase distance removed
  // U cycles the camera around the character: chase, front, side.
  const VIEW_YAW = [0, Math.PI, Math.PI * 0.5];
  const SLOPE_SLOW = 0.38;    // uphill speed lost at climb = 1
  const DOWNHILL_SLOW = 0.12;
  const LEAN_MAX = 0.16;      // radians of forward lean at climb = 1
  const SLOPE_WINDOW = 0.6;   // metres of ground travel per slope sample
  const FOOT_SIDE = 0.13;     // half the stance width for edge balance
  const FOOT_LONG = 0.15;     // heel-to-toe reach of the balance footprint
  const STRADDLE = 0.45;      // deepest drop the other leg can reach from an edge
  const DOWN_TIME = 1.35;     // collapse before the mode redeploys the player
  // Movement juice: a slide that keeps momentum, a ledge pull-up, and the
  // camera work (stride bob, landing dip) that makes speed readable.
  const SLIDE_TIME = 0.9;     // seconds before a slide is spent
  const SLIDE_BOOST = 1.14;   // kick on entering the slide
  const SLIDE_JUMP = 0.3;     // crouched takeoff read after a slide-jump
  const SLIDE_DECEL = 8.5;    // friction while sliding
  const MANTLE_TIME = 0.28;   // pose/camera tell after a pull-up
  const EPS = 1e-4;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angleDelta = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  const approach = (v, target, delta) => (v < target ? Math.min(v + delta, target) : Math.max(v - delta, target));

  function create(scene, camera, colliders, spawn, slopes) {
    const ramps = slopes || [];
    const pos = spawn.clone();
    const vel = new BABYLON.Vector3();
    const state = {
      pos,
      vel,
      speed: 0,
      grounded: false,
      airTime: 0,
      justJumped: false,
      justLanded: false,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      state: "idle",
      landSpeed: 0,   // fall speed at the last touchdown, 0..1.6
      climb: 0,       // rise over run from real motion: + up, - down
      lean: 0,        // radians of forward lean on the character root
      turnLean: 0,    // radians of lateral lean into turns (mouse look)
      facing: 0,      // world yaw the character faces (camera forward)
      stepOffset: 0,
      stumble: 0,     // balance loss, 0..1.2: slows the legs, rolls the body
      kneel: 0,       // seconds left on a knee collapse
      down: 0,        // seconds left on a full collapse (death)
      slide: 0,       // seconds left on a power slide
      slideAmt: 0,    // eased 0..1 pose and camera amount for the slide
      crouch: 0,      // eased 0..1 low stance when there is no slide momentum
      slideJump: 0,   // seconds of crouched takeoff after a slide-jump
      mantle: 0,      // ledge pull-up tell, seconds
      mantleLock: 0,  // cooldown so one ledge cannot be grabbed twice
      drive: 0,       // sprint intent: leads the speed with lean and FOV
      bob: 0,         // stride phase for the camera bob
      landDip: 0,     // camera dip after a landing, decays
    };

    let camYaw = 0;
    // Settings hooks: mouse look speed and vertical inversion.
    let sensitivity = 1;
    let adsSensitivity = 0.85;
    let padSensitivity = 1;
    let invertY = false;
    // Horizontal FOV in degrees: the number players compare between games.
    // Babylon's camera.fov is vertical, so it is converted per aspect below.
    let fovDeg = 74;
    let camPitch = 0.24;
    let camDist = CAM_DIST;
    let aim = 0;        // 0 hip camera, 1 fully aiming
    let aimHeld = false;
    let inspectHeld = false;
    let inspectAmt = 0; // eased 0..1 weapon-inspect camera amount
    let camMode = 0;
    let viewOffset = 0;
    // Aiming shoulder: +1 over the right shoulder, -1 over the left. Eased, so
    // V slides the camera across instead of cutting.
    let shoulder = 1;
    let shoulderTarget = 1;
    let visualY = pos.y;
    let facingYaw = camYaw + Math.PI; // shooter: body looks where the camera looks
    let climbTarget = 0;
    let slopeY = 0;
    let slopeD = 0;
    let camShake = 0;
    let speedScale = 1;   // shield-core move modifier (Bastion is heavy)
    let carryScale = 1;   // telekinesis: a heavy prop slows the walk
    // Reaction state, shared by any hit source (rifle, shard, blast).
    let stumbleRoll = 0;
    let stumblePitch = 0;
    let kneelAmt = 0;
    let downSpin = 0;
    const camTarget = pos.add(new BABYLON.Vector3(0, 1.45, 0));
    const camPos = new BABYLON.Vector3(0, 2.4, spawn.z + 4.3);

    // Settings stores a horizontal FOV, which is how players read it; Babylon
    // wants a vertical angle for its default FOV mode.
    function horizontalToVertical(deg) {
      const engine = camera.getEngine ? camera.getEngine() : null;
      const aspect = engine && engine.getAspectRatio ? engine.getAspectRatio(camera) : 16 / 9;
      return 2 * Math.atan(Math.tan((deg * Math.PI) / 360) / Math.max(0.2, aspect));
    }

    const root = scene.getTransformNodeByName("mannequin");
    if (root) root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(facingYaw, 0, 0);

    // ---------------------------------------------------------------- helpers
    const overlaps = (c) =>
      pos.x + RADIUS > c.min.x + EPS &&
      pos.x - RADIUS < c.max.x - EPS &&
      pos.z + RADIUS > c.min.z + EPS &&
      pos.z - RADIUS < c.max.z - EPS &&
      pos.y < c.max.y - EPS &&
      pos.y + HEIGHT > c.min.y + EPS;

    // centre of the capsule inside a box footprint (support, not blocking)
    const centreOver = (c, x, z, pad = 0.01) =>
      x + pad > c.min.x && x - pad < c.max.x &&
      z + pad > c.min.z && z - pad < c.max.z;

    // Where the feet are in the body's facing frame. A body can stand with one
    // foot on a ledge and the centre already past its edge, the way a person
    // balances on one leg instead of dropping the moment the weight shifts.
    const stance = [0, 0, 0, 0].map(() => ({ x: 0, z: 0 }));
    function updateStance() {
      const fx = Math.sin(facingYaw), fz = Math.cos(facingYaw);
      const rx = fz, rz = -fx;
      let i = 0;
      for (const s of [-1, 1]) {
        for (const l of [-1, 1]) {
          stance[i].x = pos.x + rx * s * FOOT_SIDE + fx * l * FOOT_LONG;
          stance[i].z = pos.z + rz * s * FOOT_SIDE + fz * l * FOOT_LONG;
          i++;
        }
      }
    }

    function stanceOver(c) {
      for (const p of stance) if (centreOver(c, p.x, p.z)) return true;
      return false;
    }

    // Highest flat top under the stance footprint, not just the centre.
    function supportStance(fromY, maxDrop) {
      updateStance();
      let best = null;
      for (const p of stance) {
        const s = supportAt(p.x, p.z, fromY, maxDrop);
        if (s != null && (best == null || s > best)) best = s;
      }
      return best;
    }

    // Downward probe: highest top face at or below fromY under (x, z). This is
    // the step "raycast"; walls and crates are excluded by the height window.
    function supportAt(x, z, fromY, maxDrop) {
      let best = null;
      for (const c of colliders) {
        if (!centreOver(c, x, z)) continue;
        const top = c.max.y;
        if (top > fromY + 0.02 || top < fromY - maxDrop) continue;
        if (best == null || top > best) best = top;
      }
      // sloped surfaces: the surface height at this exact point
      for (const s of ramps) {
        if (!s.contains(x, z)) continue;
        const h = s.height(x, z);
        if (h > fromY + 0.02 || h < fromY - maxDrop) continue;
        if (best == null || h > best) best = h;
      }
      return best;
    }

    // A ledge the body can pull itself onto: the point just ahead sits over a
    // top face between knee and chest height, with room to stand on it.
    function ledgeAhead(dirx, dirz) {
      const len = Math.hypot(dirx, dirz) || 1;
      const dx = dirx / len;
      const dz = dirz / len;
      for (const dist of [0.5, 0.78]) {
        const x = pos.x + dx * dist;
        const z = pos.z + dz * dist;
        for (const c of colliders) {
          if (!centreOver(c, x, z)) continue;
          const rise = c.max.y - pos.y;
          if (rise < 0.45 || rise > 1.55) continue;
          if (pos.y + HEIGHT <= c.min.y + 0.05) continue;   // nothing solid in front
          if (!clearOverhead(x, c.max.y + 0.02, z)) continue;
          return { x, z, top: c.max.y };
        }
      }
      return null;
    }

    // A low ceiling above the feet would stop a step-up into it.
    function clearOverhead(x, y, z) {
      for (const c of colliders) {
        if (c.min.y <= y + 0.05 || c.min.y >= y + HEIGHT) continue;
        if (x + RADIUS <= c.min.x + EPS || x - RADIUS >= c.max.x - EPS) continue;
        if (z + RADIUS <= c.min.z + EPS || z - RADIUS >= c.max.z - EPS) continue;
        return false;
      }
      return true;
    }

    function moveVertical(dy) {
      const from = pos.y;
      pos.y += dy;
      if (dy > 0) {
        for (const c of colliders) {
          if (!overlaps(c)) continue;
          if (c.min.y < from + HEIGHT - 0.02) continue; // underside is below the head
          pos.y = Math.min(pos.y, c.min.y - HEIGHT);
          vel.y = 0;
        }
        return;
      }
      // land on a flat top under the body, including one still under a foot
      // when the centre has just passed an edge
      updateStance();
      let support = null;
      for (const c of colliders) {
        if (!stanceOver(c)) continue;
        const top = c.max.y;
        if (top > from + 0.02 || top < pos.y - 0.02) continue;
        if (support == null || top > support) support = top;
      }
      // a slope is continuous ground, so follow it up within one step instead
      // of flickering airborne on a frame where the surface rose a few cm
      for (const s of ramps) {
        if (!s.contains(pos.x, pos.z)) continue;
        const h = s.height(pos.x, pos.z);
        if (h > from + STEP || h < pos.y - 0.02) continue;
        if (support == null || h > support) support = h;
      }
      // A foot still on the surface may hold the body up only when the centre
      // can also reach a surface within a straddle. A tall ledge or the side
      // of the ramp must drop you instead of hovering with a leg in the air.
      if (support != null && supportAt(pos.x, pos.z, from, STRADDLE) == null) support = null;
      if (support != null) {
        pos.y = support;
        // Read the fall speed before it is cleared: it drives the camera dip
        // and the dust, so a step off a crate is not a 4 m drop.
        const fall = -vel.y;
        vel.y = 0;
        if (!state.grounded && state.airTime > 0.12) {
          state.justLanded = true;
          state.landSpeed = clamp(fall / 8, 0, 1.6);
          if (window.__audio && window.__audio.effort) window.__audio.effort("land", state.landSpeed);
          camShake = 0.18 + 0.32 * state.landSpeed;
          state.landDip = 0.06 + 0.1 * state.landSpeed;
        }
        state.grounded = true;
      }
    }

    function moveHorizontal(axis, amount) {
      if (amount === 0) return;
      const before = pos[axis];
      pos[axis] += amount;
      for (const c of colliders) {
        if (!overlaps(c)) continue;

        // Climbable step: shallow rise and a tread deep enough to stand on.
        // The capsule may pass the riser; the centre-over-tread lift in
        // update() raises the player one rise at a time. Tall boxes and thin
        // lips fail this test, so walls block and thin trim cannot snag.
        if (state.grounded) {
          const lift = c.max.y - pos.y;
          const run = axis === "x" ? c.max.x - c.min.x : c.max.z - c.min.z;
          if (lift > 0.02 && lift <= STEP && run >= MIN_TREAD) continue;
        }

        // Resolve only the face the movement heads into. A capsule already
        // past a box is leaving it (stepping off a ledge, falling beside a
        // slab or rail), so pushing it back to a face is what teleported the
        // character sideways off edges. `before` is the pre-move centre.
        if (before < c.min[axis] - EPS && amount > 0) pos[axis] = c.min[axis] - RADIUS;
        else if (before > c.max[axis] + EPS && amount < 0) pos[axis] = c.max[axis] + RADIUS;
        else continue;
        vel[axis] = 0;
      }

      // A slope is only a step. Where its face is taller than a step at the
      // new point it is a hillside wall: stop at the edge, without shoving.
      for (const s of ramps) {
        if (!s.contains(pos.x, pos.z)) continue;
        if (s.height(pos.x, pos.z) - pos.y > STEP) {
          pos[axis] = before;
          vel[axis] = 0;
        }
      }
    }

    // A slope is a solid wedge: a planar top over a convex footprint, skirted
    // down to the ground. Sampling finds the first point inside it, so the
    // camera pulls in both when the sight line crosses the top and when it
    // enters through the side. The 5 cm step is hidden by the 0.28 m arm pad.
    function raySlope(origin, dir, s, maxDist) {
      const step = 0.05;
      for (let t = step; t < maxDist; t += step) {
        const x = origin.x + dir.x * t;
        const z = origin.z + dir.z * t;
        if (!s.contains(x, z)) continue;
        if (origin.y + dir.y * t <= s.height(x, z)) return t;
      }
      return null;
    }

    function rayBox(origin, dir, c, maxDist) {
      let tmin = 0;
      let tmax = maxDist;
      for (const axis of ["x", "y", "z"]) {
        const o = origin[axis];
        const d = dir[axis];
        if (Math.abs(d) < 1e-8) {
          if (o < c.min[axis] || o > c.max[axis]) return null;
        } else {
          let t1 = (c.min[axis] - o) / d;
          let t2 = (c.max[axis] - o) / d;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) return null;
        }
      }
      return tmin;
    }

    // ---------------------------------------------------------------- input
    const input = { forward: 0, right: 0, walk: false, sprint: false, jump: false };

    const canvas = scene.getEngine().getRenderingCanvas();
    if (canvas && typeof canvas.addEventListener === "function") {
      canvas.addEventListener("click", () => {
        if (window.__spGameStarted && document.pointerLockElement !== canvas) canvas.requestPointerLock();
      });
      document.addEventListener("mousemove", (e) => {
        if (document.pointerLockElement !== canvas) return;
        const zoom = aim ? adsSensitivity : 1;
        camYaw += e.movementX * 0.0021 * sensitivity * zoom;
        camPitch = clamp(camPitch + e.movementY * 0.0017 * sensitivity * zoom * (invertY ? -1 : 1), -0.22, 1.02);
      });
      document.addEventListener("pointerlockchange", () => {
        const hint = document.getElementById("hint");
        if (hint) hint.classList.toggle("hidden", document.pointerLockElement === canvas);
      });
    }

    // ---------------------------------------------------------------- update
    function update(dt, cmd) {
      state.justJumped = false;
      state.justLanded = false;

      const startX = pos.x, startY = pos.y, startZ = pos.z;
      // Balance loss and collapse override input: a stumble slows the legs, a
      // knee drop pins them, a collapse takes control away entirely.
      const ctrl = state.down > 0 ? 0
        : clamp(1 - state.stumble * 0.7 - (state.kneel > 0 ? 0.85 : 0), 0, 1);
      const forward = cmd.forward || 0;
      const right = cmd.right || 0;
      const wish = new BABYLON.Vector3();
      if (forward || right) {
        const fwd = new BABYLON.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
        // left-handed basis: screen right is up x forward, not -up x forward
        const rgt = new BABYLON.Vector3(fwd.z, 0, -fwd.x);
        wish.copyFrom(fwd.scale(forward)).addInPlace(rgt.scale(right));
        if (wish.lengthSquared() > 0) wish.normalize();
      }

      // Sprint intent leads the speed: the lean and the FOV build while the
      // body is still accelerating, so a sprint starts with a push rather than
      // a ramp. It decays slower than it rises, so the follow-through reads.
      const driveTarget = cmd.sprint && wish.lengthSquared() > 0.01 && state.grounded ? 1 : 0;
      state.drive += (driveTarget - state.drive) * (1 - Math.exp(-(driveTarget ? 10 : 5) * dt));

      // Uphill costs speed, downhill is a little quicker. Climb comes from
      // real motion over a short distance, so no stair metadata is needed.
      const terrain = 1 - SLOPE_SLOW * clamp(state.climb, 0, 1) - DOWNHILL_SLOW * clamp(-state.climb, 0, 1);
      // Crouching is slow: holding the slide key at low speed keeps the stance
      // low without sliding anywhere.
      const crouchScale = 1 - 0.55 * state.crouch;
      const targetSpeed = (cmd.sprint ? SPRINT_SPEED : WALK_SPEED) * terrain * speedScale * carryScale * ctrl * crouchScale;
      const wanted = wish.scale(targetSpeed);

      // Power slide: dropping into it keeps the sprint's momentum and adds a
      // kick; friction takes it from there. Jumping out carries the speed.
      if (cmd.slide && state.grounded && state.speed > 4.6 && state.slide <= 0 && ctrl > 0.5) {
        state.slide = SLIDE_TIME;
        const sp = Math.hypot(vel.x, vel.z);
        if (sp > 1e-3) {
          const k = (sp * SLIDE_BOOST) / sp;
          vel.x *= k;
          vel.z *= k;
        }
        camShake = Math.max(camShake, 0.1);
      }
      if (state.slide > 0) {
        state.slide = Math.max(0, state.slide - dt);
        const sp = Math.hypot(vel.x, vel.z);
        const next = Math.max(0, sp - SLIDE_DECEL * dt);
        if (sp > 1e-4) {
          const k = next / sp;
          vel.x *= k;
          vel.z *= k;
        }
        // Gentle steering: a slide can be aimed, but not turned on the spot.
        if (wish.lengthSquared() > 0.01 && next > 0.6) {
          const k = 1 - Math.exp(-2.6 * dt);
          vel.x += (wish.x * next - vel.x) * k * 0.5;
          vel.z += (wish.z * next - vel.z) * k * 0.5;
        }
        if (next < 2.2) state.slide = 0;
      } else {
        const accel = state.grounded ? (wish.lengthSquared() > 0 ? 30 : 26) : 7;
        vel.x = approach(vel.x, wanted.x, accel * dt);
        vel.z = approach(vel.z, wanted.z, accel * dt);
      }
      state.slideAmt += ((state.slide > 0 ? 1 : 0) - state.slideAmt) * (1 - Math.exp(-16 * dt));
      // No sprint momentum: the same key asks for a crouch instead of a slide.
      const wantCrouch = !!cmd.slide && state.grounded && state.slide <= 0 && ctrl > 0.5;
      state.crouch += ((wantCrouch ? 1 : 0) - state.crouch) * (1 - Math.exp(-14 * dt));
      state.slideJump = Math.max(0, state.slideJump - dt);

      // Coyote time: keep a short window after leaving a ledge.
      if (state.grounded) state.coyoteTimer = 0.12;
      else state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
      // Jump buffering: remember a jump pressed slightly before landing.
      if (cmd.jump) state.jumpBufferTimer = 0.12;
      else state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);

      const canJump = state.grounded || state.coyoteTimer > 0;
      if (state.jumpBufferTimer > 0 && canJump && ctrl > 0.35) {
        // A slide-jump keeps the slide's momentum: crouch, hop, keep flying.
        // The timer is what lets the animator keep the crouch legs through the
        // takeoff instead of swapping straight to the standing jump.
        state.slideJump = state.slide > 0 ? SLIDE_JUMP : 0;
        if (state.slide > 0) state.slide = 0;
        vel.x *= 1.02;
        vel.z *= 1.02;
        // Skystep: a jump taken off a TK-dropped prop clears higher, and a
        // moving prop hands its momentum to the jump.
        const step = window.__tkStep;
        const surf = window.__tkSurf;
        const stepped = !!step && performance.now() - step.at < 700;
        vel.y = JUMP_SPEED * (stepped ? 1.16 : 1);
        if (surf && performance.now() - surf.at < 250) {
          vel.x += surf.vx * 0.45;
          vel.z += surf.vz * 0.45;
        }
        if (stepped) {
          window.__tkStep = null;
          if (window.__audio && window.__audio.whoosh) window.__audio.whoosh();
        }
        if (window.__audio && window.__audio.effort) window.__audio.effort("jump", 0.5);
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.justJumped = true;
        state.apexHang = null;
        state.apexArmed = true;
        pos.y += 0.03;
      }
      // Apex hang: a jump pauses for a beat at the top. 40 ms of low gravity
      // makes the arc readable and gives the eye a frame to aim in, without
      // changing the jump height enough to break a route.
      const nearApex = !state.grounded && state.apexArmed && Math.abs(vel.y) < 0.55;
      if (nearApex && state.apexHang == null) { state.apexHang = 0.04; state.apexArmed = false; }
      if (state.apexHang > 0) {
        state.apexHang = Math.max(0, state.apexHang - dt);
        vel.y -= GRAVITY * 0.22 * dt;
      } else {
        vel.y -= GRAVITY * dt;
      }
      if (state.grounded) { state.apexHang = 0; state.apexArmed = false; }

      const wasGrounded = state.grounded;
      state.grounded = false;
      moveVertical(vel.y * dt);
      moveHorizontal("x", vel.x * dt);
      moveHorizontal("z", vel.z * dt);

      // The capsule centre is now over a tread: step up one rise, or follow
      // the surface down one rise. Doing both in the same frame keeps the
      // capsule on the stair line instead of hovering past a tread edge.
      if (state.grounded) {
        const up = supportAt(pos.x, pos.z, pos.y + STEP, STEP);
        const down = supportAt(pos.x, pos.z, pos.y + 0.02, STEP);
        if (up != null && up > pos.y + 0.02 && clearOverhead(pos.x, up + 0.002, pos.z)) {
          pos.y = up;
          vel.y = 0;
        } else if (down != null && down < pos.y - 0.02) {
          // keep a straddle: while a foot still rests on the higher surface
          // within reach, the body has not stepped down yet
          const held = supportStance(pos.y + 0.02, STRADDLE);
          if (held == null || held < pos.y - 0.02) {
            pos.y = down;
            vel.y = 0;
          }
        }
      }

      // walking off a shallow step: snap down instead of going airborne
      if (wasGrounded && !state.grounded && vel.y <= 0) {
        const landing = supportAt(pos.x, pos.z, pos.y + STEP, STEP);
        if (landing != null) {
          pos.y = landing;
          vel.y = 0;
          state.grounded = true;
        }
      }
      state.airTime = state.grounded ? 0 : state.airTime + dt;

      // Mantle: a jump that meets a ledge within reach pulls the body up onto
      // it. Airborne only, so walking into a wall still just stops.
      state.mantleLock = Math.max(0, state.mantleLock - dt);
      if (!state.grounded && state.airTime > 0.06 && state.mantle <= 0 && state.mantleLock <= 0 && wish.lengthSquared() > 0.01) {
        const ledge = ledgeAhead(wish.x, wish.z);
        if (ledge) {
          pos.set(ledge.x, ledge.top, ledge.z);
          vel.set(0, 0, 0);
          state.grounded = true;
          state.airTime = 0;
          state.mantle = MANTLE_TIME;
          state.mantleLock = 0.45;
          camShake = Math.max(camShake, 0.09);
        }
      }
      state.mantle = Math.max(0, state.mantle - dt);

      // slope from real motion: height gained over ground distance travelled
      if (state.grounded) {
        slopeY += pos.y - startY;
        slopeD += Math.hypot(pos.x - startX, pos.z - startZ);
        if (slopeD >= SLOPE_WINDOW) {
          const slope = slopeY / slopeD;
          climbTarget = Math.abs(slope) < 0.1 ? 0 : clamp(slope, -1.2, 1.2);
          slopeY = 0;
          slopeD = 0;
        } else if (wish.lengthSquared() < 0.01) {
          climbTarget += (0 - climbTarget) * (1 - Math.exp(-3 * dt));
        }
      } else {
        slopeY = 0;
        slopeD = 0;
        climbTarget += (0 - climbTarget) * (1 - Math.exp(-4 * dt));
      }
      state.climb += (climbTarget - state.climb) * (1 - Math.exp(-10 * dt));
      const leanTarget = clamp(state.climb, 0, 1) * LEAN_MAX + 0.05 * state.drive;
      state.lean += (leanTarget - state.lean) * (1 - Math.exp(-9 * dt));

      // Procedural lean into turns: tilt the spine sideways based on camera
      // rotation (mouse look). Lean magnitude scales with turn rate.
      if (state._prevCamYaw === undefined) state._prevCamYaw = camYaw;
      const turnRate = angleDelta(state._prevCamYaw, camYaw) / Math.max(dt, 1e-4);
      state._prevCamYaw = camYaw;
      // Kept subtle: the root tilt rotates the whole character, so a big value
      // reads as the mannequin falling over rather than leaning into a turn.
      const turnLeanTarget = clamp(-turnRate * 0.025, -0.07, 0.07);
      state.turnLean += (turnLeanTarget - state.turnLean) * (1 - Math.exp(-8 * dt));

      // Shooter facing: the body always points where the camera looks, so A/D
      // strafe sideways and S backs up instead of turning the character round.
      const faceTarget = camYaw + Math.PI;
      let faceDiff = faceTarget - facingYaw;
      while (faceDiff > Math.PI) faceDiff -= Math.PI * 2;
      while (faceDiff < -Math.PI) faceDiff += Math.PI * 2;
      facingYaw += faceDiff * (1 - Math.exp(-16 * dt));
      state.facing = facingYaw;

      state.speed = Math.hypot(vel.x, vel.z);
      state.state = !state.grounded ? "air"
        : state.speed < 0.15 ? "idle"
        : state.climb > 0.25 ? "climb"
        : state.speed < 2.6 ? "walk" : state.speed < 5.4 ? "jog" : "sprint";
      if (state.slide > 0) state.state = "slide";
      else if (state.mantle > 0) state.state = "mantle";

      // ease the mesh height: steps become a short glide instead of a pop.
      // Airborne motion is not smoothed, so falls and landings stay precise.
      if (state.grounded) {
        visualY += (pos.y - visualY) * (1 - Math.exp(-20 * dt));
        const lag = pos.y - visualY;
        if (Math.abs(lag) > 0.22) visualY = pos.y - Math.sign(lag) * 0.22;
      } else {
        visualY = pos.y;
      }
      state.stepOffset = visualY - pos.y;

      // Reaction timers decay after the camera has used the frame's input.
      state.stumble = Math.max(0, state.stumble - dt * 1.5);
      state.kneel = Math.max(0, state.kneel - dt);
      stumbleRoll *= Math.exp(-3.4 * dt);
      stumblePitch *= Math.exp(-3.8 * dt);
      kneelAmt += ((state.kneel > 0 ? 1 : 0) - kneelAmt) * (1 - Math.exp(-14 * dt));

      if (root && state.down > 0) {
        // Collapse: any death (midair or standing) tumbles the body to the
        // floor and leaves it there until the mode redeploys the player.
        state.down = Math.max(0, state.down - dt);
        const k = 1 - state.down / DOWN_TIME;
        const ease = 1 - (1 - k) * (1 - k);
        root.position.x = pos.x;
        root.position.z = pos.z;
        root.position.y = visualY - 0.3 * ease;
        root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(
          facingYaw + downSpin * ease, -1.35 * ease, 0.3 * ease
        );
      } else if (root) {
        root.position.x = pos.x;
        root.position.z = pos.z;
        // A knee drop lowers the hips; a stumble only rolls the body.
        root.position.y = visualY - 0.4 * kneelAmt - 0.34 * state.slideAmt;
        // yaw + forward lean in one explicit quaternion: pitch is about the
        // local X, so the body tips toward the direction it is facing
        root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(
          facingYaw,
          state.lean - 0.5 * state.slideAmt + 0.32 * kneelAmt + stumblePitch,
          state.turnLean + stumbleRoll
        );
      }

      // ------------------------------------------------------------ camera
      aim += ((aimHeld ? 1 : 0) - aim) * (1 - Math.exp(-12 * dt));
      inspectAmt += ((inspectHeld ? 1 : 0) - inspectAmt) * (1 - Math.exp(-9 * dt));
      state.inspectAmt = inspectAmt;
      const distTarget = (CAM_DIST + (AIM_DIST - CAM_DIST) * aim + 0.28 * state.slideAmt)
        * (1 - INSPECT_PULL * inspectAmt);
      // the camera mode yaw is eased, so U swings the view around instead of
      // cutting to the new angle; an inspect adds a temporary orbit on top
      viewOffset += (VIEW_YAW[camMode] - viewOffset) * (1 - Math.exp(-9 * dt));
      const viewYaw = camYaw + viewOffset + INSPECT_YAW * inspectAmt;
      // aim slides the view over the chosen shoulder and raises it to the head
      shoulder += (shoulderTarget - shoulder) * (1 - Math.exp(-12 * dt));
      const side = new BABYLON.Vector3(-Math.cos(viewYaw), 0, Math.sin(viewYaw));
      const target = new BABYLON.Vector3(pos.x, visualY + 1.42 + 0.16 * aim - 0.34 * state.slideAmt, pos.z)
        .addInPlace(side.scale(AIM_SIDE * aim * shoulder));
      camTarget.addInPlace(target.subtract(camTarget).scale(1 - Math.exp(-22 * dt)));
      const sprintFov = 0.035 * state.drive + 0.03 * Math.min(1, state.speed / SPRINT_SPEED) + 0.02 * state.slideAmt;
      // The aim zoom keeps the ratio it always had against the 0.8 rad default,
      // so widening the hip FOV widens the sight picture by the same amount.
      const baseFov = horizontalToVertical(fovDeg);
      const aimFov = baseFov * (AIM_FOV / 0.8);
      camera.fov = baseFov + (aimFov - baseFov) * aim + sprintFov;

      const cosP = Math.cos(camPitch);
      const dir = new BABYLON.Vector3(Math.sin(viewYaw) * cosP, Math.sin(camPitch), Math.cos(viewYaw) * cosP);
      let allowed = distTarget;
      for (const c of colliders) {
        const t = rayBox(camTarget, dir, c, distTarget);
        if (t != null && t > 0) allowed = Math.min(allowed, t - 0.28);
      }
      for (const s of ramps) {
        const t = raySlope(camTarget, dir, s, distTarget);
        if (t != null && t > 0) allowed = Math.min(allowed, t - 0.28);
      }
      allowed = clamp(allowed, 0.6, distTarget);
      camDist += (allowed - camDist) * (1 - Math.exp(-16 * dt));

      const want = camTarget.add(dir.scale(camDist));
      want.y = Math.max(want.y, 0.28);
      camShake = Math.max(0, camShake - dt * 2.5);
      const shakeOff = camShake > 0 ? new BABYLON.Vector3((Math.random()-.5)*camShake, (Math.random()-.5)*camShake*.6, (Math.random()-.5)*camShake) : BABYLON.Vector3.Zero();
      camPos.addInPlace(want.subtract(camPos).scale(1 - Math.exp(-24 * dt)));
      // Stride bob and landing dip live on the camera only, never on the body:
      // the view breathes with the run and drops on touchdown, and aiming eases
      // most of it away so a shot stays steady.
      state.bob = (state.bob + dt * state.speed * 2.6) % (Math.PI * 2);
      const bobAmt = (state.grounded ? Math.min(1, state.speed / SPRINT_SPEED) : 0) * (1 - aim);
      const bobY = Math.sin(state.bob) * 0.03 * bobAmt;
      const bobX = Math.sin(state.bob * 0.5) * 0.026 * bobAmt;
      state.landDip = Math.max(0, state.landDip - dt * 3.2);
      const dip = state.landDip * state.landDip * 3.5;
      const view = camPos.add(shakeOff).addInPlace(side.scale(bobX));
      view.y += bobY - dip - 0.13 * state.slideAmt;
      camera.position.copyFrom(view);
      camera.setTarget(camTarget);
      // Killcam / spectator: the match can borrow the camera while the player
      // is down without fighting the spring arm.
      if (window.__spCamOverride) {
        camera.position.copyFrom(window.__spCamOverride.pos);
        camera.setTarget(window.__spCamOverride.target);
      }
    }

    function setAim(held) {
      aimHeld = !!held;
    }

    // Weapon inspect: the camera does the showing, so it works for the baked
    // rifle and the procedural props alike.
    function setInspect(held) {
      inspectHeld = !!held;
    }

    function setCamera(mode) {
      camMode = ((Math.round(mode) % VIEW_YAW.length) + VIEW_YAW.length) % VIEW_YAW.length;
      return camMode;
    }

    function nextCamera() {
      return setCamera(camMode + 1);
    }

    function swapShoulder() {
      shoulderTarget *= -1;
      return shoulderTarget;
    }

    function reset() {
      pos.copyFrom(spawn);
      vel.set(0, 0, 0);
      camYaw = 0;
      camPitch = 0.24;
      camDist = CAM_DIST;
      viewOffset = VIEW_YAW[camMode];
      shoulder = 1;
      shoulderTarget = 1;
      inspectHeld = false;
      inspectAmt = 0;
      visualY = spawn.y;
      facingYaw = camYaw + Math.PI;
      state.facing = facingYaw;
      climbTarget = 0;
      slopeY = 0;
      slopeD = 0;
      state.climb = 0;
      state.lean = 0;
      state.turnLean = 0;
      state.landSpeed = 0;
      state.stumble = 0;
      state.kneel = 0;
      state.down = 0;
      state.slide = 0;
      state.slideAmt = 0;
      state.slideJump = 0;
      state.mantle = 0;
      state.mantleLock = 0;
      state.drive = 0;
      state.landDip = 0;
      stumbleRoll = 0;
      stumblePitch = 0;
      kneelAmt = 0;
      state.grounded = false;
      state.airTime = 0;
      if (root) {
        root.position.copyFrom(pos);
        root.rotationQuaternion = BABYLON.Quaternion.RotationYawPitchRoll(facingYaw, 0, 0);
      }
    }

    function setSpeedScale(v) {
      speedScale = Math.max(0.2, Math.min(2, Number(v) || 1));
    }

    // A hit costs balance: heavier hits knock a knee out from under the body.
    // dirX/dirZ is the world direction the damage came from.
    function stagger(dirX, dirZ, power) {
      if (state.down > 0) return;
      const p = clamp(Number(power) || 0, 0, 1);
      state.stumble = Math.min(1.2, state.stumble + 0.35 + p * 0.5);
      const f = facingYaw;
      const side = dirX * Math.cos(f) - dirZ * Math.sin(f);
      stumbleRoll += clamp(side, -1, 1) * (0.1 + p * 0.16);
      stumblePitch += 0.08 + p * 0.1;
      if (p > 0.55) state.kneel = Math.max(state.kneel, 0.55 + p * 0.4);
      camShake = Math.max(camShake, 0.12 + p * 0.18);
    }

    function collapse() {
      if (state.down > 0) return;
      state.stumble = 0;
      state.kneel = 0;
      state.slide = 0;
      state.down = DOWN_TIME;
      downSpin = (Math.random() - 0.5) * 0.9;
      if (state.grounded) {
        vel.y = 2.4;
        state.grounded = false;
      }
    }

    return {
      state, update, reset, input, setAim, setInspect, setCamera, nextCamera, swapShoulder, setSpeedScale, stagger, collapse,
      setCarryScale: (v) => { const n = Number(v); if (Number.isFinite(n)) carryScale = Math.max(0.4, Math.min(1.2, n)); return carryScale; },
      // Right-stick look: dx/dy are -1..1, scaled by dt so pad and mouse aim
      // feel the same regardless of frame rate.
      look: (dx, dy, dt) => {
        const t = Math.max(0, Math.min(0.1, Number(dt) || 0));
        const rate = padSensitivity * (aim ? adsSensitivity : 1);
        if (dx) camYaw += dx * 2.6 * rate * t;
        if (dy) camPitch = clamp(camPitch + dy * 1.8 * rate * (invertY ? -1 : 1) * t, -0.22, 1.02);
      },
      setSensitivity: (v) => { const n = Number(v); if (Number.isFinite(n)) sensitivity = Math.max(0.2, Math.min(3, n)); return sensitivity; },
      setAdsSensitivity: (v) => { const n = Number(v); if (Number.isFinite(n)) adsSensitivity = Math.max(0.3, Math.min(2, n)); return adsSensitivity; },
      setPadSensitivity: (v) => { const n = Number(v); if (Number.isFinite(n)) padSensitivity = Math.max(0.3, Math.min(2.5, n)); return padSensitivity; },
      setInvertY: (on) => { invertY = !!on; return invertY; },
      setFov: (v) => { const n = Number(v); if (Number.isFinite(n)) fovDeg = Math.max(60, Math.min(120, n)); return fovDeg; },
      getFov: () => fovDeg,
      getSensitivity: () => sensitivity,
      get camMode() { return camMode; },
      get aim() { return aim; },
      get camYaw() { return camYaw; }, set camYaw(v) { camYaw = v; },
      get camPitch() { return camPitch; }, set camPitch(v) { camPitch = v; },
    };
  }

  window.createPlayer = create;
})();
