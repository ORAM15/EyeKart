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
  // promise is cached, so the shelf and the film share one load.
  function load() {
    if (pending) return pending;
    var filmState = document.documentElement.dataset.ekFilm;
    var opening = filmState === 'loading' || filmState === 'playing';
    var ready = opening ? new Promise(function (resolve) {
      global.addEventListener('eyekart:opening-finished', resolve, { once: true });
    }) : Promise.resolve();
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
  // materials a photographic read instead of a flat shaded one; the
  // shadow map is enabled here so the contact shadow (below) has a map
  // to render into. All guarded — the jsdom stub renderer in the
  // ghosting suite has none of these properties and must keep working.
  function configureRenderer(renderer, isDark) {
    if (!renderer) return false;
    try {
      var THREE = global.THREE;
      if (THREE && typeof THREE.sRGBEncoding !== 'undefined') renderer.outputEncoding = THREE.sRGBEncoding;
      if (THREE && typeof THREE.ACESFilmicToneMapping !== 'undefined') {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = isDark ? 1.05 : 1.1;
      }
      if (renderer.shadowMap) {
        renderer.shadowMap.enabled = true;
        if (THREE && typeof THREE.PCFSoftShadowMap !== 'undefined') renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  // FRM-1: depth cue — a soft contact shadow under the frame, on a
  // ShadowMaterial plane (transparent except where the frame's shadow
  // falls). Gives the floating frame a ground to sit on in both themes.
  // Returns the plane, or null when shadows are unavailable.
  function addContactShadow(THREE, scene, size, isDark) {
    try {
      if (!THREE || !THREE.ShadowMaterial || !THREE.PlaneGeometry || !scene || !size) return null;
      var w = Math.max(size.x, size.z) * 1.6;
      var plane = new THREE.Mesh(
        new THREE.PlaneGeometry(w, w),
        new THREE.ShadowMaterial({ opacity: isDark ? 0.22 : 0.16 })
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = -size.y * 0.55;
      plane.receiveShadow = true;
      scene.add(plane);
      return plane;
    } catch (e) {
      return null;
    }
  }

  // FRM-1: wire the key light + model meshes for the contact shadow.
  // Opaque frame/accent/temple meshes cast; lenses and nose pads do not
  // (a transparent lens shadow reads as a grey blob). Returns false
  // when the light has no shadow camera (jsdom stub) — the caller then
  // simply has no shadow, never an exception.
  function prepareShadows(keyLight, model, radius) {
    try {
      if (!keyLight || !keyLight.shadow) return false;
      keyLight.castShadow = true;
      if (keyLight.shadow.mapSize && keyLight.shadow.mapSize.set) keyLight.shadow.mapSize.set(512, 512);
      var c = keyLight.shadow.camera;
      if (c) {
        c.left = -radius * 1.3;
        c.right = radius * 1.3;
        c.top = radius * 1.3;
        c.bottom = -radius * 1.3;
        c.near = 0.5;
        c.far = 30;
        if (c.updateProjectionMatrix) c.updateProjectionMatrix();
      }
      if (model && model.traverse) {
        model.traverse(function (child) {
          if (child.isMesh && child.material && child.material.name !== 'LensMaterial' && child.material.name !== 'PadMaterial') {
            child.castShadow = true;
          }
        });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  global.EyeKartThree = {
    load: load,
    loadCore: loadCore,
    loadGlb: loadGlb,
    applyEnvironment: applyEnvironment,
    frameObject: frameObject,
    tintFrameMaterials: tintFrameMaterials,
    enhanceFrameMaterials: enhanceFrameMaterials,
    configureRenderer: configureRenderer,
    addContactShadow: addContactShadow,
    prepareShadows: prepareShadows,
    resolveAssetUrl: resolveAssetUrl
  };
})(typeof window !== 'undefined' ? window : this);
