/* GO 02 — Spexlens Optical Threshold: 3-Pass FBO Optical Scene & Articulated ek902.glb Rig.
 * Plain browser IIFE (no ES modules), compatible with vendored Three.js r128 + WebGL1.
 */
(function (global) {
  'use strict';

  var root = global.SpexlensOpening = global.SpexlensOpening || {};

  var THREE_URL = '/assets/vendor/three.min.js';
  var LOADER_URL = '/assets/vendor/GLTFLoader.js';
  var ENVMAP_URL = '/assets/js/eyekart-envmap.js';
  var DEFAULT_PORTRAIT = '/assets/img/hero-carousel-01-gold-titanium-woman.jpg';
  var DEFAULT_MODEL = '/assets/models/ek902.glb';

  function loadScript(src) {
    return new Promise(function (resolve) {
      if (typeof document === 'undefined') {
        resolve(false);
        return;
      }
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
        existing.addEventListener('load', function () { resolve(true); }, { once: true });
        existing.addEventListener('error', function () { resolve(false); }, { once: true });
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

  function ensureDependencies() {
    var loadCorePromise = (global.EyeKartThree && typeof global.EyeKartThree.loadCore === 'function')
      ? global.EyeKartThree.loadCore()
      : (global.THREE ? Promise.resolve(global.THREE) : loadScript(THREE_URL).then(function () { return global.THREE || null; }));

    return loadCorePromise.then(function (THREE) {
      if (!THREE) return null;
      var loaderPromise = THREE.GLTFLoader ? Promise.resolve(true) : loadScript(LOADER_URL);
      var envPromise = global.EyeKartEnvMap ? Promise.resolve(true) : loadScript(ENVMAP_URL);
      return Promise.all([loaderPromise, envPromise]).then(function () {
        return THREE.GLTFLoader ? THREE : null;
      });
    });
  }

  function num(val, fallback) {
    return typeof val === 'number' && isFinite(val) ? val : fallback;
  }

  function clamp01(val) {
    return val < 0 ? 0 : (val > 1 ? 1 : val);
  }

  function readVec3(input, fx, fy, fz, out) {
    if (Array.isArray(input) && input.length >= 3) {
      out.set(num(input[0], fx), num(input[1], fy), num(input[2], fz));
    } else if (input && typeof input === 'object') {
      out.set(num(input.x, fx), num(input.y, fy), num(input.z, fz));
    } else {
      out.set(fx, fy, fz);
    }
    return out;
  }

  // Synthesize in-memory UVs when GLB meshes lack TEXCOORD_0 (ek902.glb has only POSITION & NORMAL).
  function ensureMeshUvs(THREE, mesh, isLens) {
    if (!mesh || !mesh.geometry) return;
    var geom = mesh.geometry;
    if (geom.attributes && geom.attributes.uv) return;
    var posAttr = geom.attributes && geom.attributes.position;
    if (!posAttr) return;

    geom.computeBoundingBox();
    var box = geom.boundingBox;
    var sizeX = Math.max(box.max.x - box.min.x, 1e-4);
    var sizeY = Math.max(box.max.y - box.min.y, 1e-4);
    var normAttr = geom.attributes.normal;
    var count = posAttr.count;
    var uvs = new Float32Array(count * 2);

    for (var i = 0; i < count; i++) {
      var x = posAttr.getX(i);
      var y = posAttr.getY(i);
      var z = posAttr.getZ(i);

      if (isLens) {
        uvs[i * 2] = (x - box.min.x) / sizeX;
        uvs[i * 2 + 1] = (y - box.min.y) / sizeY;
      } else {
        var nx = normAttr ? Math.abs(normAttr.getX(i)) : 0;
        var ny = normAttr ? Math.abs(normAttr.getY(i)) : 0;
        var nz = normAttr ? Math.abs(normAttr.getZ(i)) : 1;
        if (nx >= ny && nx >= nz) {
          uvs[i * 2] = z * 1.4;
          uvs[i * 2 + 1] = y * 1.4;
        } else if (ny >= nx && ny >= nz) {
          uvs[i * 2] = x * 1.4;
          uvs[i * 2 + 1] = z * 1.4;
        } else {
          uvs[i * 2] = x * 1.4;
          uvs[i * 2 + 1] = y * 1.4;
        }
      }
    }
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  function createVernierReticleGeometry(THREE, centerL, centerR) {
    var lx = centerL ? centerL.x : -0.66;
    var ly = centerL ? centerL.y : 0.0;
    var rx = centerR ? centerR.x : 0.66;
    var ry = centerR ? centerR.y : 0.0;
    var z = 0.032;

    var verts = [];
    function seg(x1, y1, x2, y2) {
      verts.push(x1, y1, z, x2, y2, z);
    }

    // Horizontal optical datum bars flanking rims & bridge
    seg(-1.52, ly, -1.20, ly);
    seg(-0.22, 0.0, 0.22, 0.0);
    seg(1.20, ry, 1.52, ry);

    // Subtle left & right optical axis crosshairs (leaving center of lenses crisp)
    var gap = 0.10;
    var arm = 0.20;
    seg(lx - arm, ly, lx - gap, ly);
    seg(lx + gap, ly, lx + arm, ly);
    seg(lx, ly - arm, lx, ly - gap);
    seg(lx, ly + gap, lx, ly + arm);

    seg(rx - arm, ry, rx - gap, ry);
    seg(rx + gap, ry, rx + arm, ry);
    seg(rx, ry - arm, rx, ry - gap);
    seg(rx, ry + gap, rx, ry + arm);

    // Upper & lower 0.05mm vernier calibration ticks
    var tickXs = [-1.20, -0.93, -0.66, -0.39, 0.0, 0.39, 0.66, 0.93, 1.20];
    for (var i = 0; i < tickXs.length; i++) {
      var tx = tickXs[i];
      var h = (tx === 0 || Math.abs(Math.abs(tx) - 0.66) < 0.02) ? 0.048 : 0.026;
      seg(tx, 0.54, tx, 0.54 + h);
      seg(tx, -0.54, tx, -0.54 - h);
    }

    // Outer optical gate corner brackets
    seg(-1.50, 0.46, -1.50, 0.56);
    seg(-1.50, 0.56, -1.40, 0.56);
    seg(1.50, 0.46, 1.50, 0.56);
    seg(1.50, 0.56, 1.40, 0.56);

    seg(-1.50, -0.46, -1.50, -0.56);
    seg(-1.50, -0.56, -1.40, -0.56);
    seg(1.50, -0.46, 1.50, -0.56);
    seg(1.50, -0.56, 1.40, -0.56);

    var geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return geom;
  }

  function createScene(options) {
    var opts = options || {};
    var canvas = opts.canvas;
    var isDark = !!opts.isDark;
    var isMobile = !!opts.isMobile;
    var portraitUrl = opts.portraitUrl || DEFAULT_PORTRAIT;
    var modelUrl = opts.modelUrl || DEFAULT_MODEL;
    var timeoutMs = Math.max(500, num(opts.timeoutMs, 3500));
    var onContextLost = typeof opts.onContextLost === 'function' ? opts.onContextLost : null;

    var THREE = null;
    var Shaders = root.Shaders;
    var renderer = null;
    var mainScene = null;
    var camera = null;
    var portraitScene = null;
    var blurScene = null;
    var orthoCam = null;

    var rtSharp = null;
    var rtBlur = null;
    var portraitTexture = null;
    var titaniumMaps = null;

    var quadGeo = null;
    var reticleGeo = null;
    var portraitMat = null;
    var blurMat = null;
    var backdropMat = null;
    var lensMat = null;
    var reticleMat = null;

    var frameGroup = null;
    var modelRoot = null;
    var hingePivotL = null;
    var hingePivotR = null;
    var lensMeshL = null;
    var lensMeshR = null;
    var reticleLines = null;

    var dirKey = null;
    var dirRim = null;
    var hemiFill = null;

    var ownedMaterials = [];
    var replacedMaterials = [];

    var initialized = false;
    var disposed = false;
    var contextLost = false;
    var imgAspect = 0.8; // 960x1200 hero portrait default
    var viewW = 1;
    var viewH = 1;
    var fieldDirty = true;

    var lensCenterLocalL = null;
    var lensCenterLocalR = null;
    var lastLensL = { x: 0.36, y: 0.50 };
    var lastLensR = { x: 0.64, y: 0.50 };

    // Reusable scratch vectors (zero per-frame GC allocation)
    var tmpCamPos = null;
    var tmpCamTarget = null;
    var tmpFramePos = null;
    var tmpRay = null;
    var tmpProjL = null;
    var tmpProjR = null;
    var tmpBufSize = null;

    function handleContextLost(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      contextLost = true;
      if (onContextLost) {
        try { onContextLost(e); } catch (err) {}
      }
    }

    function handleContextRestored() {
      contextLost = false;
    }

    function updatePortraitCoverUniforms(w, h) {
      if (!portraitMat || !portraitMat.uniforms) return;
      var viewAspect = Math.max(w, 1) / Math.max(h, 1);
      var scaleX = 1.0;
      var scaleY = 1.0;
      var offX = 0.0;
      var offY = 0.0;

      if (viewAspect > imgAspect) {
        scaleY = imgAspect / viewAspect;
        // Aligns vertical crop to CSS object-position: 50% 28% (top-biased for eyes/face)
        offY = (1.0 - scaleY) * 0.72;
      } else {
        // Portrait mobile: align eyes vertically with centered Lens_L/R apertures
        var portraitZoom = 0.85;
        scaleX = (viewAspect / imgAspect) * portraitZoom;
        scaleY = portraitZoom;
        offX = (1.0 - scaleX) * 0.5;
        offY = 0.14;
      }

      portraitMat.uniforms.uUvScale.value.set(scaleX, scaleY);
      portraitMat.uniforms.uUvOffset.value.set(offX, offY);
    }

    function createRenderTarget(w, h) {
      var rt = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false
      });
      rt.texture.wrapS = THREE.ClampToEdgeWrapping;
      rt.texture.wrapT = THREE.ClampToEdgeWrapping;
      rt.texture.minFilter = THREE.LinearFilter;
      rt.texture.magFilter = THREE.LinearFilter;
      rt.texture.generateMipmaps = false;
      return rt;
    }

    function resize(width, height) {
      if (disposed || !renderer || !camera) return;
      var cw = num(width, canvas ? canvas.clientWidth : 0) || (global.innerWidth || 1);
      var ch = num(height, canvas ? canvas.clientHeight : 0) || (global.innerHeight || 1);
      viewW = Math.max(1, Math.floor(cw));
      viewH = Math.max(1, Math.floor(ch));

      var dpr = Math.min(global.devicePixelRatio || 1, isMobile ? 1.5 : 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(viewW, viewH, false);

      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();

      var sharpScale = isMobile ? 0.55 : 0.75;
      var blurScale = 0.35;
      var sharpW = Math.max(2, Math.floor(viewW * dpr * sharpScale));
      var sharpH = Math.max(2, Math.floor(viewH * dpr * sharpScale));
      var blurW = Math.max(2, Math.floor(viewW * dpr * blurScale));
      var blurH = Math.max(2, Math.floor(viewH * dpr * blurScale));

      if (rtSharp) rtSharp.setSize(sharpW, sharpH);
      if (rtBlur) rtBlur.setSize(blurW, blurH);

      if (blurMat && blurMat.uniforms) {
        blurMat.uniforms.uTexelSize.value.set(1.0 / blurW, 1.0 / blurH);
      }

      if (tmpBufSize && renderer.getDrawingBufferSize) {
        renderer.getDrawingBufferSize(tmpBufSize);
        if (backdropMat && backdropMat.uniforms) {
          backdropMat.uniforms.uResolution.value.copy(tmpBufSize);
        }
        if (lensMat && lensMat.uniforms) {
          lensMat.uniforms.uResolution.value.copy(tmpBufSize);
        }
      }

      updatePortraitCoverUniforms(viewW, viewH);
      fieldDirty = true;
    }

    function setTheme(nextIsDark) {
      isDark = !!nextIsDark;
      if (disposed) return;
      if (backdropMat && backdropMat.uniforms) {
        backdropMat.uniforms.uThemeDark.value = isDark ? 1.0 : 0.0;
      }
      if (lensMat && lensMat.uniforms) {
        lensMat.uniforms.uThemeDark.value = isDark ? 1.0 : 0.0;
      }
      if (reticleMat && reticleMat.color) {
        reticleMat.color.setHex(isDark ? 0x06B6D4 : 0x0047BA);
      }
      if (hemiFill && hemiFill.groundColor) {
        hemiFill.groundColor.setHex(isDark ? 0x0b1220 : 0xEFEAE0);
      }
      if (renderer) {
        renderer.toneMappingExposure = isDark ? 1.05 : 1.1;
      }
    }

    function loadPortraitTexture() {
      return new Promise(function (resolve) {
        var loader = new THREE.TextureLoader();
        try {
          loader.load(
            portraitUrl,
            function (tex) {
              tex.wrapS = THREE.ClampToEdgeWrapping;
              tex.wrapT = THREE.ClampToEdgeWrapping;
              tex.minFilter = THREE.LinearFilter;
              tex.magFilter = THREE.LinearFilter;
              tex.generateMipmaps = false;
              if (tex.image && tex.image.naturalWidth && tex.image.naturalHeight) {
                imgAspect = tex.image.naturalWidth / tex.image.naturalHeight;
              }
              resolve(tex);
            },
            undefined,
            function () { resolve(null); }
          );
        } catch (e) {
          resolve(null);
        }
      });
    }

    function loadGlbModel() {
      return new Promise(function (resolve) {
        var loader = new THREE.GLTFLoader();
        try {
          loader.load(
            modelUrl,
            function (gltf) {
              resolve(gltf && gltf.scene ? gltf.scene : null);
            },
            undefined,
            function () { resolve(null); }
          );
        } catch (e) {
          resolve(null);
        }
      });
    }

    function setupModelAndMaterials(glbScene) {
      modelRoot = glbScene;
      frameGroup = new THREE.Group();

      var nodes = {};
      modelRoot.traverse(function (child) {
        if (child.name) nodes[child.name] = child;
      });

      titaniumMaps = Shaders.createBrushedTitaniumMaps(THREE);

      var frameMat = new THREE.MeshStandardMaterial({
        name: 'FrameMaterial',
        color: 0xD4B572,
        metalness: 0.88,
        roughness: 0.28,
        bumpMap: titaniumMaps.bumpMap,
        bumpScale: 0.008,
        roughnessMap: titaniumMaps.roughnessMap,
        envMapIntensity: 1.05
      });

      var tipMat = new THREE.MeshStandardMaterial({
        name: 'TempleTipMaterial',
        color: 0x5C340E,
        metalness: 0.06,
        roughness: 0.36,
        envMapIntensity: 0.72
      });

      var accentMat = new THREE.MeshStandardMaterial({
        name: 'AccentMaterial',
        color: 0xDFC58A,
        metalness: 0.92,
        roughness: 0.20,
        envMapIntensity: 1.15
      });

      var padMat = new THREE.MeshStandardMaterial({
        name: 'PadMaterial',
        color: 0xF4F7FA,
        metalness: 0.04,
        roughness: 0.28,
        transparent: true,
        opacity: 0.55,
        envMapIntensity: 0.75
      });

      lensMat = new THREE.ShaderMaterial({
        vertexShader: Shaders.LENS_VERT,
        fragmentShader: Shaders.LENS_FRAG,
        uniforms: {
          uTexSharp: { value: rtSharp.texture },
          uTexBlur: { value: rtBlur.texture },
          uResolution: { value: new THREE.Vector2(viewW, viewH) },
          uFocus: { value: 0.08 },
          uTime: { value: 0.0 },
          uThemeDark: { value: isDark ? 1.0 : 0.0 },
          uLightIntensity: { value: 1.0 }
        },
        transparent: false,
        depthTest: true,
        depthWrite: true,
        side: THREE.DoubleSide
      });

      ownedMaterials.push(frameMat, tipMat, accentMat, padMat, lensMat);

      modelRoot.traverse(function (child) {
        if (!child.isMesh) return;
        var n = child.name || '';
        var isLens = n === 'Lens_L' || n === 'Lens_R';
        ensureMeshUvs(THREE, child, isLens);

        if (child.material && replacedMaterials.indexOf(child.material) === -1) {
          replacedMaterials.push(child.material);
        }

        if (isLens) {
          child.material = lensMat;
          if (n === 'Lens_L') lensMeshL = child;
          else lensMeshR = child;
        } else if (n === 'TempleTip_L' || n === 'TempleTip_R') {
          child.material = tipMat;
        } else if (n === 'Hinge_L' || n === 'Hinge_R') {
          child.material = accentMat;
        } else if (n === 'NosePad_L' || n === 'NosePad_R') {
          child.material = padMat;
        } else {
          child.material = frameMat;
        }
      });

      // Rig articulated hinges from exact Box3 centers of Hinge_L / Hinge_R
      modelRoot.updateMatrixWorld(true);

      if (nodes.Hinge_L && (nodes.Temple_L || nodes.TempleTip_L)) {
        var boxL = new THREE.Box3().setFromObject(nodes.Hinge_L);
        var centerL = boxL.getCenter(new THREE.Vector3());
        hingePivotL = new THREE.Group();
        hingePivotL.name = 'HingePivot_L';
        hingePivotL.position.copy(centerL);
        modelRoot.add(hingePivotL);
        hingePivotL.updateMatrixWorld(true);
        if (nodes.Temple_L) hingePivotL.attach(nodes.Temple_L);
        if (nodes.TempleTip_L) hingePivotL.attach(nodes.TempleTip_L);
      }

      if (nodes.Hinge_R && (nodes.Temple_R || nodes.TempleTip_R)) {
        var boxR = new THREE.Box3().setFromObject(nodes.Hinge_R);
        var centerR = boxR.getCenter(new THREE.Vector3());
        hingePivotR = new THREE.Group();
        hingePivotR.name = 'HingePivot_R';
        hingePivotR.position.copy(centerR);
        modelRoot.add(hingePivotR);
        hingePivotR.updateMatrixWorld(true);
        if (nodes.Temple_R) hingePivotR.attach(nodes.Temple_R);
        if (nodes.TempleTip_R) hingePivotR.attach(nodes.TempleTip_R);
      }

      if (lensMeshL) {
        lensMeshL.geometry.computeBoundingBox();
        lensCenterLocalL = lensMeshL.geometry.boundingBox.getCenter(new THREE.Vector3());
      } else {
        lensCenterLocalL = new THREE.Vector3(-0.66, 0, 0);
      }
      if (lensMeshR) {
        lensMeshR.geometry.computeBoundingBox();
        lensCenterLocalR = lensMeshR.geometry.boundingBox.getCenter(new THREE.Vector3());
      } else {
        lensCenterLocalR = new THREE.Vector3(0.66, 0, 0);
      }

      reticleGeo = createVernierReticleGeometry(THREE, lensCenterLocalL, lensCenterLocalR);
      reticleMat = new THREE.LineBasicMaterial({
        color: isDark ? 0x06B6D4 : 0x0047BA,
        transparent: true,
        opacity: 0.0,
        depthWrite: false
      });
      reticleLines = new THREE.LineSegments(reticleGeo, reticleMat);
      reticleLines.visible = false;
      reticleLines.renderOrder = 5;

      frameGroup.add(modelRoot);
      frameGroup.add(reticleLines);
      mainScene.add(frameGroup);
    }

    function init() {
      var startMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!canvas || !Shaders) {
        return Promise.resolve({ ok: false, reason: 'missing-canvas-or-shaders' });
      }

      var timedOut = false;
      var timerId = null;

      var pipeline = ensureDependencies().then(function (loadedThree) {
        if (timedOut || disposed) return { ok: false, reason: timedOut ? 'timeout' : 'disposed' };
        if (!loadedThree) return { ok: false, reason: 'three-load-failed' };
        THREE = loadedThree;

        try {
          renderer = new THREE.WebGLRenderer({
            canvas: canvas,
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance',
            preserveDrawingBuffer: false
          });
        } catch (err) {
          renderer = null;
          return { ok: false, reason: 'webgl-unavailable' };
        }

        if (!renderer || !renderer.getContext()) {
          return { ok: false, reason: 'webgl-context-null' };
        }

        canvas.addEventListener('webglcontextlost', handleContextLost, false);
        canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

        if (typeof THREE.sRGBEncoding !== 'undefined') {
          renderer.outputEncoding = THREE.sRGBEncoding;
        }
        if (typeof THREE.ACESFilmicToneMapping !== 'undefined') {
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = isDark ? 1.05 : 1.1;
        }

        tmpCamPos = new THREE.Vector3();
        tmpCamTarget = new THREE.Vector3();
        tmpFramePos = new THREE.Vector3();
        tmpRay = new THREE.Vector3();
        tmpProjL = new THREE.Vector3();
        tmpProjR = new THREE.Vector3();
        tmpBufSize = new THREE.Vector2();

        viewW = Math.max(1, Math.floor(canvas.clientWidth || global.innerWidth || 1280));
        viewH = Math.max(1, Math.floor(canvas.clientHeight || global.innerHeight || 720));

        var dpr = Math.min(global.devicePixelRatio || 1, isMobile ? 1.5 : 2);
        var sharpScale = isMobile ? 0.55 : 0.75;
        rtSharp = createRenderTarget(
          Math.floor(viewW * dpr * sharpScale),
          Math.floor(viewH * dpr * sharpScale)
        );
        rtBlur = createRenderTarget(
          Math.floor(viewW * dpr * 0.35),
          Math.floor(viewH * dpr * 0.35)
        );

        orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
        quadGeo = new THREE.PlaneBufferGeometry(2, 2);

        portraitScene = new THREE.Scene();
        blurScene = new THREE.Scene();
        mainScene = new THREE.Scene();

        camera = new THREE.PerspectiveCamera(isMobile ? 46 : 36, viewW / viewH, 0.1, 40);
        camera.position.set(0.18, 0.08, isMobile ? 8.2 : 3.9);

        dirKey = new THREE.DirectionalLight(0xFFEBD2, 1.85);
        dirKey.position.set(3.2, 2.1, 4.2);
        mainScene.add(dirKey);

        dirRim = new THREE.DirectionalLight(0x06B6D4, 1.2);
        dirRim.position.set(-3.6, 1.4, -2.6);
        mainScene.add(dirRim);

        hemiFill = new THREE.HemisphereLight(0xE5D7B7, isDark ? 0x0b1220 : 0xEFEAE0, 0.48);
        mainScene.add(hemiFill);

        if (global.EyeKartEnvMap && typeof global.EyeKartEnvMap.applyTo === 'function') {
          try {
            global.EyeKartEnvMap.applyTo(renderer, mainScene);
          } catch (e) {}
        }

        return Promise.all([loadPortraitTexture(), loadGlbModel()]).then(function (results) {
          if (timedOut || disposed) {
            dispose();
            return { ok: false, reason: timedOut ? 'timeout' : 'disposed' };
          }
          portraitTexture = results[0];
          var glbScene = results[1];
          if (!portraitTexture) {
            dispose();
            return { ok: false, reason: 'portrait-load-failed' };
          }
          if (!glbScene) {
            dispose();
            return { ok: false, reason: 'model-load-failed' };
          }

          portraitMat = new THREE.ShaderMaterial({
            vertexShader: Shaders.PORTRAIT_VERT,
            fragmentShader: Shaders.PORTRAIT_FRAG,
            uniforms: {
              uTex: { value: portraitTexture },
              uUvOffset: { value: new THREE.Vector2(0, 0) },
              uUvScale: { value: new THREE.Vector2(1, 1) }
            },
            depthTest: false,
            depthWrite: false
          });
          var portraitQuad = new THREE.Mesh(quadGeo, portraitMat);
          portraitQuad.frustumCulled = false;
          portraitScene.add(portraitQuad);

          blurMat = new THREE.ShaderMaterial({
            vertexShader: Shaders.BLUR_VERT,
            fragmentShader: Shaders.BLUR_FRAG,
            uniforms: {
              uTex: { value: rtSharp.texture },
              uTexelSize: { value: new THREE.Vector2(1.0 / rtBlur.width, 1.0 / rtBlur.height) },
              uBlurRadius: { value: 6.8 },
              uChroma: { value: 0.0042 }
            },
            depthTest: false,
            depthWrite: false
          });
          var blurQuad = new THREE.Mesh(quadGeo, blurMat);
          blurQuad.frustumCulled = false;
          blurScene.add(blurQuad);

          backdropMat = new THREE.ShaderMaterial({
            vertexShader: Shaders.BACKDROP_VERT,
            fragmentShader: Shaders.BACKDROP_FRAG,
            uniforms: {
              uTexSharp: { value: rtSharp.texture },
              uTexBlur: { value: rtBlur.texture },
              uResolution: { value: new THREE.Vector2(viewW, viewH) },
              uLensL: { value: new THREE.Vector2(0.36, 0.50) },
              uLensR: { value: new THREE.Vector2(0.64, 0.50) },
              uAmbientClarity: { value: 0.0 },
              uLouverShift: { value: 0.0 },
              uThemeDark: { value: isDark ? 1.0 : 0.0 },
              uFocus: { value: 0.08 }
            },
            depthTest: false,
            depthWrite: false
          });
          var backdropQuad = new THREE.Mesh(quadGeo, backdropMat);
          backdropQuad.frustumCulled = false;
          backdropQuad.renderOrder = -10;
          mainScene.add(backdropQuad);

          setupModelAndMaterials(glbScene);
          resize(viewW, viewH);
          setTheme(isDark);

          initialized = true;
          var nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          return { ok: true, loadMs: Math.round(nowMs - startMs) };
        });
      });

      var timeoutPromise = new Promise(function (resolve) {
        timerId = global.setTimeout(function () {
          timedOut = true;
          dispose();
          resolve({ ok: false, reason: 'timeout' });
        }, timeoutMs);
      });

      return Promise.race([
        pipeline.then(function (res) {
          if (timerId !== null) {
            global.clearTimeout(timerId);
            timerId = null;
          }
          return res;
        }),
        timeoutPromise
      ]).catch(function () {
        if (timerId !== null) {
          global.clearTimeout(timerId);
          timerId = null;
        }
        dispose();
        return { ok: false, reason: 'init-error' };
      });
    }

    function renderState(state) {
      if (disposed || contextLost || !initialized || !renderer) {
        return {
          lensL: { x: lastLensL.x, y: lastLensL.y },
          lensR: { x: lastLensR.x, y: lastLensR.y }
        };
      }

      var s = state || {};
      var uFocus = clamp01(num(s.uFocus, 0.5));
      var ambientClarity = clamp01(num(s.ambientClarity, 0.0));
      var louverShift = num(s.louverShift, 0.0);
      var reticleOpacity = clamp01(num(s.reticleOpacity, 0.0));
      var templeAngle = num(s.templeAngle, 0.0);
      var fov = Math.max(20, Math.min(75, num(s.fov, isMobile ? 46 : 36)));
      var lightIntensity = Math.max(0.0, num(s.lightIntensity, 1.0));
      var timeVal = num(s.time, 0.0);

      // Frame & articulated temple kinematics
      readVec3(s.framePos, 0, 0, 0, tmpFramePos);
      frameGroup.position.copy(tmpFramePos);

      if (Array.isArray(s.frameRot) && s.frameRot.length >= 3) {
        frameGroup.rotation.set(num(s.frameRot[0], 0), num(s.frameRot[1], 0), num(s.frameRot[2], 0));
      } else if (s.frameRot && typeof s.frameRot === 'object') {
        frameGroup.rotation.set(num(s.frameRot.x, 0), num(s.frameRot.y, 0), num(s.frameRot.z, 0));
      } else {
        frameGroup.rotation.set(0, 0, 0);
      }

      // Verify-backed inward folding: negative Y on L, positive Y on R folds temples INWARD behind front frame
      if (hingePivotL) hingePivotL.rotation.y = -templeAngle;
      if (hingePivotR) hingePivotR.rotation.y = templeAngle;

      // Reticle & lighting updates
      if (reticleLines && reticleMat) {
        reticleMat.opacity = reticleOpacity * 0.72;
        reticleLines.visible = reticleOpacity > 0.005;
      }
      if (dirKey) dirKey.intensity = 1.40 * lightIntensity;
      if (dirRim) dirRim.intensity = 0.95 * lightIntensity;
      if (hemiFill) hemiFill.intensity = 0.42 * lightIntensity;

      // Camera positioning with safe <0.85 aspect guard so Temple_L..Temple_R fit inside 86vw
      readVec3(s.camPos, 0.18, 0.08, isMobile ? 5.1 : 3.9, tmpCamPos);
      readVec3(s.camTarget, 0, 0, 0, tmpCamTarget);

      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }

      if (camera.aspect < 0.85) {
        tmpRay.copy(tmpCamPos).sub(tmpCamTarget);
        var dist = tmpRay.length();
        if (dist > 1e-4) {
          var halfFovTan = Math.tan(THREE.MathUtils.degToRad(fov) * 0.5);
          var minDist = 1.38 / (0.83 * halfFovTan * Math.max(camera.aspect, 0.25));
          if (dist < minDist) {
            tmpRay.normalize().multiplyScalar(minDist);
            tmpCamPos.copy(tmpCamTarget).add(tmpRay);
          }
        }
      }

      camera.position.copy(tmpCamPos);
      camera.lookAt(tmpCamTarget);
      camera.updateMatrixWorld(true);
      if (modelRoot) {
        modelRoot.visible = (tmpCamPos.z - tmpFramePos.z) > 0.35;
      }
      frameGroup.updateMatrixWorld(true);

      // Project Lens_L & Lens_R centers to 0..1 screen-space UV coordinates
      if (lensMeshL && lensCenterLocalL) {
        tmpProjL.copy(lensCenterLocalL);
        lensMeshL.localToWorld(tmpProjL);
        tmpProjL.project(camera);
        lastLensL.x = clamp01(tmpProjL.x * 0.5 + 0.5);
        lastLensL.y = clamp01(tmpProjL.y * 0.5 + 0.5);
      }
      if (lensMeshR && lensCenterLocalR) {
        tmpProjR.copy(lensCenterLocalR);
        lensMeshR.localToWorld(tmpProjR);
        tmpProjR.project(camera);
        lastLensR.x = clamp01(tmpProjR.x * 0.5 + 0.5);
        lastLensR.y = clamp01(tmpProjR.y * 0.5 + 0.5);
      }

      // Sync resolution & optical uniforms
      renderer.getDrawingBufferSize(tmpBufSize);
      if (backdropMat) {
        var bU = backdropMat.uniforms;
        bU.uResolution.value.copy(tmpBufSize);
        bU.uLensL.value.set(lastLensL.x, lastLensL.y);
        bU.uLensR.value.set(lastLensR.x, lastLensR.y);
        bU.uAmbientClarity.value = ambientClarity;
        bU.uLouverShift.value = louverShift;
        bU.uFocus.value = uFocus;
      }

      if (lensMat) {
        var lU = lensMat.uniforms;
        lU.uResolution.value.copy(tmpBufSize);
        lU.uFocus.value = uFocus;
        lU.uTime.value = timeVal;
        lU.uLightIntensity.value = lightIntensity;
      }

      try {
        if (fieldDirty) {
          // Pass 1 & Pass 2: Static optical portrait & 6-tap Vogel bokeh cached until viewport resize
          renderer.setRenderTarget(rtSharp);
          renderer.render(portraitScene, orthoCam);

          renderer.setRenderTarget(rtBlur);
          renderer.render(blurScene, orthoCam);
          fieldDirty = false;
        }

        // Pass 3: Main scene (radial clarity backdrop + articulated ek902.glb + reticle)
        renderer.setRenderTarget(null);
        renderer.render(mainScene, camera);
      } catch (err) {
        // Graceful fail on transient WebGL/context loss
      }

      return {
        lensL: { x: lastLensL.x, y: lastLensL.y },
        lensR: { x: lastLensR.x, y: lastLensR.y }
      };
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      initialized = false;

      if (canvas) {
        try {
          canvas.removeEventListener('webglcontextlost', handleContextLost, false);
          canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
        } catch (e) {}
      }

      if (mainScene) {
        mainScene.environment = null;
        try {
          mainScene.traverse(function (obj) {
            if (obj.geometry && typeof obj.geometry.dispose === 'function') {
              obj.geometry.dispose();
            }
            if (obj.material) {
              if (Array.isArray(obj.material)) {
                for (var i = 0; i < obj.material.length; i++) {
                  if (obj.material[i] && typeof obj.material[i].dispose === 'function') {
                    obj.material[i].dispose();
                  }
                }
              } else if (typeof obj.material.dispose === 'function') {
                obj.material.dispose();
              }
            }
          });
        } catch (e) {}
      }

      for (var m = 0; m < ownedMaterials.length; m++) {
        try { ownedMaterials[m].dispose(); } catch (e) {}
      }
      for (var r = 0; r < replacedMaterials.length; r++) {
        try { replacedMaterials[r].dispose(); } catch (e) {}
      }
      ownedMaterials.length = 0;
      replacedMaterials.length = 0;

      try { if (quadGeo) quadGeo.dispose(); } catch (e) {}
      try { if (reticleGeo) reticleGeo.dispose(); } catch (e) {}
      try { if (portraitMat) portraitMat.dispose(); } catch (e) {}
      try { if (blurMat) blurMat.dispose(); } catch (e) {}
      try { if (backdropMat) backdropMat.dispose(); } catch (e) {}
      try { if (reticleMat) reticleMat.dispose(); } catch (e) {}
      try { if (portraitTexture) portraitTexture.dispose(); } catch (e) {}
      try { if (titaniumMaps && titaniumMaps.dispose) titaniumMaps.dispose(); } catch (e) {}
      try { if (rtSharp) rtSharp.dispose(); } catch (e) {}
      try { if (rtBlur) rtBlur.dispose(); } catch (e) {}

      if (renderer) {
        try { renderer.setRenderTarget(null); } catch (e) {}
        try { renderer.dispose(); } catch (e) {}
      }

      renderer = null;
      mainScene = null;
      portraitScene = null;
      blurScene = null;
      camera = null;
      orthoCam = null;
      rtSharp = null;
      rtBlur = null;
      portraitTexture = null;
      titaniumMaps = null;
      frameGroup = null;
      modelRoot = null;
      hingePivotL = null;
      hingePivotR = null;
      lensMeshL = null;
      lensMeshR = null;
      reticleLines = null;
    }

    return {
      init: init,
      setTheme: setTheme,
      resize: resize,
      renderState: renderState,
      dispose: dispose
    };
  }

  root.createScene = createScene;
})(typeof window !== 'undefined' ? window : this);
