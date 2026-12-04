// Cinematic rendering, in three profiles.
//
// The look is a tuned pipeline, not every effect switched on: one tone-mapped
// HDR chain (bloom, grade, grain, vignette, sharpen, FXAA), SSAO for contact
// shadows and creases, an optional screen-space reflection pass, a baked
// reflection probe that gives the PBR materials image-based fill (the cheap
// stand-in for global illumination), and dynamic resolution that trades pixels
// for frame rate when the GPU is struggling.
//
// Profiles are data, so the same assets serve a laptop and a desktop:
//   low       baked-fill only, no AO/reflections, resolution floor
//   balanced  AO + probe fill + bloom/grain/grade (the default)
//   ultra     higher-res AO, screen-space reflections, supersampled where it fits
//
// Two ways to choose: ?quality=low|balanced|ultra, or press G in game.
// Classic script: uses the global BABYLON build and exposes window.createQuality.
(() => {
  "use strict";

  const ORDER = ["low", "balanced", "ultra"];

  // scale/minScale/maxScale are Babylon hardware scaling levels: 1 renders at
  // native size, above 1 renders fewer pixels, below 1 supersamples.
  const PROFILES = {
    low: {
      label: "LOW",
      scale: 1.3, minScale: 1.15, maxScale: 1.9,
      env: 0, probe: 0,
      ssao: false, ssr: false, dof: false, motionBlur: 0, heat: 0, shafts: 0,
      shadowQuality: 0, darkness: 0.42, bias: 0.0016, normalBias: 0.03,
      bloom: { weight: 0.2, threshold: 0.88, kernel: 32 },
      grain: 0, chromatic: 0, sharpen: 0.06, vignette: 1.1,
      exposure: 1.05, contrast: 1.04, saturation: 4, grade: false,
    },
    balanced: {
      label: "BALANCED",
      scale: 1, minScale: 0.88, maxScale: 1.5,
      env: 0.32, probe: 128,
      ssao: true, ssr: false, dof: true, motionBlur: 0.32, heat: 0, shafts: 0,
      shadowQuality: 1, darkness: 0.35, bias: 0.0009, normalBias: 0.02,
      bloom: { weight: 0.34, threshold: 0.78, kernel: 48 },
      grain: 0.045, chromatic: 8, sharpen: 0.12, vignette: 1.35,
      exposure: 1.08, contrast: 1.08, saturation: 7, grade: true,
    },
    ultra: {
      label: "ULTRA",
      scale: 0.85, minScale: 0.8, maxScale: 1.25,
      env: 0.5, probe: 256,
      ssao: true, ssr: true, dof: true, motionBlur: 0.6, heat: 0.7, shafts: 0.3,
      shadowQuality: 2, darkness: 0.32, bias: 0.0007, normalBias: 0.015,
      bloom: { weight: 0.42, threshold: 0.72, kernel: 64 },
      grain: 0.06, chromatic: 14, sharpen: 0.18, vignette: 1.45,
      exposure: 1.1, contrast: 1.1, saturation: 10, grade: true,
    },
  };

  // What the machine can plausibly hold. Conservative on purpose: it is easier
  // to press G than to explain a slideshow, and adaptive shedding covers the
  // cases the guess gets wrong.
  function detect() {
    if (typeof navigator === "undefined") return "balanced";
    const ua = navigator.userAgent || "";
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return "low";
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    if (cores <= 4 || mem <= 4) return "low";
    return "balanced";
  }

  function requested() {
    const m = /[?&]quality=(low|balanced|ultra|auto)/i.exec((typeof location !== "undefined" && location.search) || "");
    if (!m) return null;
    return m[1].toLowerCase() === "auto" ? detect() : m[1].toLowerCase();
  }

  function create(scene, camera, opts) {
    const engine = opts.engine || scene.getEngine();
    const shadows = opts.shadows || null;
    // The Namaqualand map ships a real HDR environment, so it takes the camera
    // effects and the resolution ladder only: `env: false` leaves its lighting,
    // its materials and its reflection source exactly as they were.
    const useEnv = opts.env !== false;
    const cameras = camera ? [camera] : scene.activeCameras || [];

    let name = requested() || (PROFILES[opts.defaultProfile] ? opts.defaultProfile : detect());
    let pipeline = null;
    let ssao = null;
    let ssr = null;
    let probe = null;
    let scale = PROFILES[name].scale;
    let fps = 0;
    let frames = 0;
    let clock = 0;
    let slow = 0;
    let shed = 0;
    let aiming = false;
    let graded = null;
    let bakedMeshes = null;

    const p = () => PROFILES[name];

    // Render against the display's real pixels, capped at 1.5x CSS. Ignoring
    // devicePixelRatio entirely made a 125-150% Windows display look soft, and
    // letting dynamic resolution go past native made it look pixelated now that
    // the post chain (and its FXAA/sharpen) is opt-in.
    const dpr = Math.min(1.5, Math.max(1, (typeof devicePixelRatio === "number" && devicePixelRatio) || 1));
    function applyScale() {
      const logical = Math.min(1, scale);
      try { engine.setHardwareScalingLevel(logical / dpr); } catch (err) { /* engine gone */ }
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
      } catch (err) {
        warn("shadow tuning", err);
      }
    }

    // ---- post chain -------------------------------------------------------
    function disposePipelines() {
      try { if (ssr) ssr.dispose(); } catch (err) { /* already gone */ }
      try { if (ssao) ssao.dispose(); } catch (err) { /* already gone */ }
      try { if (pipeline) pipeline.dispose(); } catch (err) { /* already gone */ }
      ssr = null;
      ssao = null;
      pipeline = null;
    }

    // Settings overrides sit on top of the profile, so a player can keep ULTRA
    // shadows but turn off heat haze and shafts.
    let overrides = {};

    function buildPost() {
      const q = Object.assign({}, p(), overrides);
      // ?post=0 is the escape hatch for a machine where the chain cannot run.
      // The chain itself is on by default: the black screen was the sharpen
      // pass, not the pipeline.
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
            pipeline.addPostProcess(heat);
          } catch (err) { /* no post-process support: keep rendering */ }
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
            pipeline.addPostProcess(shafts);
          } catch (err) { /* no post-process support: keep rendering */ }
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
          const ratio = name === "ultra" ? 0.75 : 0.5;
          ssao = new BABYLON.SSAO2RenderingPipeline("qualitySSAO", scene, { ssaoRatio: ratio, blurRatio: 1 }, cameras, false);
          ssao.radius = 1.1;
          ssao.totalStrength = name === "ultra" ? 1.15 : 0.9;
          ssao.base = 0.32;
          ssao.samples = name === "ultra" ? 24 : 12;
          ssao.expensiveBlur = name === "ultra";
          ssao.minZAspect = 0.2;
        } catch (err) {
          warn("SSAO", err);
          ssao = null;
        }
      }

      if (q.ssr && BABYLON.SSRRenderingPipeline && (engine.webGLVersion || 0) >= 2) {
        try {
          ssr = new BABYLON.SSRRenderingPipeline("qualitySSR", scene, cameras, false);
          ssr.strength = 0.6;
          ssr.maxDistance = 70;
          ssr.roughnessFactor = 0.35;
          ssr.reflectivityThreshold = 0.08;
          ssr.blurDispersionStrength = 0.02;
          if ("enableAutomaticThicknessComputation" in ssr) ssr.enableAutomaticThicknessComputation = true;
        } catch (err) {
          warn("SSR", err);
          ssr = null;
        }
      }
    }

    // ---- apply ------------------------------------------------------------
    function apply(next, shedBy) {
      if (next && PROFILES[next]) name = next;
      if (shedBy) shed++;
      disposePipelines();
      // The probe is baked per profile's resolution: rebuild it on a change,
      // and drop it entirely for a profile that wants no baked fill.
      if (useEnv && p().probe) {
        if (!probe && bakedMeshes) bake();
      } else if (probe) {
        probe.dispose();
        probe = null;
        scene.environmentTexture = null;
      }
      buildPost();
      applyGrade();
      applyShadows();
      applyEnv();
      scale = Math.max(p().minScale, Math.min(p().maxScale, p().scale));
      applyScale();
      return name;
    }

    // ---- adaptive shedding ------------------------------------------------
    // Something in this pipeline is too expensive on this machine. Drop the
    // most costly thing first, then the next, then fall to the low profile.
    function dropOne() {
      try {
        if (ssr) { ssr.dispose(); ssr = null; shed++; return true; }
        if (ssao) { ssao.dispose(); ssao = null; shed++; return true; }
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
      if (clock < 1) return;
      const now = frames / clock;
      fps = fps ? fps + (now - fps) * 0.5 : now;
      frames = 0;
      clock = 0;
      const q = p();
      // Pixels are the cheapest thing to give back, so try that first.
      if (fps < 46 && scale < q.maxScale) {
        scale = Math.min(q.maxScale, scale + 0.06);
        applyScale();
      } else if (fps > 58 && scale > q.minScale) {
        scale = Math.max(q.minScale, scale - 0.03);
        applyScale();
      }
      // Consistent frame pacing matters more than the average: three bad
      // seconds in a row and an effect goes.
      if (fps < 34) slow++;
      else slow = Math.max(0, slow - 1);
      if (slow >= 3) {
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
        scale: +scale.toFixed(2),
        fps: Math.round(fps),
        shed,
        env: useEnv ? p().env : 0,
        probe: !!probe,
        ssao: !!ssao,
        ssr: !!ssr,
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
      aim,
      update: adapt,
      label: () => p().label,
      state,
    };
  }

  window.createQuality = create;
  window.QUALITY_PROFILES = PROFILES;
  window.QUALITY_ORDER = ORDER;
  window.detectQuality = detect;
})();
