// shortcut: directional (strafe) blend space needs strafe clips not in asset set; backward uses reversed locomotion. Full 2D blend space requires strafe clips.
// Speed-driven animation blending for the Quaternius character.
//
// Legs come from the locomotion clips as authored. Holding F adds an upper-body
// layer on top, so the rifle stays up while running and the arms go back to the
// normal swing when F is released.
//
// The aim-run torso twist is BAKED into the GLB as "Aim_Run_Loop" (Blender:
// tools/blender/fit_rifle.py): the aim pose plus one stride of waist, neck and
// head movement. Standing still uses the frozen aim pose instead, so the arms
// never drift when there is no stride to follow.
(() => {
  "use strict";

  const CLIPS = {
    idle: "Idle_Loop",
    hold: "Pistol_Aim_Neutral",
    aimRun: "Aim_Run_Loop",
    walk: "Walk_Loop",
    jog: "Jog_Fwd_Loop",
    sprint: "Sprint_Loop",
    jump: "Jump_Loop",
    jumpStart: "Jump_Start",
    land: "Jump_Land",
    // Crouch stride: the rifle-held slide legs and the slide-jump takeoff.
    crouch: "Crouch_Fwd_Loop",
    // Mesh2Motion slide, retargeted onto this rig and grounded by
    // tools/merge-m2m.py: the hips sit at 0.10 m with the sole at 0.10 m, so
    // the body is on the ground the whole loop. Full-body clip; while the
    // rifle is held only its lower-body slice plays. Slide_Start_RT and
    // Slide_Exit_RT are also in the GLB for a phased slide later.
    slide: "Slide_RT",
    // Drop-in for the first fifth of a second of a slide, so it reads as a
    // deliberate entry rather than starting mid-slide.
    slideStart: "Slide_Start_RT",
    // Low stance when the slide key is held without sprint momentum.
    crouchIdle: "Crouch_Idle_RT",
    crouchWalk: "Crouch_Walk_RT",
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Ground speed Walk_Loop was authored for, measured from the clip's own
  // stance phase (tools/stride.cjs: the planted foot travels at 1.05 m/s).
  // Playing it at exactly 1.05 makes the walk run at ~1.9x and read as a
  // hunched scurry, so the reference is raised a little (the difference is
  // under an inch of foot slide per stride) and the walk band ends earlier, at
  // which point the jog takes over.
  const WALK_REF = 1.2;
  const WALK_SPEED = 1.85;
  const JOG_START = 4.2;
  // Global playback scale. Every clip is authored at its own cadence, but at
  // gameplay speeds the whole set lands ~12% quick, which reads as hurried.
  // One constant slows the library together and keeps the stride ratios intact.
  const ANIM_RATE = 0.88;

  // The hold layer only writes these bones, so it cannot disturb the legs.
  const UPPER = /^DEF-(spine|neck|head|shoulder|upper_arm|forearm|hand|thumb|palm|f_)/i;
  // The aim-run layer also owns the hips: the legs' slices write the pelvis, so
  // this clip has to be applied after them to turn the hips with the ribcage.
  // Arms excluded: frozen aim pose keeps rifle stable; only hips/spine/neck/head
  // follow the baked stride so the body twists without hands swaying.
  const AIM_RUN = /^DEF-(hips|pelvis|spine|neck|head)$/i;
  // DEF-hips is the pelvis bone in this rig - without it here the hips were
  // never driven by the leg slices and froze the moment the arms took over.
  const LOWER = /^DEF-(hips|pelvis|thigh|shin|foot|toe|root)/i;
  const HOLD_WEIGHT = 1;   // the arms have no competition, so 1 is exact

  function create(scene) {
    const groups = {};
    for (const [key, name] of Object.entries(CLIPS)) {
      if (key === "hold" || key === "aimRun") continue;
      groups[key] = scene.animationGroups.find((g) => g.name === name) || null;
      // The slide/crouch set is optional: each has a crouch or skip fallback,
      // so a build without the Mesh2Motion clips stays quiet.
      const optional = key === "slide" || key === "slideStart" || key === "crouchIdle" || key === "crouchWalk";
      if (!groups[key] && !optional) console.warn("missing clip", name);
    }

    // Upper-body copy of a clip: only its arm, chest, neck and head tracks, so
    // it can play over the legs without the two fighting.
    function upperGroup(name, source, weight, filter = UPPER) {
      if (!source) return null;
      const g = new BABYLON.AnimationGroup(name, scene);
      for (const ta of source.targetedAnimations) {
        if (filter.test((ta.target && ta.target.name) || "")) g.addTargetedAnimation(ta.animation, ta.target);
      }
      g.stop();
      g.start(true, 1, source.from, source.to, false);
      g.weight = weight;
      return g;
    }

    // Frozen aim pose: the rifle is fitted to the MIDDLE of the aim clip, so
    // that frame is what standing still shows. Looping the clip swept the arms
    // back through the rest pose and put the rifle wherever the wrist was.
    let hold = null;
    let holdMid = 0;
    const holdSource = scene.animationGroups.find((g) => g.name === CLIPS.hold);
    if (holdSource) {
      hold = new BABYLON.AnimationGroup("holdUpper", scene);
      for (const ta of holdSource.targetedAnimations) {
        if (UPPER.test((ta.target && ta.target.name) || "")) hold.addTargetedAnimation(ta.animation, ta.target);
      }
      const mid = holdSource.from + (holdSource.to - holdSource.from) * 0.5;
      hold.from = mid;
      hold.to = mid;
      holdSource.weight = 0;
      hold.stop();
      hold.start(true, 1, mid, mid, false);
      hold.weight = 0;
      holdMid = mid;
    }

    // Baked aim-run: same pose, with the waist and head moving for one stride.
    const runSource = scene.animationGroups.find((g) => g.name === CLIPS.aimRun) || null;

    // Holding hands the legs to lower-body slices of the same clips. Without
    // them the full-body locomotion clips still wrote the arms, and blending
    // two different arm poses is what twisted the aim.
    const lower = {};
    for (const key of ["idle", "walk", "jog", "sprint", "jump", "jumpStart", "land", "crouch", "slide", "slideStart", "crouchIdle", "crouchWalk"]) {
      const src = groups[key];
      if (!src) continue;
      const g = new BABYLON.AnimationGroup(key + "Lower", scene);
      for (const ta of src.targetedAnimations) {
        if (LOWER.test((ta.target && ta.target.name) || "")) g.addTargetedAnimation(ta.animation, ta.target);
      }
      g.from = src.from;
      g.to = src.to;
      g.stop();
      g.start(true, 1, g.from, g.to, false);
      g.weight = key === "idle" ? 1 : 0;
      lower[key] = g;
    }

    // Created AFTER the leg slices on purpose: group order decides who wins the
    // pelvis, and the baked hip turn must beat the leg slices' pelvis track.
    const holdRun = upperGroup("holdRun", runSource, 0, AIM_RUN);
    if (runSource) runSource.weight = 0;

    for (const key of ["idle", "walk", "jog", "sprint", "jump", "jumpStart", "land", "crouch", "slide", "slideStart", "crouchIdle", "crouchWalk"]) {
      const g = groups[key];
      if (!g) continue;
      g.stop();
      g.start(true, 1, g.from, g.to, false);
      g.weight = key === "idle" ? 1 : 0;
    }

    const weights = { idle: 1, walk: 0, jog: 0, sprint: 0, jump: 0, jumpStart: 0, land: 0, crouch: 0, slide: 0, slideStart: 0, crouchIdle: 0, crouchWalk: 0 };
    let landTimer = 0;
    let jumpTimer = 0;
    let current = "idle";
    let holdWeight = 0;
    let runHold = 0;

    function setRatio(key, ratio) {
      const r = ratio * ANIM_RATE;
      const g = groups[key];
      if (g) g.speedRatio = r;
      const lg = lower[key];
      if (lg) lg.speedRatio = r;
    }

    const SLIDE_DROP = 0.22;   // seconds of slide-start before the loop
    let slideClock = 0;

    function update(dt, speed, grounded, landedNow, climb = 0, backward = false, holding = false, slide = 0, jumpedNow = false, slideJump = 0, crouch = 0) {
      if (landedNow) {
        landTimer = 0.34;
        jumpTimer = 0;
        const g = groups.land;
        if (g) { g.stop(); g.start(false, 1, g.from, g.to, false); }
      }
      // Takeoff: the first half-second of Jump_Start (played fast) is the crouch
      // and push-off. Once it has played, the airborne loop takes over.
      if (jumpedNow) {
        jumpTimer = 0.22;
        // Snap the takeoff weight instead of easing it: the frame the controller
        // launches, the body is already pushing off. The cross-fade back to the
        // airborne loop still eases, so there is no pop at the top.
        weights.jumpStart = 1;
        weights.jump = 0;
        for (const g of [groups.jumpStart, lower.jumpStart]) {
          if (!g) continue;
          g.stop();
          g.speedRatio = 2.2 * ANIM_RATE;
          g.start(false, 1, g.from, g.to, false);
          g.weight = 0;
        }
        // A slide-jump restarts the crouch layer from its first frame: a
        // random point in the loop would read as a stumble, not a takeoff.
        if (slideJump > 0 && lower.crouch) {
          lower.crouch.stop();
          lower.crouch.start(true, 1, lower.crouch.from, lower.crouch.to, false);
          lower.crouch.speedRatio = 1.05;
          lower.crouch.weight = 0;
        }
      }
      if (jumpTimer > 0) jumpTimer = Math.max(0, jumpTimer - dt);
      if (landTimer > 0) landTimer = Math.max(0, landTimer - dt);
      if (groups.jump) groups.jump.speedRatio = ANIM_RATE;

      const target = { idle: 0, walk: 0, jog: 0, sprint: 0, jump: 0, jumpStart: 0, land: 0, crouch: 0, slide: 0, slideStart: 0, crouchIdle: 0, crouchWalk: 0 };
      if (!grounded) {
        target.jumpStart = jumpTimer > 0 ? 1 : 0;
        target.jump = jumpTimer > 0 ? 0 : 1;
      } else if (landTimer > 0) {
        target.land = 1;
      } else if (speed < 0.15) {
        target.idle = 1;
      } else if (speed < WALK_SPEED) {
        const t = speed / WALK_SPEED;
        target.idle = 1 - t;
        target.walk = t;
      } else if (speed < JOG_START) {
        const t = (speed - WALK_SPEED) / (JOG_START - WALK_SPEED);
        target.walk = 1 - t;
        target.jog = t;
      } else {
        const t = clamp((speed - JOG_START) / 2.8, 0, 1);
        target.jog = 1 - t;
        target.sprint = t;
      }
      // A slide is its own clip, not a run: fade every locomotion layer out as
      // the slide layer comes in. Holding keeps the arms on the rifle, so only
      // the legs and the pelvis height change. If the build has no slide clip
      // (the file:// mannequin), fall back to the crouch stride.
      slideClock = slide > 0.02 ? slideClock + dt : 0;
      if (grounded && slide > 0.02) {
        for (const key of Object.keys(target)) target[key] *= 1 - slide;
        if (groups.slide) {
          target.slide = slide;
          // Phase the entry: slide-start blends out over the first 0.22 s.
          if (groups.slideStart && slideClock < SLIDE_DROP) {
            target.slideStart = slide * (1 - slideClock / SLIDE_DROP);
          }
        } else {
          target.crouch = Math.max(target.crouch, slide);
        }
      } else if (grounded && crouch > 0.02) {
        // No momentum: the same key holds a crouch instead of a slide.
        for (const key of Object.keys(target)) target[key] *= 1 - crouch;
        if (speed > 0.6 && groups.crouchWalk) target.crouchWalk = crouch;
        else if (groups.crouchIdle) target.crouchIdle = crouch;
        else target.crouch = Math.max(target.crouch, crouch);
      }

      const k = 1 - Math.exp(-14 * dt);
      // F eases the hold in instead of popping the arms.
      if (hold) holdWeight += ((holding ? HOLD_WEIGHT : 0) - holdWeight) * k;
      const hb = hold ? holdWeight / HOLD_WEIGHT : 0;

      // Standing aim uses the frozen pose; the baked aim-run clip takes over as
      // soon as there is a stride to move with. The blend keeps the arms from
      // popping and stops the twist when the character stops.
      if (holdRun) {
        // Hysteresis so the aim-run clip doesn't pop in and out at the
        // threshold speed (which made the rifle/hands "swap" while aiming).
        // A slide is not a run: keep the baked stride off the hips so the
        // crouch pose owns the pelvis while the legs scissor.
        const moving = grounded && slide < 0.5
          && (runHold > 0.5 ? Math.abs(speed) > 0.6 : Math.abs(speed) > 1.1);
        runHold += ((moving ? 1 : 0) - runHold) * (1 - Math.exp(-4 * dt));
      }
      const rh = holdRun ? runHold : 0;

      for (const key of Object.keys(weights)) {
        weights[key] += (target[key] - weights[key]) * k;
        // Cross-fade: full-body clip at rest, legs-only slice while holding.
        const g = groups[key];
        if (g) g.weight = weights[key] * (1 - hb);
        const lg = lower[key];
        if (lg) lg.weight = weights[key] * hb;
      }
      // Slide-jump: keep the crouch on the legs through the takeoff, whatever
      // the arms are doing. The last 0.12 s eases it out into the airborne loop.
      const crouchJump = Math.min(1, slideJump / 0.12);
      if (lower.crouch) lower.crouch.weight = Math.max(weights.crouch * hb, crouchJump);
      if (hold) {
        // Always full weight: this clip owns the arms, and the aim-run clip
        // writes only hips/spine/neck/head. Zeroing it while running left the
        // arms with no clip at all, which snapped them into the bind pose.
        hold.weight = holdWeight;
        hold.speedRatio = 1;
        hold.goToFrame(holdMid);
      }
      if (holdRun) {
        holdRun.weight = holdWeight * rh;
        // Cadence follows the ground speed so the twist lands on the footfalls.
        holdRun.speedRatio = clamp(Math.abs(speed) / 2.2, 0.8, 1.7) * ANIM_RATE * (backward ? -1 : 1);
      }

      // On a slope the foot covers sqrt(1 + climb^2) times the ground
      // distance, so the cadence is scaled by the same factor: feet stay in
      // step with the treads instead of skating up or down them.
      const slopeRatio = Math.sqrt(1 + climb * climb);
      // Backing up plays the same clips in reverse, so the feet step back
      // instead of moon-walking forward.
      const dir = backward ? -1 : 1;
      setRatio("walk", dir * clamp((speed / WALK_REF) * slopeRatio, 0.65, 1.75));
      setRatio("jog", dir * clamp((speed / 4.6) * slopeRatio, 0.6, 1.35));
      setRatio("sprint", dir * clamp((speed / 7.4) * slopeRatio, 0.65, 1.3));
      // The crouch stride is authored at walking pace; a slide drives it faster
      // so the legs scissor under the body instead of gliding. A slide-jump
      // keeps it near authored speed: this is a pose, not a run.
      setRatio("crouch", crouchJump > 0.5 ? 1.05 : clamp(speed / 2.4, 0.7, 1.9));
      // The slide loop is ~2 s; a little faster keeps it moving under the
      // controller's 0.9 s slide instead of looking parked.
      setRatio("slide", crouchJump > 0.5 ? 1 : clamp(1.15 + speed * 0.04, 1.15, 1.5));
      setRatio("slideStart", 1);
      setRatio("crouchIdle", 1);
      setRatio("crouchWalk", clamp(speed / 1.6, 0.6, 1.3));
      if (groups.idle) groups.idle.speedRatio = 1;

      current = target.jumpStart > 0.5 ? "takeoff" : target.jump ? "air" : target.slide > 0.5 ? "slide" : target.land ? "landing" : target.sprint > target.jog ? "sprint" : target.jog > target.walk ? "jog" : target.walk > 0.4 ? "walk" : "idle";
      return current;
    }

    return {
      update,
      weights,
      current: () => current,
      groups,
      lower,
      hold,
      holdRun,
      aim: () => (hold ? holdWeight / HOLD_WEIGHT : 0),
      runHold: () => runHold,
    };
  }

  window.createAnimator = create;
})();
