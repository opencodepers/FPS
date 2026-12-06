// Floating nameplates for the characters.
//
// Shared by the bots and the remote operators so both read the same at a
// distance: team colour on the name, a dim core subtitle, one billboard plane
// that always faces the camera. The squad colours live here too, so a team can
// never show two different shades across nameplate, ring and suit.
(() => {
  "use strict";

  window.TEAM_HEX = ["#4fc3ff", "#ff6a5a"];

  /**
   * Build a nameplate plane. opts = { id, name, sub, team }.
   * The caller parents it and positions it; this only builds the art.
   */
  window.makeNameplate = function makeNameplate(scene, opts) {
    const id = String(opts.id);
    const team = opts.team === 1 ? 1 : 0;
    const tex = new BABYLON.DynamicTexture("np" + id, { width: 256, height: 64 }, scene, false);
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, 256, 64);
    ctx.textAlign = "center";
    ctx.font = "bold 27px Namaku, 'Arial Narrow', Arial, sans-serif";
    ctx.fillStyle = window.TEAM_HEX[team];
    ctx.fillText(String(opts.name || "OPERATOR").toUpperCase(), 128, 32);
    if (opts.sub) {
      ctx.font = "600 15px Outfit, 'Segoe UI', Arial, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.fillText(String(opts.sub).toUpperCase(), 128, 54);
    }
    tex.update();
    tex.hasAlpha = true;

    const mat = new BABYLON.StandardMaterial("npMat" + id, scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.diffuseColor = BABYLON.Color3.Black();
    mat.specularColor = BABYLON.Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.freeze();

    const plane = BABYLON.MeshBuilder.CreatePlane("np" + id, { width: 1.15, height: 0.29 }, scene);
    plane.material = mat;
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    return plane;
  };
})();
