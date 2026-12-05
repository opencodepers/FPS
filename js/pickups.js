// World pickups: medkits, ammo crates and the rifles dead fighters drop.
// E takes the nearest one; taking a rifle swaps it for the one in hand.
// Everything is procedural and pooled, so a round never allocates.
(() => {
  "use strict";

  const PICK_RANGE = 2.1;      // metres from the player's feet
  const GUN_POOL = 6;
  const KIT_POOL = 3;
  const KIT_HEAL = 55;
  const KIT_RESPAWN = 18;      // seconds before a used kit returns
  const KIT_SPOTS = [[3.2, 2.6], [-3.4, 9.4], [0.2, -4.2], [5.4, -2.2], [-5.2, 4.6]];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function create(scene, opts) {
    const player = opts.player;
    const fx = opts.fx || null;
    const el = { hint: document.getElementById("pickuphint") };
    let battle = null;
    let candidate = null;

    // ---- dropped rifles ---------------------------------------------------
    const gunMat = new BABYLON.StandardMaterial("pickGunMat", scene);
    gunMat.diffuseColor = BABYLON.Color3.FromHexString("#33343a");
    gunMat.specularColor = BABYLON.Color3.FromHexString("#8a8c92");
    gunMat.emissiveColor = BABYLON.Color3.Black();
    const guns = [];
    for (let i = 0; i < GUN_POOL; i++) {
      const root = new BABYLON.TransformNode("pickGun" + i, scene);
      const part = (name, w, h, d, x, y, z) => {
        const m = BABYLON.MeshBuilder.CreateBox("pickGun" + i + name, { width: w, height: h, depth: d }, scene);
        m.parent = root;
        m.position.set(x, y, z);
        m.material = gunMat;
        m.isPickable = false;
      };
      part("Body", 0.075, 0.11, 0.5, 0, 0, 0);
      part("Barrel", 0.034, 0.034, 0.34, 0, 0.025, 0.4);
      part("Stock", 0.06, 0.09, 0.22, 0, -0.01, -0.33);
      root.setEnabled(false);
      guns.push({
        root, rest: false, hex: null, ammo: 10, glow: 0,
        vel: new BABYLON.Vector3(), spin: new BABYLON.Vector3(),
      });
    }

    function spawnGun(point, hex, ammo) {
      if (!point) return;
      const g = guns.find((x) => !x.root.isEnabled()) || guns[0];
      g.root.position.copyFrom(point);
      g.root.rotation.set(0, Math.random() * 6.283, 0);
      g.vel.set((Math.random() - 0.5) * 1.5, 1.1 + Math.random() * 0.8, (Math.random() - 0.5) * 1.5);
      g.spin.set(2.5 + Math.random() * 3, 1.5 + Math.random() * 2, 1 + Math.random() * 2);
      g.ammo = Math.max(4, Math.min(30, Math.round(ammo) || 10));
      g.hex = hex || null;
      g.glow = 0;
      g.rest = false;
      // A faint team tint keeps a dropped rifle visible on a busy floor.
      gunMat.emissiveColor = g.hex
        ? BABYLON.Color3.FromHexString(g.hex).scale(0.32)
        : BABYLON.Color3.FromHexString("#4a4a52");
      g.root.setEnabled(true);
    }

    // ---- medkits and ammo crates -----------------------------------------
    const boxMat = new BABYLON.StandardMaterial("pickBoxMat", scene);
    boxMat.diffuseColor = BABYLON.Color3.FromHexString("#f4efe2");
    boxMat.specularColor = BABYLON.Color3.FromHexString("#b9b2a4");
    const crossMat = new BABYLON.StandardMaterial("pickCrossMat", scene);
    crossMat.diffuseColor = BABYLON.Color3.Black();
    crossMat.emissiveColor = BABYLON.Color3.FromHexString("#ff4d5e");
    crossMat.disableLighting = true;
    const ammoMat = new BABYLON.StandardMaterial("pickAmmoMat", scene);
    ammoMat.diffuseColor = BABYLON.Color3.FromHexString("#4c5c3a");
    ammoMat.specularColor = BABYLON.Color3.FromHexString("#9aa08c");
    const bandMat = new BABYLON.StandardMaterial("pickBandMat", scene);
    bandMat.diffuseColor = BABYLON.Color3.Black();
    bandMat.emissiveColor = BABYLON.Color3.FromHexString("#ffd27a");
    bandMat.disableLighting = true;

    const kits = [];
    for (let i = 0; i < KIT_POOL; i++) {
      const root = new BABYLON.TransformNode("pickKit" + i, scene);
      const box = BABYLON.MeshBuilder.CreateBox("pickKitBox" + i, { width: 0.44, height: 0.26, depth: 0.32 }, scene);
      box.parent = root;
      box.position.y = 0.13;
      box.material = boxMat;
      box.isPickable = false;
      const cross = (name, w, h) => {
        const m = BABYLON.MeshBuilder.CreateBox("pickKit" + i + name, { width: w, height: h, depth: 0.012 }, scene);
        m.parent = root;
        m.position.set(0, 0.13, 0.162);
        m.material = crossMat;
        m.isPickable = false;
      };
      cross("CrossH", 0.22, 0.06);
      cross("CrossV", 0.06, 0.2);
      root.setEnabled(false);
      kits.push({ root, live: false, kind: "kit", respawn: 0, spot: i, bob: 0 });
    }

    function spawnKit(index, kind) {
      const kit = kits[index % KIT_POOL];
      const spot = KIT_SPOTS[kit.spot % KIT_SPOTS.length];
      kit.kind = kind || "kit";
      kit.root.position.set(spot[0], 0.06, spot[1]);
      kit.root.rotation.y = Math.random() * 6.283;
      kit.bob = Math.random() * 6.283;
      kit.respawn = 0;
      kit.live = true;
      kit.root.setEnabled(true);
      // Only a medkit carries the red cross; an ammo crate gets an amber band.
      for (const mesh of kit.root.getChildMeshes()) {
        const onCross = /Cross/.test(mesh.name);
        if (onCross) mesh.material = kit.kind === "kit" ? crossMat : bandMat;
        else mesh.material = kit.kind === "kit" ? boxMat : ammoMat;
      }
    }

    function reset() {
      for (const g of guns) g.root.setEnabled(false);
      for (const k of kits) { k.live = false; k.respawn = 0; k.root.setEnabled(false); }
      candidate = null;
      for (let i = 0; i < Math.min(KIT_POOL, KIT_SPOTS.length); i++) {
        spawnKit(i, i % 3 === 2 ? "ammo" : "kit");
      }
      if (el.hint) el.hint.classList.remove("on");
    }

    function setBattle(b) { battle = b || null; }

    function nearest() {
      const p = player.state.pos;
      let best = null;
      let bestD = PICK_RANGE;
      for (const g of guns) {
        if (!g.root.isEnabled()) continue;
        const d = Math.hypot(g.root.position.x - p.x, g.root.position.z - p.z);
        if (d < bestD) { bestD = d; best = { kind: "gun", item: g, label: "RIFLE" }; }
      }
      for (const k of kits) {
        if (!k.live) continue;
        const d = Math.hypot(k.root.position.x - p.x, k.root.position.z - p.z);
        if (d < bestD) { bestD = d; best = { kind: k.kind, item: k, label: k.kind === "ammo" ? "AMMO" : "MEDKIT" }; }
      }
      return best;
    }

    function update(dt) {
      // Dropped rifles: fall, bounce once, then lie still so they can be taken.
      for (const g of guns) {
        if (!g.root.isEnabled() || g.rest) continue;
        g.vel.y -= 18 * dt;
        g.root.position.addInPlace(g.vel.scale(dt));
        g.root.rotation.x += g.spin.x * dt;
        g.root.rotation.y += g.spin.y * dt;
        g.root.rotation.z += g.spin.z * dt;
        if (g.root.position.y < 0.09) {
          g.root.position.y = 0.09;
          if (g.vel.y < -1.5) {
            g.vel.y = -g.vel.y * 0.32;
            g.vel.x *= 0.55;
            g.vel.z *= 0.55;
          } else {
            g.rest = true;
            g.root.rotation.x = 0;
            g.root.rotation.z = 0;
          }
        }
        g.root.position.x = clamp(g.root.position.x, -21, 21);
        g.root.position.z = clamp(g.root.position.z, -21, 21);
      }

      // Kits bob in place and come back on their own timer after use.
      for (const k of kits) {
        if (k.live) {
          k.bob += dt;
          k.root.position.y = 0.06 + Math.sin(k.bob * 1.6) * 0.05;
          k.root.rotation.y += dt * 0.7;
        } else if (k.respawn > 0) {
          k.respawn -= dt;
          if (k.respawn <= 0) spawnKit(k.spot, k.kind);
        }
      }

      candidate = nearest();
      if (!el.hint) return;
      const down = player.state.down > 0;
      el.hint.textContent = candidate ? "E — TAKE " + candidate.label : "";
      el.hint.classList.toggle("on", !!candidate && !down);
    }

    function take() {
      const found = candidate;
      if (!found) return false;
      candidate = null;
      if (found.kind === "gun") {
        found.item.root.setEnabled(false);
        if (window.__weapon && window.__weapon.pickGun) window.__weapon.pickGun(found.item.ammo);
        return true;
      }
      found.item.live = false;
      found.item.root.setEnabled(false);
      found.item.respawn = KIT_RESPAWN;
      if (found.kind === "ammo") {
        if (window.__weapon && window.__weapon.refill) window.__weapon.refill();
      } else if (battle && battle.healPlayer) {
        battle.healPlayer(KIT_HEAL);
      }
      if (fx && found.item.root) fx.dustPuff(found.item.root.position, 10, 0.9);
      return true;
    }

    // Telekinesis pull: the nearest crate, kit or rifle inside range is yanked
    // to the player and used on arrival. Same effects as take(), just at range.
    function magnet(pos, range) {
      if (!pos) return null;
      const r = Math.max(2, Number(range) || 12);
      let best = null;
      let bd = r;
      for (const k of kits) {
        if (!k.live || !k.root.isEnabled()) continue;
        const d = Math.hypot(k.root.position.x - pos.x, k.root.position.z - pos.z);
        if (d < bd) { bd = d; best = { kind: k.kind, item: k }; }
      }
      for (const g of guns) {
        if (!g.root.isEnabled()) continue;
        const d = Math.hypot(g.root.position.x - pos.x, g.root.position.z - pos.z);
        if (d < bd) { bd = d; best = { kind: "gun", item: g }; }
      }
      if (!best) return null;
      const item = best.item;
      if (best.kind === "gun") {
        item.root.setEnabled(false);
        if (window.__weapon && window.__weapon.pickGun) window.__weapon.pickGun(item.ammo);
        if (fx && item.root) fx.dustPuff(item.root.position, 8, 0.7);
        return "RIFLE";
      }
      item.live = false;
      item.root.setEnabled(false);
      item.respawn = KIT_RESPAWN;
      if (best.kind === "ammo") {
        if (window.__weapon && window.__weapon.refill) window.__weapon.refill();
        return "AMMO";
      }
      if (battle && battle.healPlayer) battle.healPlayer(KIT_HEAL);
      if (fx && item.root) fx.dustPuff(item.root.position, 10, 0.9);
      return "MEDKIT";
    }

    return {
      spawnGun, reset, update, take, setBattle, magnet,
      state: () => ({
        guns: guns.filter((g) => g.root.isEnabled()).length,
        kits: kits.filter((k) => k.live && k.kind === "kit").length,
        ammoBoxes: kits.filter((k) => k.live && k.kind === "ammo").length,
        near: candidate ? candidate.label : null,
      }),
    };
  }

  window.createPickups = create;
})();
