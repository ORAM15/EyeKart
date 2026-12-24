/* EyeKart shared Three.js loader (free ThreeUI-style build, 2026-11-30).
 *
 * Tiny helper shared by the Atelier Shelf and the hero film. It loads the
 * vendored Three.js r128 build and its GLTFLoader on demand (script tags,
 * only when they are not already present) and returns a Promise for
 * window.THREE. It also loads the repo's procedural environment-map helper
 * (assets/js/eyekart-envmap.js) when it is not already present: the
 * catalog GLBs use high-metalness frame materials, and without an
 * environment map the metal has nothing to reflect and renders near-black.
 *
 * No OrbitControls is loaded anywhere. No ThreeUI Pro code is used — the
 * shelf and the film are built from scratch on the vendored Three.js.
 * No network fetch leaves the repo: every script and model is local.
 */
(function (global) {
  'use strict';

  var THREE_URL = '/assets/vendor/three.min.js';
  var LOADER_URL = '/assets/vendor/GLTFLoader.js';
  var ENVMAP_URL = '/assets/js/eyekart-envmap.js';

  var pending = null;
  var corePending = null;

  function loadScript(src) {
    return new Promise(function (resolve) {
      var existing = null;
      try {
        existing = document.querySelector('script[src="' + src + '"]');
      } catch (e) {
        existing = null;
      }
      if (existing) {
        if (existing.getAttribute('data-eyekart-loaded') === '1') {
          resolve(true);
          return;
        }
        existing.addEventListener('load', function () { resolve(true); });
        existing.addEventListener('error', function () { resolve(false); });
        return;
      }
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () {
        s.setAttribute('data-eyekart-loaded', '1');
        resolve(true);
      };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }

  function loadCore() {
    if (global.THREE) return Promise.resolve(global.THREE);
    if (!corePending) corePending = loadScript(THREE_URL).then(function () { return global.THREE || null; });
    return corePending;
  }

  // Load THREE, then GLTFLoader, then the env-map helper. Resolves to
  // window.THREE, or null when anything required failed to load. The
  // promise is cached, so the shelf and the sections share one load.
  function load() {
    if (pending) return pending;
    var filmState = document.documentElement.dataset.ekFilm;
    var opening = filmState === 'loading' || filmState === 'playing';
    var ready = opening ? new Promise(function (resolve) {
      global.addEventListener('eyekart:opening-finished', resolve, { once: true });
    }) : Promise.resolve();
    // Avoid compiling two offscreen renderers on the preview home page while
    // the visitor is trying to open the catalog. Other pages (including VTO)
    // and browsers without IntersectionObserver retain the normal loader.
    if (document.documentElement.dataset.spexlensBrowse !== undefined &&
        document.getElementById('spexlens-aurora-root') && global.IntersectionObserver) {
      ready = ready.then(function () {
        var stages = document.querySelectorAll('[data-ek-shelf-stage], [data-ek-3d]');
        if (!stages.length) return;
        return new Promise(function (resolve) {
          var observer = new IntersectionObserver(function (entries) {
            if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
            observer.disconnect();
            resolve();
          }, { rootMargin: '80px 0px' });
          stages.forEach(function (stage) { observer.observe(stage); });
        });
      });
    }
    pending = ready.then(loadSceneScripts);
    return pending;
  }

  function loadSceneScripts() {
    return new Promise(function (resolve) {
      function finish() {
        var T = global.THREE;
        resolve(T && T.GLTFLoader ? T : null);
      }
      function loadEnv() {
        if (global.EyeKartEnvMap) {
          finish();
          return;
        }
        loadScript(ENVMAP_URL).then(finish);
      }
      if (global.THREE && global.THREE.GLTFLoader) {
        loadEnv();
        return;
      }
      loadCore().then(function (THREE) {
        if (!THREE) {
          finish();
          return;
        }
        loadScript(LOADER_URL).then(loadEnv);
      });
    });
  }

  // Load one GLB. Resolves to the loaded scene, or null on any failure
  // (missing file, parse error, no loader). Callers show their fallback.
  function loadGlb(url) {
    return new Promise(function (resolve) {
      var THREE = global.THREE;
      if (!THREE || !THREE.GLTFLoader) {
        resolve(null);
        return;
      }
      var loader = new THREE.GLTFLoader();
      try {
        loader.load(
          url,
          function (gltf) { resolve(gltf && gltf.scene ? gltf.scene : null); },
          undefined,
          function () { resolve(null); }
        );
      } catch (e) {
        resolve(null);
      }
    });
  }

  // Give the scene an environment map when the helper is available, so
  // metallic frame materials have reflections. Returns true when applied.
  function applyEnvironment(renderer, scene) {
    try {
      if (global.EyeKartEnvMap && global.EyeKartEnvMap.applyTo) {
        return !!global.EyeKartEnvMap.applyTo(renderer, scene);
      }
    } catch (e) {
      /* no environment map — plain lights only */
    }
    return false;
  }

  // Centre a loaded model on the origin and work out how far the camera
  // must sit to frame it. Returns { size, radius, distance } or null when
  // the object has no geometry. `margin` (default 1.12) leaves room for
  // the longest diagonal while the frame turns.
  function frameObject(object, camera, fovDeg, margin) {
    var THREE = global.THREE;
    if (!THREE || !object || !camera) return null;
    var box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return null;
    var size = box.getSize(new THREE.Vector3());
    var center = box.getCenter(new THREE.Vector3());
    object.position.sub(center);
    var radius = size.length() / 2;
    if (!(radius > 0)) return null;
    var halfFov = THREE.MathUtils.degToRad(fovDeg || 45) / 2;
    var distance = (radius / Math.tan(halfFov)) * (margin || 1.12);
    return { size: size, radius: radius, distance: distance };
  }

  // Re-tint every mesh material named "FrameMaterial" in a loaded GLB —
  // the same convention the 3D studio uses for finish colours. Returns
  // how many meshes were re-tinted. Lenses, pads and accents are untouched.
  // Pale-tint treatment (RC2): the metallic FrameMaterials (metalness 0.9)
  // reflect the bright white envmap, so a pale tint renders as a white
  // mirror on a light stage. When the applied tint is pale (relative
  // luminance above 0.45), lower envMapIntensity and raise roughness on
  // the re-tinted materials so the diffuse tint colour shows instead.
  // Dark tints are untouched, and the change is theme-independent — it
  // only keys off the tint itself. Also used by the opening film, whose
  // pale finishes sit on black and keep reading there.
  function tintFrameMaterials(object, hex) {
    var count = 0;
    if (!object || !object.traverse) return count;
    var pale = false;
    try {
      var r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
      var lin = function (c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      pale = (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)) > 0.45;
    } catch (e) { pale = false; }
    object.traverse(function (child) {
      if (child.isMesh && child.material && child.material.name === 'FrameMaterial' && child.material.color) {
        try {
          child.material.color.setHex(hex);
          if (pale) {
            if (typeof child.material.envMapIntensity === 'number') child.material.envMapIntensity = 0.6;
            if (typeof child.material.roughness === 'number') child.material.roughness = 0.4;
          }
          count++;
        } catch (e) {
          /* keep the other meshes */
        }
      }
    });
    return count;
  }

  // GO01 frame-contrast (Oram 2026-12-07 — this OVERRIDES the earlier
  // GO01 "never recolor the eyewear" constraint, on his direct instruction):
  // the rendered frame is the OPPOSITE of its stage — BLACK on the dark
  // theme's warm ivory stage (#EAE5DC), WHITE on the light theme's dark
  // slate stage (#273442) — so it always reads against its container.
  // TRADE-OFF, stated plainly: while this is in effect the frames show
  // black/white by theme instead of their real gold / titanium / acetate
  // finish colours. Revert by deleting the applyContrastTint call sites
  // and restoring the catalog-tint calls (git revert of this commit).
  //
  // A plain tint is NOT enough (measured 2026-12-07: hero EK-902 tinted
  // #202224 still rendered at ink luminance 0.88 on BOTH stages — see
  // ~/workspace/eyekart-tests/go01-display/followup/frame-contrast/
  // DIAGNOSIS.md). The GLB FrameMaterials are metallic (metalness 0.9)
  // and enhanceFrameMaterials gives them a strong env reflection, so the
  // diffuse tint barely shows — the frame is a mirror of the bright
  // envmap. applyContrastTint therefore ALSO flattens the metal
  // (metalness 0, roughness 0.55, envMapIntensity 0.25) so the diffuse
  // colour shows instead of the envmap mirror. Lenses, pads and accents
  // are untouched. Call AFTER enhanceFrameMaterials — enhance runs after
  // the load-time tint and would otherwise re-raise the env reflection
  // on dark frames and undo the matte pass.
  function contrastTintHex() {
    var dark = false;
    try { dark = document.documentElement.classList.contains('dark'); } catch (e) { dark = false; }
    return dark ? 0x000000 : 0xFFFFFF;
  }

  function applyContrastTint(object) {
    var hex = contrastTintHex();
    var count = tintFrameMaterials(object, hex);
    if (!object || !object.traverse) return { hex: hex, count: count };
    object.traverse(function (child) {
      if (child.isMesh && child.material && child.material.name === 'FrameMaterial') {
        try {
          if (typeof child.material.metalness === 'number') child.material.metalness = 0;
          if (typeof child.material.roughness === 'number') child.material.roughness = 0.55;
          if (typeof child.material.envMapIntensity === 'number') child.material.envMapIntensity = 0.25;
        } catch (e) {
          /* keep the other meshes */
        }
      }
    });
    return { hex: hex, count: count };
  }

  // Catalog model URLs are stored relative ("assets/models/ek902.glb").
  // Make them absolute so they resolve from any page the router serves.
  function resolveAssetUrl(url) {
    if (!url) return url;
    if (url.charAt(0) === '/') return url;
    return '/' + url;
  }

  // FRM-1: per-material presentation treatment for a loaded GLB.
  // The five baked materials (see docs/enterprise/FRM-1-MODEL-ACCURACY.md)
  // need different handling to read as real materials instead of flat
  // wireframe-thin lines:
  //  - FrameMaterial: metal frames (metalness >= 0.5) get a strong env
  //    reflection (envMapIntensity 1.15, roughness capped at 0.3) so the
  //    metal reads as metal, not near-black; acetate frames (metalness
  //    < 0.5) get a moderate env reflection (0.75) so the solid colour
  //    shows. A PALE frame (relative luminance above 0.45, same cut as
  //    tintFrameMaterials) is left alone — raising its env reflection
  //    would turn it into a white mirror on a light stage (RC2).
  //  - LensMaterial: genuinely glassy — transparent, low roughness,
  //    strong env reflection, no depth write (so the far rim does not
  //    get occluded by the near lens).
  //  - AccentMaterial / PadMaterial: modest env reflections.
  // Colours are never changed here; tinting stays in tintFrameMaterials.
  // Returns counts per material class. Safe on the jsdom stubs used by
  // the ghosting suite (every property access is type-guarded).
  function _paleColour(color) {
    try {
      var lin = function (c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      return (0.2126 * lin(color.r) + 0.7152 * lin(color.g) + 0.0722 * lin(color.b)) > 0.45;
    } catch (e) {
      return false;
    }
  }
  function enhanceFrameMaterials(object, isDark) {
    var counts = { frame: 0, lens: 0, accent: 0, pad: 0 };
    if (!object || !object.traverse) return counts;
    object.traverse(function (child) {
      if (!child.isMesh || !child.material) return;
      var m = child.material;
      try {
        if (m.name === 'FrameMaterial') {
          if (m.color && !_paleColour(m.color)) {
            if (typeof m.metalness === 'number' && m.metalness >= 0.5) {
              if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.15;
              if (typeof m.roughness === 'number' && m.roughness > 0.3) m.roughness = 0.3;
            } else if (typeof m.envMapIntensity === 'number') {
              m.envMapIntensity = 0.75;
            }
          }
          counts.frame++;
        } else if (m.name === 'LensMaterial') {
          m.transparent = true;
          if (typeof m.opacity === 'number') m.opacity = isDark ? 0.30 : 0.34;
          if (typeof m.roughness === 'number') m.roughness = 0.05;
          if (typeof m.metalness === 'number') m.metalness = 0;
          if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.6;
          m.depthWrite = false;
          m.needsUpdate = true;
          counts.lens++;
        } else if (m.name === 'AccentMaterial') {
          if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.2;
          counts.accent++;
        } else if (m.name === 'PadMaterial') {
          if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 0.8;
          counts.pad++;
        }
      } catch (e) {
        /* keep the other meshes */
      }
    });
    return counts;
  }

  // FRM-1: renderer output setup shared by the section/shelf engines.
  // sRGB output + ACES filmic tone mapping give the metal/acetate/lens
  // materials a photographic read instead of a flat shaded one.
  // GO01 (2026-12-07): the shadow map stays DISABLED — the contact
  // shadows it served are removed (they read as a dark blob under every
  // frame). All guarded — the jsdom stub renderer in the ghosting suite
  // has none of these properties and must keep working.
  function configureRenderer(renderer, isDark) {
    if (!renderer) return false;
    try {
      var THREE = global.THREE;
      if (THREE && typeof THREE.sRGBEncoding !== 'undefined') renderer.outputEncoding = THREE.sRGBEncoding;
      if (THREE && typeof THREE.ACESFilmicToneMapping !== 'undefined') {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = isDark ? 1.05 : 1.1;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  // GO01 (2026-12-07): contact shadow REMOVED (was FRM-1: a soft shadow
  // under the frame on a ShadowMaterial plane). The plane read as a dark
  // blob on the solid display stages, so the depth cue is gone entirely:
  // this is now a no-op returning null, kept only so existing callers /
  // the shared-helper export shape do not break. Do not re-add a shadow
  // plane without a rendered check proving it reads as a shadow, not a
  // blob. Ghosting corrections (clearRect etc.) are untouched.
  function addContactShadow(THREE, scene, size, isDark) {
    return null;
  }

  // GO01 (2026-12-07): shadow wiring REMOVED with the contact shadow
  // (was FRM-1: key light castShadow + model meshes castShadow). No-op
  // returning false, kept for export-shape stability. Lighting, rotation,
  // drag and camera code are untouched.
  function prepareShadows(keyLight, model, radius) {
    return false;
  }

  global.EyeKartThree = {
    load: load,
    loadCore: loadCore,
    loadGlb: loadGlb,
    applyEnvironment: applyEnvironment,
    frameObject: frameObject,
    tintFrameMaterials: tintFrameMaterials,
    contrastTintHex: contrastTintHex,
    applyContrastTint: applyContrastTint,
    enhanceFrameMaterials: enhanceFrameMaterials,
    configureRenderer: configureRenderer,
    addContactShadow: addContactShadow,
    prepareShadows: prepareShadows,
    resolveAssetUrl: resolveAssetUrl
  };
})(typeof window !== 'undefined' ? window : this);
