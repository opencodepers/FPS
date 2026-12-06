// SHATTER POINT weapon style: one material language and one set of design
// rules for the whole armoury (see docs/WEAPON-SPEC.md). The rifle, pistol,
// knife and every variant read their palette and proportions from here, so a
// new gun cannot drift from the set.
(() => {
  "use strict";

  // Design rules every weapon follows. Units are metres.
  const RULES = {
    bevel: 0.006,            // shared edge radius: no razor-thin silhouettes
    bevelSegments: 2,
    railHeight: 0.019,       // attachment rail sits at this height above the body
    sightHeight: 0.052,      // iron sights share one line across the armoury
    magWell: 0.062,          // every magazine mouth is the same width
    gripAngle: -0.28,        // the pistol and knife grips rake identically
    accentMax: 0.14,         // accents may cover at most 14% of the silhouette
    wearMax: 0.6,
    roughness: { metal: 0.34, polymer: 0.72, rubber: 0.9, glass: 0.08, paint: 0.55 },
    metallic: { metal: 0.95, polymer: 0.05, rubber: 0.02, glass: 0.1, paint: 0.15 },
  };

  // Slot-0 variants. Same silhouette language, different role and numbers.
  const VARIANTS = [
    { id: "ar", name: "AR-9", label: "RIFLE", ammo: 30, rate: 0.115, damage: 26, reload: 1.5, recoil: 1, auto: true, range: 1, spread: 1 },
    { id: "smg", name: "VX-4", label: "SMG", ammo: 36, rate: 0.075, damage: 17, reload: 1.3, recoil: 0.72, auto: true, range: 0.8, spread: 1.45 },
    { id: "shotgun", name: "M12", label: "SHOTGUN", ammo: 8, rate: 0.62, damage: 64, reload: 1.9, recoil: 1.7, auto: false, range: 0.45, spread: 2.4 },
    { id: "sniper", name: "LR-7", label: "DMR", ammo: 6, rate: 0.78, damage: 82, reload: 2.1, recoil: 1.9, auto: false, range: 1.4, spread: 0.55 },
    { id: "carbine", name: "K-7", label: "CARBINE", ammo: 24, rate: 0.095, damage: 19, reload: 1.35, recoil: 0.8, auto: true, range: 0.85, spread: 1.1 },
    { id: "marksman", name: "MK-2", label: "MARKSMAN", ammo: 10, rate: 0.28, damage: 48, reload: 1.8, recoil: 1.5, auto: false, range: 1.3, spread: 0.7 },
    { id: "revolver", name: "R-6", label: "REVOLVER", ammo: 6, rate: 0.42, damage: 40, reload: 1.9, recoil: 1.6, auto: false, range: 0.6, spread: 1.25 },
  ];

  // Build one PBR material per role, shared by every weapon that uses it.
  function createLibrary(scene) {
    const cache = new Map();
    function pbr(name, kind, palette, extra) {
      const key = name + "|" + kind + "|" + (palette ? palette.body + palette.accent : "");
      if (cache.has(key)) return cache.get(key);
      const m = new BABYLON.PBRMaterial(name, scene);
      const p = palette || { body: "#3c424a", accent: "#d9a53f", wear: 0.25 };
      const body = kind === "accent" ? p.accent : p.body;
      m.albedoColor = BABYLON.Color3.FromHexString(body);
      m.metallic = RULES.metallic[kind] != null ? RULES.metallic[kind] : 0.2;
      m.roughness = Math.min(1, (RULES.roughness[kind] != null ? RULES.roughness[kind] : 0.5) + (p.wear || 0) * 0.35);
      if (extra) Object.assign(m, extra);
      m.freeze();
      cache.set(key, m);
      return m;
    }
    return {
      metal: (palette) => pbr("wpnMetal", "metal", palette),
      polymer: (palette) => pbr("wpnPolymer", "polymer", palette),
      rubber: (palette) => pbr("wpnRubber", "rubber", palette),
      glass: (palette) => pbr("wpnGlass", "glass", palette, { alpha: 0.45 }),
      paint: (palette) => pbr("wpnPaint", "paint", palette),
      accent: (palette) => pbr("wpnAccent", "accent", palette),
      RULES,
    };
  }

  function variant(id) {
    return VARIANTS.find((v) => v.id === id) || VARIANTS[0];
  }

  // Recolour procedural props (pistol/knife/grenade) with the equipped skin.
  function applyToProps(props, skin, lib) {
    if (!props || !lib) return;
    const palette = skin && skin.palette;
    for (const root of Object.values(props)) {
      for (const mesh of root.getChildMeshes ? root.getChildMeshes() : []) {
        const name = (mesh.name || "").toLowerCase();
        if (name.includes("grip") || name.includes("cap")) mesh.material = lib.rubber(palette);
        else if (name.includes("blade") || name.includes("slide")) mesh.material = lib.metal(palette);
        else mesh.material = lib.polymer(palette);
      }
    }
  }

  window.SP_WEAPON_RULES = RULES;
  window.SP_WEAPON_VARIANTS = VARIANTS;
  window.createWeaponLibrary = createLibrary;
  window.spVariant = variant;
  window.spApplySkin = applyToProps;
})();
