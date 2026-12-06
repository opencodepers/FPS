// Destruction: what combat does to the room itself.
//
// A prop registered here chips when it is shot and breaks when it runs out of
// health. Breaking takes the collider away from the array the player, the bots
// and the grenades read, so a smashed partition is a hole you can walk and
// shoot through, and it leaves pieces behind that fall, bounce and stay put.
// Light props (chairs, lamps, boxes) rock when a shot or a blast goes off next
// to them, and a thrown prop is a weapon: it smashes what it lands on.
//
// Classic script: uses the global BABYLON build and exposes
// window.createDestruction.
(() => {
  "use strict";

  const GRAVITY = 22;
  const BOUNCE = 0.3;
  const DRAG = 0.78;
  const SETTLE = 0.55;       // speed below which a piece stops and stays
  const DEBRIS_MAX = 170;    // pieces lying about at once; the oldest goes
  const CHIP_LIFE = 2.4;     // a flake from a hit that did not break
  const LIMIT = 22.2;        // keep pieces inside the building
  const SPRING = 70;         // light prop wobble
  const DAMP = 11;
  const SHIFT = 0.24;        // how far a knocked chair may skid
  const STRIKE_GAP = 200;    // ms between two hits from the same thrown prop
  const SUPPORT = 0.32;      // seconds between "is anything holding this up?"
  const FALL_G = 26;         // gravity while a prop drops off a stack

  function create(scene, opts) {
    opts = opts || {};
    const fx = opts.fx || window.__fx || null;
    const colliders = opts.colliders || [];
    let battle = null;

    // Told when a thrown prop lands on something, so grab.js can answer with a
    // marker and a material sound.
    let hitHook = null;
    const extraHooks = [];

    const props = [];
    const movers = [];       // props light enough to be knocked about
    const pieces = [];       // debris: flying, settled and fading chips
    const byMesh = new Map();
    let serial = 0;
    let broken = 0;

    // ---- register ---------------------------------------------------------
    function add(mesh, collider, def) {
      if (!mesh || byMesh.has(mesh.uniqueId)) return null;
      const d = def || {};
      const hp = Math.max(0.5, Number(d.hp) || 3);
      const prop = {
        mesh,
        collider: collider || null,
        hp,
        max: hp,
        // Where it lives, so a broken prop can come back on a timer.
        home: mesh.position.clone(),
        homeRot: mesh.rotation.clone(),
        respawnAt: 0,
        kind: d.kind || "wall",
        pieces: Math.max(1, Math.round(d.pieces || 4)),
        size: Math.max(0.06, Number(d.size) || 0.3),
        hex: d.hex || null,
        jig: null,
        broken: false,
        held: false,
        fall: null,
        scan: Math.random() * SUPPORT,
      };
      if (d.light) {
        prop.jig = {
          base: mesh.position.clone(),
          rot: mesh.rotation.clone(),
          off: new BABYLON.Vector3(),
          vel: new BABYLON.Vector3(),
        };
        mesh.metadata = Object.assign({}, mesh.metadata, { movable: true });
        movers.push(prop);
      }
      props.push(prop);
      byMesh.set(mesh.uniqueId, prop);
      return prop;
    }

    function removeCollider(c) {
      if (!c) return;
      const i = colliders.indexOf(c);
      if (i >= 0) colliders.splice(i, 1);
    }

    // A knocked chair has to keep its collision box with it, or it walks around
    // under an invisible wall where it used to stand.
    // World bounds are only recomputed at render time, so refresh them here:
    // the fall and the support scan both run before the frame is drawn.
    function boundsOf(mesh) {
      mesh.computeWorldMatrix(true);
      const info = mesh.getBoundingInfo();
      info.update(mesh.getWorldMatrix());
      return info.boundingBox;
    }

    function syncCollider(prop) {
      const c = prop.collider;
      if (!c) return;
      const bb = boundsOf(prop.mesh);
      c.min.copyFrom(bb.minimumWorld);
      c.max.copyFrom(bb.maximumWorld);
    }

    // ---- support: stacks fall when what held them up goes --------------
    // Highest surface under this footprint, ignoring the prop's own box. Only
    // tops at or below `ceiling` count, so the desk under a carton holds it up
    // while the wall beside it does not. The floor is always a support at 0.
    function supportUnder(bb, ignore, ceiling) {
      let top = 0;
      const minX = bb.minimumWorld.x;
      const maxX = bb.maximumWorld.x;
      const minZ = bb.minimumWorld.z;
      const maxZ = bb.maximumWorld.z;
      const maxTop = (ceiling == null ? bb.minimumWorld.y : ceiling) + 0.16;
      for (const c of colliders) {
        if (c === ignore) continue;
        if (c.max.y > maxTop) continue;
        if (c.max.x <= minX + 0.03 || c.min.x >= maxX - 0.03) continue;
        if (c.max.z <= minZ + 0.03 || c.min.z >= maxZ - 0.03) continue;
        if (c.max.y > top) top = c.max.y;
      }
      return top;
    }

    function checkSupport(prop) {
      if (prop.broken || prop.held || prop.fall) return;
      const bb = boundsOf(prop.mesh);
      const bottom = bb.minimumWorld.y;
      const top = supportUnder(bb, prop.collider, bottom);
      if (bottom > top + 0.055) {
        // Nothing underneath any more: fall to whatever is left.
        prop.fall = { vy: 0 };
      } else if (prop.collider && bottom < top - 0.02) {
        // Placed a little inside its support: lift it out instead of sinking.
        // Only solid props: a plant's leaves and a desk lamp are meant to sit
        // inside the thing holding them up.
        prop.mesh.position.y += top - bottom;
        if (prop.collider) syncCollider(prop);
        if (prop.jig) prop.jig.base.copyFrom(prop.mesh.position);
      }
    }

    function fallStep(prop, dt) {
      const drop = prop.fall;
      const before = boundsOf(prop.mesh).minimumWorld.y;
      drop.vy -= FALL_G * dt;
      prop.mesh.position.y += drop.vy * dt;
      if (prop.collider) syncCollider(prop);
      const bb = boundsOf(prop.mesh);
      const bottom = bb.minimumWorld.y;
      // `before` is the ceiling here: a surface the box has already passed is
      // still a landing surface, so a fast fall cannot tunnel through a desk.
      const top = supportUnder(bb, prop.collider, before);
      if (bottom <= top) {
        prop.mesh.position.y += top - bottom;
        if (prop.collider) syncCollider(prop);
        prop.fall = null;
        if (prop.jig) {
          prop.jig.off.setAll(0);
          prop.jig.vel.setAll(0);
          prop.jig.base.copyFrom(prop.mesh.position);
          prop.jig.rot.copyFrom(prop.mesh.rotation);
        }
        if (drop.vy < -2.4 && fx && fx.dustPuff) fx.dustPuff(prop.mesh.position, 4, 0.45);
      }
    }

    // One scan over every light prop, queued when something breaks: a shelf
    // losing a box should drop the rest of the stack in the same beat.
    let scanAll = 0;
    function queueScan() { scanAll = 0.06; }

    function centreOf(prop, into) {
      if (prop.collider) {
        return into.set(
          (prop.collider.min.x + prop.collider.max.x) * 0.5,
          (prop.collider.min.y + prop.collider.max.y) * 0.5,
          (prop.collider.min.z + prop.collider.max.z) * 0.5
        );
      }
      return into.copyFrom(prop.mesh.position);
    }

    // ---- debris -----------------------------------------------------------
    function trim() {
      let solid = 0;
      for (const p of pieces) if (!p.chip) solid++;
      while (solid > DEBRIS_MAX) {
        const i = pieces.findIndex((p) => !p.chip);
        if (i < 0) return;
        const old = pieces.splice(i, 1)[0];
        old.mesh.dispose();
        solid--;
      }
    }

    function spawnPiece(name, material, size, pos, vel) {
      const mesh = BABYLON.MeshBuilder.CreateBox(name, { width: size, height: size * 0.7, depth: size }, scene);
      mesh.material = material || null;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.position.set(pos.x, Math.max(pos.y, size * 0.5), pos.z);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const piece = {
        mesh,
        vel: vel.clone(),
        spin: new BABYLON.Vector3(
          (Math.random() - 0.5) * 7,
          (Math.random() - 0.5) * 7,
          (Math.random() - 0.5) * 7
        ),
        rest: (size * 0.7) / 2,
        chip: false,
        life: null,
        dead: false,
      };
      pieces.push(piece);
      return piece;
    }

    function burst(prop, point, dir) {
      const pos = prop.mesh.getBoundingInfo().boundingBox.centerWorld;
      const size = prop.size;
      const count = Math.max(2, Math.min(9, prop.pieces));
      for (let i = 0; i < count; i++) {
        const s = Math.max(0.06, size * (0.32 + Math.random() * 0.9));
        const at = new BABYLON.Vector3(
          pos.x + (Math.random() - 0.5) * size * 2,
          Math.max(0.12, pos.y + (Math.random() - 0.5) * size),
          pos.z + (Math.random() - 0.5) * size * 2
        );
        const away = new BABYLON.Vector3(
          dir.x * 2 + (Math.random() - 0.5) * 2.4,
          1.5 + Math.random() * 2,
          dir.z * 2 + (Math.random() - 0.5) * 2.4
        );
        spawnPiece("shard." + serial++, prop.mesh.material, s, at, away);
      }
      trim();
    }

    // ---- damage -----------------------------------------------------------
    function shatter(prop, point, dir) {
      prop.broken = true;
      prop.respawnAt = performance.now() + 30000;
      broken++;
      removeCollider(prop.collider);
      prop.fall = null;
      queueScan();
      const at = prop.mesh.getBoundingInfo().boundingBox.centerWorld.clone();
      burst(prop, point || at, dir);
      prop.mesh.setEnabled(false);
      if (prop.jig) {
        prop.jig.off.setAll(0);
        prop.jig.vel.setAll(0);
      }
      if (fx) {
        if (prop.kind === "glass" && fx.dissolve && prop.hex) fx.dissolve(point || at, prop.hex);
        if (fx.dustPuff) fx.dustPuff(point || at, prop.kind === "glass" ? 12 : 8, 0.9);
      }
    }

    function chip(prop, point) {
      const size = Math.max(0.05, prop.size * (0.2 + Math.random() * 0.18));
      const piece = spawnPiece("chip." + serial++, prop.mesh.material, size, point, new BABYLON.Vector3(
        (Math.random() - 0.5) * 2.2,
        1.4 + Math.random() * 1.8,
        (Math.random() - 0.5) * 2.2
      ));
      piece.chip = true;
      piece.life = CHIP_LIFE * (0.6 + Math.random() * 0.6);
    }

    function kick(prop, dir, power) {
      const j = prop.jig;
      if (!j) return;
      j.vel.x += dir.x * power * 0.5;
      j.vel.z += dir.z * power * 0.5;
      j.vel.y += power * 0.35;
    }

    function hit(mesh, point, normal, power) {
      const prop = mesh ? byMesh.get(mesh.uniqueId) : null;
      if (!prop || prop.broken) return false;
      const dmg = Math.max(0.25, Number(power) || 1);
      prop.hp -= dmg;
      const dir = normal
        ? new BABYLON.Vector3(normal.x, normal.y, normal.z).normalize()
        : new BABYLON.Vector3(0, 1, 0);
      const at = point
        ? new BABYLON.Vector3(point.x, point.y, point.z)
        : prop.mesh.position.clone();
      if (prop.hp <= 0) {
        shatter(prop, at, dir);
        return true;
      }
      chip(prop, at);
      // Metal takes a hot dent: a brief orange glow where the hit landed.
      if (prop.kind === "metal" && prop.mesh.material && prop.mesh.material.emissiveColor) {
        const m = prop.mesh.material;
        const old = m.emissiveColor.clone();
        m.emissiveColor = BABYLON.Color3.FromHexString("#ff8a3c").scale(0.85);
        setTimeout(() => { if (!m.isDisposed && !m.isDisposed()) m.emissiveColor = old; }, 130);
      }
      if (prop.jig) kick(prop, dir, 1.4 + dmg * 0.6);
      if (fx && fx.dustPuff && prop.kind !== "glass") fx.dustPuff(at, 3, 0.45);
      return true;
    }

    // ---- blast and near misses --------------------------------------------
    function blast(point, radius, power, force) {
      if (!point) return 0;
      const r = Math.max(0.8, Number(radius) || 4);
      const dmg = Math.max(1, Number(power) || 4);
      const shove = Math.max(1, Number(force) || 5);
      let hits = 0;
      const at = new BABYLON.Vector3(point.x, point.y, point.z);
      const centre = new BABYLON.Vector3();
      for (const prop of props) {
        if (prop.broken) continue;
        centreOf(prop, centre);
        const d = centre.subtract(at).length();
        if (d > r * 1.6) continue;
        const dir = centre.subtract(at);
        if (dir.lengthSquared() < 1e-6) dir.copyFrom(BABYLON.Axis.Y);
        dir.normalize();
        if (d <= r) {
          hit(prop.mesh, at, dir, dmg * (1 - 0.55 * (d / r)));
          hits++;
        } else if (prop.jig) {
          kick(prop, dir, shove * 0.9 * (1 - d / (r * 1.6)));
        }
      }
      // Loose pieces catch the blast as well.
      for (const piece of pieces) {
        if (piece.dead || piece.chip) continue;
        const dir = piece.mesh.position.subtract(at);
        const d = dir.length();
        if (d > r * 1.4) continue;
        if (d < 1e-4) dir.copyFrom(BABYLON.Axis.Y);
        dir.normalize();
        piece.dead = false;
        piece.vel.addInPlace(dir.scale(2.4 + 4 * (1 - d / (r * 1.4))));
        piece.vel.y += 2.2;
      }
      return hits;
    }

    function nudge(point, radius, power) {
      if (!point) return 0;
      const r = Math.max(0.4, Number(radius) || 1.4);
      const p = Math.max(0.15, Number(power) || 1);
      let moved = 0;
      for (const prop of movers) {
        if (prop.broken) continue;
        const dir = prop.mesh.position.subtract(point);
        const d = dir.length();
        if (d > r) continue;
        if (d < 1e-4) dir.copyFrom(BABYLON.Axis.Y);
        dir.normalize();
        kick(prop, dir, p * 1.5 * (1 - d / r));
        moved++;
      }
      for (const piece of pieces) {
        if (piece.dead) continue;
        const dir = piece.mesh.position.subtract(point);
        const d = dir.length();
        if (d > r * 1.2) continue;
        if (d < 1e-4) dir.copyFrom(BABYLON.Axis.Y);
        dir.normalize();
        piece.dead = false;
        piece.vel.addInPlace(dir.scale(1.6 * p));
        piece.vel.y += 1.1;
      }
      return moved;
    }

    // ---- a thrown prop is a weapon ---------------------------------------
    function strike(mesh, velocity) {
      if (!mesh || !velocity) return false;
      const speed = velocity.length();
      if (speed < 3.5) return false;
      const now = performance.now();
      mesh.metadata = Object.assign({}, mesh.metadata);
      if (mesh.metadata.strikeAt && now - mesh.metadata.strikeAt < STRIKE_GAP) return false;
      mesh.metadata.strikeAt = now;

      const at = mesh.position.clone();
      const power = 0.6 + speed * 0.5;
      let did = false;
      let propKind = null;
      let brokeMesh = null;
      const centre = new BABYLON.Vector3();
      for (const prop of props) {
        if (prop.broken || prop.mesh === mesh) continue;
        centreOf(prop, centre);
        const dir = centre.subtract(at);
        const d = dir.length();
        if (d > 1.2) continue;
        if (d < 1e-4) dir.copyFrom(BABYLON.Axis.Y);
        dir.normalize();
        hit(prop.mesh, at, dir, power);
        if (!propKind) propKind = prop.kind || "stone";
        if (prop.broken && !brokeMesh) brokeMesh = prop.mesh;
        did = true;
      }
      let body = null;
      // The grab layer stamps the weight class and launch point on the prop:
      // heavy props hit harder, and a long throw loses some of its bite.
      const meta = (mesh.metadata && mesh.metadata.tkStrike) || null;
      if (battle && battle.propHit) {
        let dmg = 22 + speed * 5;
        if (meta) {
          dmg *= meta.power || 1;
          // A chain of clean prop hits pays off, capped so it cannot snowball.
          dmg *= 1 + Math.min(0.4, 0.07 * Math.max(0, (meta.combo || 1) - 1));
          if (meta.from) dmg *= Math.max(0.55, 1 - BABYLON.Vector3.Distance(at, meta.from) / 40);
        }
        // Mode tuning: ranked keeps props as a finisher, not the whole plan.
        if (battle.mode) {
          const rules = battle.mode();
          if (rules && rules.tk) dmg *= rules.tk;
        }
        // An EMP-charged metal prop carries the arc for a few seconds.
        if (mesh.metadata && mesh.metadata.tkChargedUntil > performance.now()) dmg *= 1.3;
        // A pulse mark on the squad makes the next prop hit read as a follow-up.
        const g = window.__gadgets && window.__gadgets.state ? window.__gadgets.state() : null;
        if (g && g.marked > 0) dmg *= 1.15;
        const out = battle.propHit(at, 1.35, Math.round(dmg), velocity);
        if (out && !out.miss && !out.friendly) { did = true; body = out; }
      }
      if (did) {
        const info = {
          kind: body ? "body" : (propKind || "stone"),
          at: at.clone(),
          speed,
          shield: !!(body && body.absorbed > 0),
          kill: !!(body && body.killed),
          // What broke, so a barrel can answer with a blast instead of debris.
          mesh: brokeMesh,
          broke: !!brokeMesh,
          tk: !!meta,
          killed: !!(body && body.killed),
        };
        if (hitHook) hitHook(info);
        for (const h of extraHooks) h(info);
      }
      if (did && fx && fx.dustPuff) fx.dustPuff(at, 9, 1);
      return did;
    }

    // ---- frame ------------------------------------------------------------
    // Broken props return after thirty seconds, so an arena never runs dry.
    function respawn(dt) {
      const now = performance.now();
      for (const prop of props) {
        if (!prop.broken || !prop.respawnAt || now < prop.respawnAt) continue;
        prop.broken = false;
        prop.respawnAt = 0;
        prop.hp = prop.max;
        prop.mesh.position.copyFrom(prop.home);
        prop.mesh.rotation.copyFrom(prop.homeRot);
        prop.mesh.setEnabled(true);
        if (prop.collider && colliders.indexOf(prop.collider) < 0) colliders.push(prop.collider);
        if (prop.collider) syncCollider(prop);
        broken = Math.max(0, broken - 1);
        queueScan();
      }
    }

    function update(dt) {
      const step = Math.max(0, Math.min(dt, 0.05));
      respawn(step);

      // Light props spring back to where they were put: a knocked chair skids
      // and rights itself instead of sliding across the room.
      for (const prop of movers) {
        const j = prop.jig;
        if (!j || prop.held) continue;
        const moving = j.off.lengthSquared() > 1e-6 || j.vel.lengthSquared() > 1e-6;
        if (!moving) continue;
        j.vel.x += (-SPRING * j.off.x - DAMP * j.vel.x) * step;
        j.vel.y += (-SPRING * j.off.y - DAMP * j.vel.y) * step;
        j.vel.z += (-SPRING * j.off.z - DAMP * j.vel.z) * step;
        j.off.addInPlace(j.vel.scale(step));
        for (const axis of ["x", "y", "z"]) {
          if (j.off[axis] > SHIFT) j.off[axis] = SHIFT;
          else if (j.off[axis] < -SHIFT) j.off[axis] = -SHIFT;
        }
        prop.mesh.position.copyFrom(j.base).addInPlace(j.off);
        prop.mesh.rotation.set(
          j.rot.x + j.off.z * 0.9,
          j.rot.y,
          j.rot.z - j.off.x * 0.9
        );
        if (j.off.lengthSquared() < 1e-8 && j.vel.lengthSquared() < 1e-8) {
          j.off.setAll(0);
          j.vel.setAll(0);
          prop.mesh.position.copyFrom(j.base);
          prop.mesh.rotation.copyFrom(j.rot);
        }
        if (prop.collider) syncCollider(prop);
      }

      // Stacks: a prop only stays in the air while something holds it up.
      if (scanAll > 0) {
        scanAll -= step;
        if (scanAll <= 0) for (const prop of movers) prop.scan = 0;
      }
      for (const prop of movers) {
        if (prop.held || prop.broken) continue;
        if (prop.fall) { fallStep(prop, step); continue; }
        prop.scan -= step;
        if (prop.scan > 0) continue;
        prop.scan = SUPPORT * (0.7 + Math.random() * 0.6);
        checkSupport(prop);
      }

      // Debris falls, bounces, settles and stays where it lands.
      for (let i = pieces.length - 1; i >= 0; i--) {
        const piece = pieces[i];
        // A chip's clock runs even once it has settled, or it stays forever.
        if (piece.life != null) {
          piece.life -= step;
          if (piece.life <= 0) {
            pieces.splice(i, 1);
            piece.mesh.dispose();
            continue;
          }
          if (piece.life < 0.6) piece.mesh.scaling.setAll(Math.max(0.04, piece.life / 0.6));
        }
        if (piece.dead) continue;
        const pos = piece.mesh.position;
        piece.vel.y -= GRAVITY * step;
        pos.addInPlace(piece.vel.scale(step));
        piece.mesh.rotation.x += piece.spin.x * step;
        piece.mesh.rotation.y += piece.spin.y * step;
        piece.mesh.rotation.z += piece.spin.z * step;
        if (pos.y < piece.rest) {
          pos.y = piece.rest;
          if (piece.vel.y < -1.4) piece.vel.y = -piece.vel.y * BOUNCE;
          else piece.vel.y = 0;
          piece.vel.x *= DRAG;
          piece.vel.z *= DRAG;
          piece.spin.scaleInPlace(0.7);
        }
        if (pos.x < -LIMIT || pos.x > LIMIT) {
          pos.x = Math.max(-LIMIT, Math.min(LIMIT, pos.x));
          piece.vel.x *= -BOUNCE;
        }
        if (pos.z < -LIMIT || pos.z > LIMIT) {
          pos.z = Math.max(-LIMIT, Math.min(LIMIT, pos.z));
          piece.vel.z *= -BOUNCE;
        }
        if (pos.y <= piece.rest + 0.001 && piece.vel.lengthSquared() < SETTLE * SETTLE) {
          piece.vel.setAll(0);
          piece.spin.setAll(0);
          piece.dead = true;
          if (piece.life == null) piece.mesh.freezeWorldMatrix();
        }
      }
    }

    return {
      add,
      hit,
      blast,
      nudge,
      strike,
      update,
      // A carried or thrown prop is grab's to move: its support is suspended
      // until it lands, or the stack physics fights the carry.
      hold(mesh, on) {
        const prop = mesh ? byMesh.get(mesh.uniqueId) : null;
        if (!prop) return;
        prop.held = !!on;
        prop.fall = null;
        prop.scan = 0;
        if (prop.jig) {
          prop.jig.off.setAll(0);
          prop.jig.vel.setAll(0);
          prop.jig.base.copyFrom(mesh.position);
          prop.jig.rot.copyFrom(mesh.rotation);
        }
      },
      setBattle: (b) => { battle = b || null; },
      setHitHook: (fn) => { hitHook = typeof fn === "function" ? fn : null; },
      addHitHook: (fn) => { if (typeof fn === "function" && extraHooks.indexOf(fn) < 0) extraHooks.push(fn); },
      // True for a registered, still-standing prop — grab.js uses it to tell a
      // prop from static architecture, which is pickable but not liftable.
      hasProp: (mesh) => {
        const prop = mesh ? byMesh.get(mesh.uniqueId) : null;
        return !!prop && !prop.broken;
      },
      // A carried prop used as cover takes the hit without exploding into
      // debris; the shove is what makes it read.
      // EMP: metal props in the blast keep a charge for a few seconds.
      chargeProps: (point, radius, secs) => {
        if (!point) return 0;
        const until = performance.now() + (secs == null ? 4 : secs) * 1000;
        let n = 0;
        for (const prop of props) {
          if (prop.broken || prop.kind !== "metal") continue;
          if (BABYLON.Vector3.Distance(prop.mesh.position, point) > (radius || 6)) continue;
          prop.charged = until;
          prop.mesh.metadata = Object.assign({}, prop.mesh.metadata, { tkChargedUntil: until });
          n++;
        }
        return n;
      },
      propNear: (point, radius) => {
        if (!point) return false;
        const r = radius == null ? 2.6 : radius;
        for (const prop of props) {
          if (prop.broken) continue;
          if (BABYLON.Vector3.Distance(prop.mesh.position, point) <= r) return true;
        }
        return false;
      },
      hurtMesh: (mesh, dmg) => {
        const prop = mesh ? byMesh.get(mesh.uniqueId) : null;
        if (!prop || prop.broken) return false;
        return hit(mesh, mesh.position, null, Math.max(0.2, Number(dmg) || 0.5));
      },
      state: () => {
        let chips = 0;
        let debris = 0;
        for (const piece of pieces) {
          if (piece.chip) chips++;
          else debris++;
        }
        return { props: props.length, broken, debris, chips, movers: movers.length };
      },
    };
  }

  window.createDestruction = create;
})();
