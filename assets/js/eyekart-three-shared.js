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

  // Load THREE, then GLTFLoader, then the env-map helper. Resolves to
  // window.THREE, or null when anything required failed to load. The
  // promise is cached, so the shelf and the film share one load.
  function load() {
    if (pending) return pending;
    pending = new Promise(function (resolve) {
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
      loadScript(THREE_URL).then(function (ok) {
        if (!ok || !global.THREE) {
          finish();
          return;
        }
        loadScript(LOADER_URL).then(loadEnv);
      });
    });
    return pending;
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

  global.EyeKartThree = {
    load: load,
    loadGlb: loadGlb,
    applyEnvironment: applyEnvironment,
    frameObject: frameObject,
    tintFrameMaterials: tintFrameMaterials,
    resolveAssetUrl: resolveAssetUrl
  };
})(typeof window !== 'undefined' ? window : this);
