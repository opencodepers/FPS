// Crosshair: the reticle is built from the saved settings and repainted when
// one changes. Spread stays CSS-driven, so weapon.js keeps writing --bloom each
// frame and the bars separate without this module touching the DOM per frame.
(() => {
  "use strict";

  const SHAPES = ["cross", "dot", "ring", "burst"];

  // Paint any element as a reticle: the live #crosshair, or the settings
  // preview. The CSS reads the variables and the classes, never the numbers.
  function paint(root, s) {
    if (!root) return;
    const shape = SHAPES.indexOf(s.cxShape) >= 0 ? s.cxShape : "cross";
    const set = (k, v) => root.style.setProperty(k, v);
    set("--cx-color", s.cxColor);
    set("--cx-opacity", String(s.cxOpacity));
    set("--cx-dot", s.cxDot + "px");
    set("--cx-len", s.cxLength + "px");
    set("--cx-thick", s.cxThickness + "px");
    set("--cx-gap", s.cxGap + "px");
    set("--cx-outline", s.cxOutline + "px");
    set("--cx-spread", String(s.cxSpread));
    set("--cx-ads-scale", String(s.cxAdsScale));
    set("--cx-ads-color", s.cxAdsColor);
    root.dataset.shape = shape;
    root.dataset.dot = s.cxDot > 0 ? "1" : "0";
    root.classList.toggle("cx-off", !s.crosshair);
    root.classList.toggle("cx-static", !s.cxDynamic);
    root.classList.toggle("cx-ring", shape === "ring");
    root.classList.toggle("cx-burst", shape === "burst");
    root.classList.toggle("cx-dotonly", shape === "dot");
  }

  const MARKUP =
    '<i class="cx-t" data-d="0"></i><i class="cx-t" data-d="1"></i>' +
    '<i class="cx-t" data-d="2"></i><i class="cx-t" data-d="3"></i>' +
    '<span class="cx-ring"></span><span class="cx-dot"></span>';

  function create(opts) {
    const o = opts || {};
    const settings = o.settings || window.__settings || null;
    let root = o.root || document.getElementById("crosshair");
    if (!root) {
      root = document.createElement("div");
      root.id = "crosshair";
      document.body.appendChild(root);
    }
    root.classList.add("cx-root");
    // The old hard-coded reticle shipped hidden until the match started; the
    // module owns visibility now, so the flag would only blank it forever.
    root.classList.remove("hidden");
    if (!root.dataset.built) {
      root.innerHTML = MARKUP;
      root.dataset.built = "1";
    }

    const read = () => (settings && settings.get ? settings.get() : window.SP_SETTINGS_DEFAULTS);

    function apply() { paint(root, read()); }
    apply();
    if (settings && settings.onChange) settings.onChange(apply);

    // Over-the-shoulder aiming: a separate scale and tint while ADS is held.
    function setAiming(on) { root.classList.toggle("ads", !!on); }

    // The settings screen embeds a preview of the live configuration.
    function preview(el) {
      if (!el) return;
      el.classList.add("cx-root");
      if (!el.dataset.built) { el.innerHTML = MARKUP; el.dataset.built = "1"; }
      paint(el, read());
    }

    return {
      apply, setAiming, preview, root,
      state: () => ({ shape: root.dataset.shape, dot: root.dataset.dot, ads: root.classList.contains("ads") }),
    };
  }

  window.createCrosshair = create;
  window.cxPaint = paint;
})();
