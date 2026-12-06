// Cinematic rendering, in four profiles.
//
// The look is a tuned pipeline, not every effect switched on: one tone-mapped
// HDR chain (bloom, grade, grain, vignette, sharpen, FXAA), SSAO for contact
// shadows and creases, an optional screen-space reflection pass, a baked
// reflection probe that gives the PBR materials image-based fill (the cheap
// stand-in for global illumination), and dynamic resolution that trades pixels
// for frame rate when the GPU is struggling.
//
// Profiles are data, so the same assets serve a laptop and a desktop:
//   potato    integrated-graphics floor: 0.65x pixels, no post chain,
//             512px shadows, CSS-only vignette/grain
//   low       baked-fill only, no AO/reflections, resolution floor
//   balanced  AO + probe fill + bloom/grain/grade (the default)
//   ultra     the high-end appearance mode: 4K shadows, 512px probe,
//             full-rate AO/SSR, ray-marched volumetrics and dust
//   rtx       opt-in desktop tier for RTX-class GPUs: 1024px probe,
//             ray-marched light scattering, extra accent lights, glow,
//             denser atmosphere and the strongest AO/SSR
//
// Two ways to choose: ?quality=potato|low|balanced|ultra|rtx, or press G.
// Classic script: uses the global BABYLON build and exposes window.createQuality.
(() => {
  "use strict";

  // RTX is deliberately not in the G-cycle: it should only be entered from
  // Settings on a desktop with an RTX-class GPU, never by mashing a key.
  const ORDER = ["potato", "low", "balanced", "ultra"];

  // scale/minScale/maxScale are Babylon hardware scaling levels: 1 renders at
  // native size, above 1 renders fewer pixels, below 1 supersamples.
  const PROFILES = {
    // The floor for integrated graphics: fewer pixels, no post chain at all,
    // and a 512px shadow map. The CSS vignette/grain in the HUD keeps the
    // palette from looking like a different game.
    potato: {
      label: "POTATO",
      scale: 1.55, minScale: 1.4, maxScale: 2.1,
      env: 0, probe: 0, shadowSize: 512, shadowRefresh: 3, anisotropy: 1, dust: false,
      ssao: false, ssr: false, dof: false, motionBlur: 0, heat: 0, shafts: 0,
      shadowQuality: 0, darkness: 0.46, bias: 0.0022, normalBias: 0.045,
      bloom: { weight: 0, threshold: 1, kernel: 8 },
      grain: 0, chromatic: 0, sharpen: 0, vignette: 0, noPost: true,
      exposure: 1.06, contrast: 1.05, saturation: 4, grade: false,
    },
    low: {
      label: "LOW",
      scale: 1.3, minScale: 1.15, maxScale: 1.9,
      env: 0, probe: 0, shadowSize: 1024, shadowRefresh: 2, anisotropy: 1, dust: false,
      ssao: false, ssr: false, dof: false, motionBlur: 0, heat: 0, shafts: 0,
      shadowQuality: 0, darkness: 0.42, bias: 0.0016, normalBias: 0.03,
      bloom: { weight: 0.2, threshold: 0.88, kernel: 32 },
      grain: 0, chromatic: 0, sharpen: 0.06, vignette: 1.1,
      exposure: 1.05, contrast: 1.04, saturation: 4, grade: false,
    },
    balanced: {
      label: "BALANCED",
      scale: 1, minScale: 0.88, maxScale: 1.5,
      env: 0.32, probe: 128, shadowSize: 2048, anisotropy: 4, dust: false,
      ssao: true, ssr: false, dof: true, motionBlur: 0.32, heat: 0, shafts: 0,
      shadowQuality: 1, darkness: 0.35, bias: 0.0009, normalBias: 0.02,
      bloom: { weight: 0.34, threshold: 0.78, kernel: 48 },
      grain: 0.045, chromatic: 8, sharpen: 0.12, vignette: 1.35,
      exposure: 1.08, contrast: 1.08, saturation: 7, grade: true,
    },
    ultra: {
      label: "ULTRA",
      scale: 0.8, minScale: 0.75, maxScale: 1.15,
      env: 0.56, probe: 512, shadowSize: 4096, anisotropy: 8, dust: true, dustCount: 700,
      ssao: true, ssr: true, dof: true, motionBlur: 0.7, heat: 0.8, shafts: 0.42,
      ssaoRatio: 0.85, ssaoSamples: 32, ssaoStrength: 1.3,
      ssrStrength: 0.85, ssrDistance: 100, ssrRoughness: 0.28, ssrThreshold: 0.06,
      volumetric: true, volumetricSteps: 32, volumetricDensity: 0.024, volumetricStrength: 0.5,
      shadowQuality: 2, darkness: 0.3, bias: 0.0006, normalBias: 0.012,
      bloom: { weight: 0.46, threshold: 0.7, kernel: 96 },
      grain: 0.06, chromatic: 16, sharpen: 0.18, vignette: 1.5,
      exposure: 1.12, contrast: 1.12, saturation: 11, grade: true,
    },
    rtx: {
      label: "ULTRA RTX",
      scale: 0.68, minScale: 0.62, maxScale: 1.0,
      env: 0.68, probe: 1024, shadowSize: 4096, anisotropy: 16, dust: true, dustCount: 1400,
      ssao: true, ssr: true, dof: true, motionBlur: 0.85, heat: 0.9, shafts: 0.55, glow: 1.05,
      ssaoRatio: 0.95, ssaoSamples: 48, ssaoStrength: 1.55,
      ssrStrength: 1.0, ssrDistance: 150, ssrRoughness: 0.2, ssrThreshold: 0.04,
      // The haze is thicker and reaches further: at 0.68 scale the fog is the
      // main thing hiding the low internal resolution, so it can carry more.
      volumetric: true, volumetricSteps: 48, volumetricDensity: 0.055,
      volumetricStrength: 1.05, volumetricDistance: 110,
      // Full-resolution sharpen after the upscale. This is the honest fix for
      // rendering at 68%: it restores edge contrast on the small target instead
      // of trying to guess new frames.
      resolve: 0.6,
      shadowQuality: 2, darkness: 0.27, bias: 0.0004, normalBias: 0.01,
      bloom: { weight: 0.58, threshold: 0.6, kernel: 128 },
      grain: 0.055, chromatic: 18, sharpen: 0.2, vignette: 1.6,
      exposure: 1.18, contrast: 1.16, saturation: 12, grade: true,
    },
  };

  // Colour-vision confusion matrices (sRGB approximations) for the daltonization
  // pass. `shift` sends the difference each matrix throws away into the channels
  // that deficiency still sees, which is what makes the correction useful
  // instead of merely a simulation of the deficiency.
  const CB_MATRICES = {
    protanopia: {
      m: [[0.567, 0.433, 0], [0.558, 0.442, 0], [0, 0.242, 0.758]],
      shift: [0, 1.1, 1.1],
    },
    deuteranopia: {
      m: [[0.625, 0.375, 0], [0.7, 0.3, 0], [0, 0.3, 0.7]],
      shift: [0, 1.1, 1.1],
    },
    tritanopia: {
      m: [[0.95, 0.05, 0], [0, 0.433, 0.567], [0, 0.475, 0.525]],
      shift: [1.1, 1.1, 0],
    },
  };

  function cbRows(kind) {
    const def = CB_MATRICES[kind];
    if (!def) return null;
    return {
      m: def.m.map((r) => new BABYLON.Vector3(r[0], r[1], r[2])),
      shift: new BABYLON.Vector3(def.shift[0], def.shift[1], def.shift[2]),
    };
  }

  // What the machine can plausibly hold. Conservative on purpose: it is easier
  // to press G than to explain a slideshow, and adaptive shedding covers the
  // cases the guess gets wrong.
  let hardware = null;
  function hardwareInfo() {
    if (hardware) return hardware;
    const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
    const mem = (typeof navigator !== "undefined" && navigator.deviceMemory) || 4;
    let webgl2 = false;
    let renderer = "";
    try {
      if (typeof document !== "undefined") {
        const probe = document.createElement("canvas");
        const gl = probe.getContext("webgl2");
        webgl2 = !!gl;
        if (gl && gl.getExtension) {
          // Browsers can mask this, but when it is available it is the only
          // reliable way to distinguish an RTX-class desktop from a laptop
          // that merely reports a lot of cores.
          const info = gl.getExtension("WEBGL_debug_renderer_info");
          if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || "");
          const lose = gl.getExtension("WEBGL_lose_context");
          if (lose) lose.loseContext();
        }
      }
    } catch (err) { /* privacy mode can block a probe context */ }
    // "RTX-class" covers the hardware families that can sustain the extra
    // ray-marched passes. It is a capability gate, not a claim of native
    // hardware ray tracing: this is still WebGL. Laptop GPUs are excluded on
    // purpose; the top tier is meant for a desktop with thermal headroom.
    const laptop = /Laptop|Max-Q|Mobile|Notebook/i.test(renderer);
    const rtxClass = webgl2 && !laptop && cores >= 8 && mem >= 8 &&
      /(RTX|Quadro RTX|RTX A|Ada|Radeon RX 7[6-9]00|Apple M[3-9]|Intel Arc A7)/i.test(renderer);
    hardware = { cores, mem, webgl2, renderer, laptop, rtxClass };
    return hardware;
  }

  function rtxSupported() {
    return !!hardwareInfo().rtxClass;
  }

  function detect() {
    if (typeof navigator === "undefined") return "balanced";
    const ua = navigator.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return "low";
    const h = hardwareInfo();
    if (h.cores <= 2 || h.mem <= 2) return "potato";
    if (h.cores <= 4 || h.mem <= 4) return "low";
    // Auto picks the appearance mode only where the machine has headroom:
    // a desktop GPU, many cores, enough RAM and WebGL2. Laptops start safe on
    // balanced and can still choose ULTRA manually from SETTINGS.
    if (!h.laptop && h.webgl2 && h.cores >= 12 && h.mem >= 8) return "ultra";
    return "balanced";
  }

  function requested() {
    const m = /[?&]quality=(potato|low|balanced|ultra|rtx|auto)/i.exec((typeof location !== "undefined" && location.search) || "");
    if (!m) return null;
    return m[1].toLowerCase() === "auto" ? detect() : m[1].toLowerCase();
  }

  // Unsupported RTX requests fall back to Ultra rather than trying to compile
  // a desktop-only frame on a laptop.
  function allowed(next) {
    return next === "rtx" && !rtxSupported() ? "ultra" : next;
  }

  function create(scene, camera, opts) {
    const engine = opts.engine || scene.getEngine();
    const shadows = opts.shadows || null;
    // The Namaqualand map ships a real HDR environment, so it takes the camera
    // effects and the resolution ladder only: `env: false` leaves its lighting,
    // its materials and its reflection source exactly as they were.
    const useEnv = opts.env !== false;
    const cameras = camera ? [camera] : scene.activeCameras || [];

    let name = allowed(requested() || (PROFILES[opts.defaultProfile] ? opts.defaultProfile : detect()));
    let pipeline = null;
    let ssao = null;
    let ssr = null;
    let probe = null;
    let probeSize = 0;
    let volumetric = null;
    let depthRenderer = null;
    let glow = null;
    let resolvePost = null;
    let daltonizePost = null;
    // Live values the post passes read on apply, so Settings can move them
    // without rebuilding the chain.
    let resolveStrength = 0;
    let cbLook = null;
    let scale = PROFILES[name].scale;
    let fps = 0;
    let frames = 0;
    let clock = 0;
    let slow = 0;
    let shed = 0;
    let aiming = false;
    let graded = null;
    let bakedMeshes = null;
    let dust = null;
    let dustProfile = null;
    let dustTex = null;
    let dustAnchor = null;
    let dustObserver = null;

    const p = () => PROFILES[name];

    // Render against the display's real pixels, capped at 1.5x CSS. Ignoring
    // devicePixelRatio entirely made a 125-150% Windows display look soft, and
    // letting dynamic resolution go past native made it look pixelated now that
    // the post chain (and its FXAA/sharpen) is opt-in.
    const dpr = Math.min(1.5, Math.max(1, (typeof devicePixelRatio === "number" && devicePixelRatio) || 1));
    function applyScale() {
      const logical = Math.min(1, scale);
      // LOW and POTATO render at CSS pixels, not at 125-150% display scaling:
      // the extra pixels are the first thing a weak GPU cannot afford.
      const cap = name === "potato" || name === "low" ? 1 : dpr;
      try { engine.setHardwareScalingLevel(logical / cap); } catch (err) { /* engine gone */ }
    }

    function warn(what, err) {
      if (window.console) console.warn("quality: " + what + " unavailable", err && err.message);
    }

    // ---- reflection probe (the baked fill) --------------------------------
    function bake(meshes) {
      if (!useEnv) return false;
      if (meshes && meshes.length) bakedMeshes = meshes;
      const size = p().probe;
      try {
        if (probe) { probe.dispose(); probe = null; }
        // Never leave the materials sampling the cube that was just disposed.
        scene.environmentTexture = null;
        if (!size || !BABYLON.ReflectionProbe || !bakedMeshes || !bakedMeshes.length) {
          return false;
        }
        probe = new BABYLON.ReflectionProbe("qualityProbe", size, scene);
        probe.position.set(0, 1.8, 0);
        probe.renderList = bakedMeshes.filter((m) => m.getTotalVertices && m.getTotalVertices() > 0
          // Water and its foam are left out: a mirror has no business baking
          // its own reflection into the cube every surface samples.
          && m.isEnabled() && !/^(impact|fx|shard|chip|isWater|isFoam)/i.test(m.name || ""));
        // Baked once: the map is static, so this is paid for on load, not per
        // frame. Dynamic lights still light moving things normally.
        if (BABYLON.RenderTargetTexture && BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE != null) {
          probe.refreshRate = BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
        }
        scene.environmentTexture = probe.cubeTexture;
        probeSize = size;
        // The map's materials are built after this module, so hand them the
        // fill again now that the probe actually exists.
        applyEnv();
        return true;
      } catch (err) {
        warn("reflection probe", err);
        probe = null;
        return false;
      }
    }

    function applyEnv() {
      if (!useEnv) return;
      const env = p().env;
      scene.environmentIntensity = env;
      for (const material of scene.materials) {
        if (material instanceof BABYLON.PBRMaterial) {
          // Materials can opt out: the water needs the whole reflection probe
          // to read as water, even when the profile dims the fill for scenery.
          if (material.metadata && material.metadata.keepEnv) continue;
          // The office and the arena both zero this on purpose so the blockout
          // read flat; the profile decides how much baked fill they receive.
          material.environmentIntensity = env;
        }
      }
    }

    // ---- tone mapping and the colour grade --------------------------------
    function applyGrade() {
      const ip = scene.imageProcessingConfiguration;
      if (!ip) return;
      const q = p();
      ip.toneMappingEnabled = true;
      if (BABYLON.ImageProcessingConfiguration) {
        ip.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
      }
      ip.exposure = q.exposure;
      ip.contrast = q.contrast;
      ip.vignetteEnabled = false;      // the pipeline's vignette is the graded one
      ip.ditheringEnabled = true;
      if (BABYLON.ColorCurves && q.grade) {
        if (!graded) {
          graded = new BABYLON.ColorCurves();
          // Shatter Sling's palette: cool violet shadows, warm highlights.
          graded.shadowsHue = 268;
          graded.shadowsDensity = 14;
          graded.shadowsSaturation = 20;
          graded.midtonesHue = 282;
          graded.midtonesDensity = 2;
          graded.midtonesSaturation = 8;
          graded.highlightsHue = 40;
          graded.highlightsDensity = 8;
          graded.highlightsSaturation = 12;
        }
        graded.globalSaturation = q.saturation;
        ip.colorCurvesEnabled = true;
        ip.colorCurves = graded;
      } else {
        ip.colorCurvesEnabled = false;
      }
    }

    // ---- shadows ----------------------------------------------------------
    function applyShadows() {
      const q = p();
      if (!shadows) return;
      try {
        if (BABYLON.ShadowGenerator) {
          shadows.filteringQuality = q.shadowQuality >= 1
            ? BABYLON.ShadowGenerator.QUALITY_HIGH
            : BABYLON.ShadowGenerator.QUALITY_LOW;
          shadows.usePercentageCloserFiltering = q.shadowQuality >= 1;
        }
        shadows.darkness = q.darkness;
        shadows.bias = q.bias;
        shadows.normalBias = q.normalBias;
        // ULTRA resolves a 4096 shadow map; the other profiles go back to
        // 2048 so switching down actually gives the memory and fill back.
        const rt = shadows.getShadowMap ? shadows.getShadowMap() : null;
        const want = q.shadowSize || 2048;
        if (rt && typeof rt.resize === "function" && typeof rt.getSize === "function"
          && rt.getSize().width !== want) {
          rt.resize(want);
        }
        // Movers still need a fresh map, but LOW can refresh every other frame
        // and POTATO every third; the eye reads the contact shadow, not its age.
        if (rt && q.shadowRefresh) rt.refreshRate = q.shadowRefresh;
      } catch (err) {
        warn("shadow tuning", err);
      }
    }

    // ---- high-end surface detail ------------------------------------------
    function applyAnisotropy() {
      const level = p().anisotropy || 1;
      for (const tex of scene.textures) {
        if (!tex || tex === dustTex) continue;
        try {
          if ("anisotropicFiltering" in tex && tex.anisotropicFiltering !== level) {
            tex.anisotropicFiltering = level;
          }
        } catch (err) { /* render targets and compressed textures can refuse */ }
      }
    }

    // A soft, slow, camera-local drift of tiny lit motes. It is deliberately
    // low-contrast: it should read as air in the room, not as snow.
    function stopDust() {
      try { if (dustObserver) scene.onBeforeRenderObservable.remove(dustObserver); } catch (err) { /* gone */ }
      dustObserver = null;
      try { if (dust) dust.dispose(); } catch (err) { /* gone */ }
      dust = null;
      dustProfile = null;
      dustAnchor = null;
    }

    function applyDust() {
      const wanted = !!p().dust && !!useEnv;
      if (!wanted) { stopDust(); return; }
      // ULTRA and RTX have different densities; rebuild when the tier changes
      // instead of silently keeping the previous particle budget.
      if (dust && dustProfile === name) return;
      if (dust) stopDust();
      const cam = camera || cameras[0];
      if (!cam || !BABYLON.ParticleSystem || !BABYLON.DynamicTexture) return;
      try {
        if (!dustTex) {
          dustTex = new BABYLON.DynamicTexture("ultraDustTex", 64, scene, false);
          dustTex.hasAlpha = true;
          const ctx = dustTex.getContext();
          const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
          g.addColorStop(0, "rgba(255,255,255,0.9)");
          g.addColorStop(0.35, "rgba(255,245,225,0.35)");
          g.addColorStop(1, "rgba(255,245,225,0)");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 64, 64);
          dustTex.update();
        }
        dustAnchor = cam.position.clone();
        const count = p().dustCount || 560;
        dust = new BABYLON.ParticleSystem("ultraDust", count, scene);
        dust.particleTexture = dustTex;
        dust.emitter = dustAnchor;
        dust.minEmitBox = new BABYLON.Vector3(-14, -6, -14);
        dust.maxEmitBox = new BABYLON.Vector3(14, 7, 14);
        dust.color1 = new BABYLON.Color4(0.72, 0.84, 1, 0.22);
        dust.color2 = new BABYLON.Color4(1, 0.9, 0.72, 0.18);
        dust.colorDead = new BABYLON.Color4(0, 0, 0, 0);
        dust.minSize = 0.018;
        dust.maxSize = name === "rtx" ? 0.11 : 0.075;
        dust.minLifeTime = 5;
        dust.maxLifeTime = 12;
        dust.emitRate = Math.round(count * 0.21);
        dust.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
        dust.gravity = new BABYLON.Vector3(0.01, 0.008, 0);
        dust.direction1 = new BABYLON.Vector3(-0.08, 0.02, -0.08);
        dust.direction2 = new BABYLON.Vector3(0.08, 0.1, 0.08);
        dust.minAngularSpeed = -0.2;
        dust.maxAngularSpeed = 0.2;
        dust.preWarmCycles = 180;
        dust.preWarmStepOffset = 0.01;
        dust.start();
        dustProfile = name;
        dustObserver = scene.onBeforeRenderObservable.add(() => {
          if (dustAnchor && cam.position) dustAnchor.copyFrom(cam.position);
        });
      } catch (err) {
        warn("ultra dust", err);
        stopDust();
      }
    }

    // ---- post chain -------------------------------------------------------
    function disposePipelines() {
      try { if (volumetric) volumetric.dispose(); } catch (err) { /* already gone */ }
      try { if (ssr) ssr.dispose(); } catch (err) { /* already gone */ }
      try { if (ssao) ssao.dispose(); } catch (err) { /* already gone */ }
      try { if (daltonizePost) daltonizePost.dispose(); } catch (err) { /* already gone */ }
      try { if (pipeline) pipeline.dispose(); } catch (err) { /* already gone */ }
      daltonizePost = null;
      resolvePost = null;
      volumetric = null;
      ssr = null;
      ssao = null;
      pipeline = null;
    }

    // Emissive bloom for the RTX tier: the office lamps, muzzle flashes and
    // shard cores get a soft halo without another full post pipeline.
    function applyGlow() {
      const want = (p().glow || 0) > 0;
      if (!want) {
        try { if (glow) glow.dispose(); } catch (err) { /* already gone */ }
        glow = null;
        return;
      }
      if (!BABYLON.GlowLayer) return;
      try {
        if (!glow) {
          glow = new BABYLON.GlowLayer("rtxGlow", scene, {
            mainTextureFixedSize: 512,
            blurKernelSize: 64,
          });
        }
        glow.intensity = p().glow;
      } catch (err) {
        warn("glow layer", err);
        glow = null;
      }
    }

    // Settings overrides sit on top of the profile, so a player can keep ULTRA
    // shadows but turn off heat haze and shafts.
    let overrides = {};

    function buildPost() {
      const q = Object.assign({}, p(), overrides);
      resolveStrength = q.resolve || 0;
      cbLook = cbRows(q.colourblind);
      // ?post=0 is the escape hatch for a machine where the chain cannot run.
      // The chain itself is on by default: the black screen was the sharpen
      // pass, not the pipeline.
      if (q.noPost) return;
      if (typeof location !== "undefined" && /[?&]post=0/.test(location.search)) return;
      if (!BABYLON.DefaultRenderingPipeline) return;
      try {
        // HDR render targets come back black on some Chrome/ANGLE builds (the
        // Namaqualand demo failed the same way). Keep the same grade and bloom
        // in LDR: the canvas is the only thing that has to survive.
        pipeline = new BABYLON.DefaultRenderingPipeline("quality", false, scene, cameras);
        pipeline.hdr = false;
        // ANGLE can leave a multisampled post target incomplete (the GL log
        // says "Attachment has zero size"), which blacks the whole canvas.
        // One sample is enough because FXAA still runs.
        pipeline.samples = 1;
        pipeline.bloomEnabled = true;
        pipeline.bloomThreshold = q.bloom.threshold;
        pipeline.bloomWeight = q.bloom.weight;
        pipeline.bloomKernel = q.bloom.kernel;
        pipeline.vignetteEnabled = true;
        pipeline.vignetteWeight = q.vignette;
        pipeline.vignetteColour = new BABYLON.Color4(0.035, 0.03, 0.07, 1);
        pipeline.fxaaEnabled = true;
        if (q.chromatic > 0 && pipeline.chromaticAberration) {
          pipeline.chromaticAberrationEnabled = true;
          pipeline.chromaticAberration.aberrationAmount = q.chromatic;
          pipeline.chromaticAberration.radialIntensity = 1;
        }
        // Sharpen is deliberately off: its pass leaves the post target
        // incomplete on this Babylon/ANGLE stack (zero-size attachment,
        // sampler mismatch), which blacks the whole canvas. FXAA covers edges.
        pipeline.sharpenEnabled = false;
        if (q.grain > 0 && pipeline.grain) {
          pipeline.grainEnabled = true;
          pipeline.grain.intensity = q.grain;
          pipeline.grain.animated = true;
        }
        // Heat haze (ultra): a slow horizontal ripple over the frame, strongest
        // at the horizon and gone at the feet.
        if (q.heat > 0) {
          try {
            if (!BABYLON.Effect.ShadersStore.heatFragmentShader) {
              BABYLON.Effect.ShadersStore.heatFragmentShader =
                "precision highp float;\n" +
                "varying vec2 vUV;\n" +
                "uniform sampler2D textureSampler;\n" +
                "uniform float time;\n" +
                "uniform float strength;\n" +
                "void main(void) {\n" +
                "  vec2 uv = vUV;\n" +
                "  float w = sin(uv.y * 80.0 + time * 2.1) * 0.0016 * strength * (1.0 - uv.y);\n" +
                "  uv.x += w;\n" +
                "  gl_FragColor = texture2D(textureSampler, uv);\n" +
                "}";
            }
            const heat = new BABYLON.PostProcess("heat", "heat", ["time", "strength"], null, 1,
              camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
            heat.onApply = (effect) => {
              effect.setFloat("time", performance.now() / 1000);
              effect.setFloat("strength", q.heat);
            };
            // Created against the camera, so it is attached to the end of the
            // camera chain by its constructor. DefaultRenderingPipeline has no
            // addPostProcess, so this is the only way in.
          } catch (err) { /* no post-process support: keep rendering */ }
        }
        // Ray-marched volumetrics (ULTRA / RTX): march the view ray through
        // the depth buffer and accumulate height fog and forward scattering
        // from the sun. Half resolution keeps the 32/48-step loop affordable.
        if (q.volumetric) {
          try {
            if (!depthRenderer && scene.enableDepthRenderer) {
              depthRenderer = scene.enableDepthRenderer(camera, true);
            }
            if (depthRenderer && depthRenderer.getDepthMap()) {
              if (!BABYLON.Effect.ShadersStore.volumetricFragmentShader) {
                BABYLON.Effect.ShadersStore.volumetricFragmentShader = [
                  "precision highp float;",
                  "varying vec2 vUV;",
                  "uniform sampler2D textureSampler;",
                  "uniform sampler2D depthSampler;",
                  "uniform mat4 viewProj;",
                  "uniform mat4 invViewProj;",
                  "uniform vec3 cameraPos;",
                  "uniform vec3 sunDir;",
                  "uniform vec3 sunColor;",
                  "uniform float steps;",
                  "uniform float density;",
                  "uniform float heightFalloff;",
                  "uniform float maxDistance;",
                  "uniform float strength;",
                  "uniform float time;",
                  "vec3 worldAt(vec2 uv, float d) {",
                  "  vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);",
                  "  vec4 world = invViewProj * clip;",
                  "  return world.xyz / max(abs(world.w), 0.0001);",
                  "}",
                  "void main(void) {",
                  "  vec3 base = texture2D(textureSampler, vUV).rgb;",
                  "  float d = texture2D(depthSampler, vUV).r;",
                  "  vec3 wp = worldAt(vUV, d);",
                  "  vec3 rd = normalize(wp - cameraPos);",
                  "  float sceneDist = min(length(wp - cameraPos), maxDistance);",
                  "  float stepLen = sceneDist / max(steps, 1.0);",
                  "  float jitter = fract(sin(dot(vUV, vec2(12.9898, 78.233)) + time) * 43758.5453);",
                  "  vec3 pos = cameraPos + rd * stepLen * jitter;",
                  "  float lit = 0.0;",
                  "  for (int i = 0; i < 64; i++) {",
                  "    if (float(i) >= steps) break;",
                  "    vec4 clip = viewProj * vec4(pos, 1.0);",
                  "    float w = max(abs(clip.w), 0.0001);",
                  "    vec2 suv = clip.xy / w * 0.5 + 0.5;",
                  "    if (suv.x > 0.001 && suv.x < 0.999 && suv.y > 0.001 && suv.y < 0.999) {",
                  "      float sampleZ = texture2D(depthSampler, suv).r * 2.0 - 1.0;",
                  "      float fragZ = clip.z / w;",
                  "      float visible = step(fragZ, sampleZ + 0.0025);",
                  "      float h = max(pos.y, 0.0);",
                  "      lit += density * exp(-h * heightFalloff) * stepLen * visible;",
                  "    }",
                  "    pos += rd * stepLen;",
                  "  }",
                  "  float cosT = max(dot(rd, normalize(-sunDir)), 0.0);",
                  "  float phase = 0.5 + 0.5 * pow(cosT, 6.0);",
                  "  vec3 fog = sunColor * lit * phase * strength;",
                  "  gl_FragColor = vec4(base + fog, 1.0);",
                  "}",
                ].join("\n");
              }
              volumetric = new BABYLON.PostProcess("volumetric", "volumetric",
                ["viewProj", "invViewProj", "cameraPos", "sunDir", "sunColor",
                  "steps", "density", "heightFalloff", "maxDistance", "strength", "time"],
                ["depthSampler"], 0.5, camera,
                BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
              volumetric.onApply = (effect) => {
                const view = camera.getViewMatrix();
                const proj = camera.getProjectionMatrix();
                const vp = view.multiply(proj);
                const inv = vp.clone().invert();
                effect.setTexture("depthSampler", depthRenderer.getDepthMap());
                effect.setMatrix("viewProj", vp);
                effect.setMatrix("invViewProj", inv);
                effect.setVector3("cameraPos", camera.globalPosition || camera.position);
                effect.setVector3("sunDir", new BABYLON.Vector3(-0.55, -1, 0.42).normalize());
                effect.setColor3("sunColor", new BABYLON.Color3(1, 0.84, 0.64));
                effect.setFloat("steps", q.volumetricSteps || 32);
                effect.setFloat("density", q.volumetricDensity || 0.024);
                effect.setFloat("heightFalloff", 0.12);
                effect.setFloat("maxDistance", q.volumetricDistance || 70);
                effect.setFloat("strength", q.volumetricStrength || 0.5);
                effect.setFloat("time", performance.now() / 1000);
              };

            }
          } catch (err) {
            warn("ray-marched volumetrics", err);
            volumetric = null;
          }
        }
        // Screen-space sun shafts (ultra): 12 taps along the line back to the
        // sun, only bright pixels contribute, so only sky and rim light streak.
        if (q.shafts > 0) {
          try {
            if (!BABYLON.Effect.ShadersStore.godraysFragmentShader) {
              BABYLON.Effect.ShadersStore.godraysFragmentShader =
                "precision highp float;\n" +
                "varying vec2 vUV;\n" +
                "uniform sampler2D textureSampler;\n" +
                "uniform vec2 sun;\n" +
                "uniform float strength;\n" +
                "void main(void) {\n" +
                "  vec3 base = texture2D(textureSampler, vUV).rgb;\n" +
                "  vec2 dir = vUV - sun;\n" +
                "  vec3 acc = vec3(0.0);\n" +
                "  float w = 1.0;\n" +
                "  float sum = 0.0;\n" +
                "  for (int i = 1; i <= 12; i++) {\n" +
                "    float t = float(i) / 12.0;\n" +
                "    vec3 c = texture2D(textureSampler, vUV - dir * t * 0.6).rgb;\n" +
                "    float l = max(0.0, dot(c, vec3(0.299, 0.587, 0.114)) - 0.72);\n" +
                "    acc += c * l * w;\n" +
                "    sum += w;\n" +
                "    w *= 0.92;\n" +
                "  }\n" +
                "  gl_FragColor = vec4(base + acc / max(sum, 1.0) * strength, 1.0);\n" +
                "}";
            }
            const shafts = new BABYLON.PostProcess("godrays", "godrays", ["sun", "strength"], null, 1,
              camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
            shafts.onApply = (effect) => {
              effect.setFloat2("sun", 0.5, 0.16);
              effect.setFloat("strength", q.shafts);
            };

          } catch (err) { /* no post-process support: keep rendering */ }
        }
        // Resolution resolve (RTX): the tier renders at 0.68 of native, which
        // reads soft. A clamped 5-tap unsharp pass restores edge contrast
        // without ringing, and unlike temporal accumulation it also works
        // while the camera is moving, which is when an FPS actually needs it.
        if (q.resolve > 0) {
          try {
            if (!BABYLON.Effect.ShadersStore.resolveFragmentShader) {
              BABYLON.Effect.ShadersStore.resolveFragmentShader =
                "precision highp float;\n" +
                "varying vec2 vUV;\n" +
                "uniform sampler2D textureSampler;\n" +
                "uniform vec2 texel;\n" +
                "uniform float strength;\n" +
                "void main(void) {\n" +
                "  vec3 c = texture2D(textureSampler, vUV).rgb;\n" +
                "  vec3 n = texture2D(textureSampler, vUV + vec2(0.0, texel.y)).rgb;\n" +
                "  vec3 s = texture2D(textureSampler, vUV - vec2(0.0, texel.y)).rgb;\n" +
                "  vec3 e = texture2D(textureSampler, vUV + vec2(texel.x, 0.0)).rgb;\n" +
                "  vec3 w = texture2D(textureSampler, vUV - vec2(texel.x, 0.0)).rgb;\n" +
                "  vec3 blur = (n + s + e + w) * 0.25;\n" +
                "  vec3 sharp = c + (c - blur) * strength;\n" +
                "  vec3 lo = min(min(n, s), min(min(e, w), c));\n" +
                "  vec3 hi = max(max(n, s), max(max(e, w), c));\n" +
                "  gl_FragColor = vec4(clamp(sharp, lo, hi), 1.0);\n" +
                "}";
            }
            resolvePost = new BABYLON.PostProcess("resolve", "resolve", ["texel", "strength"], null, 1,
              camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
            resolvePost.onApply = (effect) => {
              effect.setFloat2("texel",
                1 / Math.max(1, engine.getRenderWidth()),
                1 / Math.max(1, engine.getRenderHeight()));
              effect.setFloat("strength", resolveStrength);
            };

          } catch (err) {
            warn("resolution resolve", err);
            resolvePost = null;
          }
        }
        // Colourblind correction (Settings, any profile): simulate what the
        // chosen deficiency would lose, then add that difference back shifted
        // into the channels it can still see.
        if (cbLook) {
          try {
            if (!BABYLON.Effect.ShadersStore.daltonizeFragmentShader) {
              BABYLON.Effect.ShadersStore.daltonizeFragmentShader =
                "precision highp float;\n" +
                "varying vec2 vUV;\n" +
                "uniform sampler2D textureSampler;\n" +
                "uniform vec3 m0;\n" +
                "uniform vec3 m1;\n" +
                "uniform vec3 m2;\n" +
                "uniform vec3 shift;\n" +
                "uniform float strength;\n" +
                "void main(void) {\n" +
                "  vec3 c = texture2D(textureSampler, vUV).rgb;\n" +
                "  vec3 sim = vec3(dot(m0, c), dot(m1, c), dot(m2, c));\n" +
                "  vec3 err = (c - sim) * shift;\n" +
                "  gl_FragColor = vec4(clamp(c + err * strength, 0.0, 1.0), 1.0);\n" +
                "}";
            }
            daltonizePost = new BABYLON.PostProcess("daltonize", "daltonize",
              ["m0", "m1", "m2", "shift", "strength"], null, 1,
              camera, BABYLON.Texture.BILINEAR_SAMPLINGMODE, engine, false);
            daltonizePost.onApply = (effect) => {
              if (!cbLook) { effect.setFloat("strength", 0); return; }
              effect.setVector3("m0", cbLook.m[0]);
              effect.setVector3("m1", cbLook.m[1]);
              effect.setVector3("m2", cbLook.m[2]);
              effect.setVector3("shift", cbLook.shift);
              effect.setFloat("strength", 0.85);
            };

          } catch (err) {
            warn("colourblind correction", err);
            daltonizePost = null;
          }
        }
        // Camera motion blur only: object-based smears the bots.
        if (q.motionBlur > 0 && pipeline.motionBlur) {
          pipeline.motionBlurEnabled = true;
          pipeline.motionBlur.motionStrength = q.motionBlur;
          pipeline.motionBlur.motionBlurSamples = 16;
          pipeline.motionBlur.isObjectBased = false;
        }
        if (q.dof && pipeline.depthOfField) {
          // Depth of field is a looking-down-the-sights effect, not a permanent
          // blur: it only comes on while aiming.
          pipeline.depthOfFieldEnabled = false;
          pipeline.depthOfField.focalLength = 55;
          pipeline.depthOfField.fStop = 4.5;
          pipeline.depthOfField.lensSize = 25;
          pipeline.depthOfField.focusDistance = 7000;
        }
      } catch (err) {
        warn("post pipeline", err);
        pipeline = null;
      }

      if (q.ssao && BABYLON.SSAO2RenderingPipeline) {
        try {
          const ratio = q.ssaoRatio || 0.5;
          ssao = new BABYLON.SSAO2RenderingPipeline("qualitySSAO", scene, { ssaoRatio: ratio, blurRatio: 1 }, cameras, false);
          ssao.radius = 1.1;
          ssao.totalStrength = q.ssaoStrength || 0.9;
          ssao.base = 0.32;
          ssao.samples = q.ssaoSamples || 12;
          ssao.expensiveBlur = (q.ssaoSamples || 0) >= 32;
          ssao.minZAspect = 0.2;
        } catch (err) {
          warn("SSAO", err);
          ssao = null;
        }
      }

      if (q.ssr && BABYLON.SSRRenderingPipeline && (engine.webGLVersion || 0) >= 2) {
        try {
          ssr = new BABYLON.SSRRenderingPipeline("qualitySSR", scene, cameras, false);
          ssr.strength = q.ssrStrength || 0.6;
          ssr.maxDistance = q.ssrDistance || 70;
          ssr.roughnessFactor = q.ssrRoughness || 0.35;
          ssr.reflectivityThreshold = q.ssrThreshold || 0.08;
          ssr.blurDispersionStrength = name === "rtx" ? 0.04 : (name === "ultra" ? 0.03 : 0.02);
          if ("enableAutomaticThicknessComputation" in ssr) ssr.enableAutomaticThicknessComputation = true;
        } catch (err) {
          warn("SSR", err);
          ssr = null;
        }
      }
    }

    // ---- apply ------------------------------------------------------------
    function apply(next, shedBy) {
      if (next && PROFILES[next]) name = allowed(next);
      if (shedBy) shed++;
      disposePipelines();
      // The probe is baked per profile's resolution: rebuild it on a change,
      // and drop it entirely for a profile that wants no baked fill.
      if (useEnv && p().probe) {
        // Rebuild when the requested cube resolution changes (Balanced 128 →
        // Ultra 512 → RTX 1024); the old probe was already disposed above.
        if ((!probe || probeSize !== p().probe) && bakedMeshes) bake();
      } else if (probe) {
        probe.dispose();
        probe = null;
        probeSize = 0;
        scene.environmentTexture = null;
      }
      buildPost();
      applyGrade();
      applyShadows();
      applyEnv();
      applyAnisotropy();
      applyGlow();
      applyDust();
      if (typeof opts.onProfile === "function") {
        try { opts.onProfile(name); } catch (err) { warn("profile callback", err); }
      }
      scale = Math.max(p().minScale, Math.min(p().maxScale, p().scale));
      applyScale();
      return name;
    }

    // ---- adaptive shedding ------------------------------------------------
    // Something in this pipeline is too expensive on this machine. Drop the
    // most costly thing first, then the next, then fall to the low profile.
    function dropOne() {
      try {
        if (volumetric) { volumetric.dispose(); volumetric = null; shed++; return true; }
        if (resolvePost) { resolvePost.dispose(); resolvePost = null; shed++; return true; }
        if (glow) { glow.dispose(); glow = null; shed++; return true; }
        if (dust) { stopDust(); shed++; return true; }
        if (ssr) { ssr.dispose(); ssr = null; shed++; return true; }
        if (ssao) { ssao.dispose(); ssao = null; shed++; return true; }
        if (daltonizePost) { daltonizePost.dispose(); daltonizePost = null; shed++; return true; }
        if (pipeline && (pipeline.grainEnabled || pipeline.chromaticAberrationEnabled)) {
          pipeline.grainEnabled = false;
          pipeline.chromaticAberrationEnabled = false;
          shed++;
          return true;
        }
      } catch (err) {
        warn("shedding", err);
      }
      if (name !== "low") { apply("low", true); return true; }
      return false;
    }

    function adapt(dt) {
      frames++;
      clock += dt;
      // A 0.75 s window responds quickly without chasing a single hitch.
      if (clock < 0.75) return;
      const now = frames / clock;
      fps = fps ? fps + (now - fps) * 0.5 : now;
      frames = 0;
      clock = 0;
      const q = p();
      // Pixels are the cheapest thing to give back, so try that first.
      if (fps < 44 && scale < q.maxScale) {
        scale = Math.min(q.maxScale, scale + 0.05);
        applyScale();
      } else if (fps > 58 && scale > q.minScale) {
        scale = Math.max(q.minScale, scale - 0.03);
        applyScale();
      }
      // Consistent frame pacing matters more than the average: three bad
      // seconds in a row and an effect goes.
      // Four consecutive bad windows before an effect is removed: hysteresis
      // stops one compile stutter or a single alt-tab from shedding the look.
      if (fps < 32) slow++;
      else slow = Math.max(0, slow - 1);
      if (slow >= 4) {
        slow = 0;
        dropOne();
      }
    }

    function aim(on) {
      aiming = !!on;
      if (!pipeline || !pipeline.depthOfField || !p().dof) return;
      try {
        pipeline.depthOfFieldEnabled = aiming;
        if (aiming) pipeline.depthOfField.focusDistance = 5200;
      } catch (err) {
        warn("depth of field", err);
      }
    }

    function state() {
      return {
        profile: name,
        label: p().label,
        post: !p().noPost,
        scale: +scale.toFixed(2),
        fps: Math.round(fps),
        shed,
        env: useEnv ? p().env : 0,
        probe: !!probe,
        ssao: !!ssao,
        ssr: !!ssr,
        volumetric: !!volumetric,
        resolve: !!resolvePost,
        colourblind: cbLook ? (overrides.colourblind || null) : null,
        glow: !!glow,
        dust: !!dust,
        rtx: name === "rtx",
        rtxSupported: rtxSupported(),
        dof: !!(pipeline && pipeline.depthOfFieldEnabled),
      };
    }

    apply(name);

    return {
      bake,
      apply: (next) => apply(next),
      cycle: () => {
        const i = ORDER.indexOf(name);
        return apply(ORDER[(i + 1) % ORDER.length]);
      },
      set: (next) => apply(next),
      setOptions: (o) => {
        overrides = Object.assign({}, overrides, o || {});
        apply(name);
        return state();
      },
      // Live graphics controls from Settings: moving a uniform is free, so a
      // slider drag does not rebuild the chain. Only creating a missing pass
      // costs a rebuild.
      setLook: (o) => {
        const args = o || {};
        let rebuild = false;
        if (args.sharpness !== undefined) {
          // The setting adds sharpening on top of whatever the tier already
          // does: 0 leaves a tier that has no resolve untouched, and keeps the
          // tuned resolve RTX renders at 68% scale.
          const pct = Math.max(0, Math.min(100, Number(args.sharpness) || 0));
          const amt = Math.min(1, (p().resolve || 0) + (pct / 100) * 0.6);
          overrides.resolve = amt;
          resolveStrength = amt;
          if (pipeline && amt > 0 && !resolvePost) rebuild = true;
        }
        if (args.colourblind !== undefined) {
          overrides.colourblind = String(args.colourblind);
          cbLook = cbRows(overrides.colourblind);
          if (pipeline && cbLook && !daltonizePost) rebuild = true;
        }
        if (rebuild) apply(name);
        return state();
      },
      aim,
      update: adapt,
      label: () => p().label,
      rtxSupported,
      state,
    };
  }

  window.createQuality = create;
  window.QUALITY_PROFILES = PROFILES;
  window.QUALITY_ORDER = ORDER;
  window.detectQuality = detect;
})();
