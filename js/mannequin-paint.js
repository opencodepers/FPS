// The operator's colours live here.
//
// The character GLB ships an orange body material (M_Main) and a purple joint
// material (M_Joints). Every copy of that character - the player, the bots and
// the remote operators - is repainted from this file, so changing the suit is a
// one-line edit rather than a search across three loaders.
(() => {
  "use strict";

  // The player's own suit.
  // A gunmetal field suit, not a purple toy: the violet stays in the UI and
  // the squad rings, where it reads as team identity rather than clothing.
  const COLOURS = {
    M_Main: "#474c56",     // suit and limbs
    M_Joints: "#171a20",   // knees, elbows, neck
  };

  // Squad suits, indexed by team (0 = the player's side, 1 = the other side).
  // These are the same two colours the team rings and shield bubbles use.
  const SUITS = [
    { M_Main: "#4fc3ff", M_Joints: "#14233f" },
    { M_Main: "#ff6a5a", M_Joints: "#3a1418" },
  ];

  const parsed = {};
  for (const [name, hex] of Object.entries(COLOURS)) {
    parsed[name] = BABYLON.Color3.FromHexString(hex);
  }

  // Material roles, not just colours: the suit is soft fabric and the joints
  // are rubber-capped hardware, so they catch the sun differently. Applied to
  // the player and to each team clone, so every operator shares the finish.
  const FINISH = {
    M_Main: { metallic: 0.06, roughness: 0.6 },
    M_Joints: { metallic: 0.3, roughness: 0.42 },
  };

  function finish(mat, name) {
    const f = FINISH[name];
    if (!f) return;
    if (typeof mat.metallic === "number") mat.metallic = f.metallic;
    if (typeof mat.roughness === "number") mat.roughness = f.roughness;
  }

  function apply(mat, hex) {
    const colour = BABYLON.Color3.FromHexString(hex);
    if (mat.albedoColor) mat.albedoColor = colour;
    else if (mat.diffuseColor) mat.diffuseColor = colour;
  }

  /** Repaint every body/joint material among these meshes. Returns how many. */
  window.paintMannequin = function paintMannequin(meshes) {
    const seen = new Set();
    for (const mesh of meshes || []) {
      const mat = mesh && mesh.material;
      if (!mat || seen.has(mat)) continue;
      const colour = parsed[mat.name];
      if (!colour) continue;
      seen.add(mat);
      if (typeof mat.unfreeze === "function") mat.unfreeze();
      finish(mat, mat.name);
      if (mat.albedoColor) mat.albedoColor = colour.clone();
      else if (mat.diffuseColor) mat.diffuseColor = colour.clone();
    }
    return seen.size;
  };

  // Cloned materials, one per team. The character's materials are shared inside
  // an asset container, so a squad colour needs a clone; every operator on that
  // side then shares the same clone instead of each carrying its own copy.
  const teamCache = [new Map(), new Map()];

  /** Repaint these meshes in their squad colour. Safe to call per operator. */
  window.paintMannequinTeam = function paintMannequinTeam(meshes, team) {
    const index = team === 1 ? 1 : 0;
    const suit = SUITS[index];
    const cache = teamCache[index];
    for (const mesh of meshes || []) {
      const src = mesh && mesh.material;
      if (!src || !suit[src.name]) continue;
      let clone = cache.get(src);
      if (!clone) {
        clone = src.clone(src.name + "_team" + index);
        if (typeof clone.unfreeze === "function") clone.unfreeze();
        finish(clone, src.name);
        apply(clone, suit[src.name]);
        cache.set(src, clone);
      }
      mesh.material = clone;
    }
    return index;
  };
})();
