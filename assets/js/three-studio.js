/**
 * EyeKart Product Studio (True 3D WebGL Viewer Architecture & 2D CSS Fallback)
 * Integrates Three.js WebGL rendering, OrbitControls, dynamic lighting presets,
 * and canonical product state mapping while preserving the Stitch visual freeze.
 * 
 * Technical Reality Classifications:
 * - "REAL WEBGL 3D PRODUCT VIEWER" (When a verified GLB model is loaded & rendered)
 * - "WEBGL 3D VIEWER — ASSET REQUIRED" (When WebGL architecture is ready but 3D model is missing/404)
 * - "2D / CSS PRODUCT ROTATION FALLBACK" (When WebGL is unavailable on the device)
 */
(function (global) {
  'use strict';

  class Studio3D {
    constructor() {
      this.currentAngle = 0;
      this.isBlueprintActive = false;
      this.currentLighting = 'studio';
      this.classification = '2D / CSS PRODUCT ROTATION FALLBACK';
      this.webglSupported = false;
      this.hasLoaded3DModel = false;
      this.isThreeReady = false;

      // Three.js instances
      this.scene = null;
      this.camera = null;
      this.renderer = null;
      this.controls = null;
      this.ambientLight = null;
      this.keyLight = null;
      this.fillLight = null;
      this.currentModel = null;
      this.animationFrameId = null;
    }

    async init() {
      const detail = document.getElementById('product-studio-details');
      if (!detail || this.initializing) return;
      this.initializing = true;

      const params = new URLSearchParams(global.location.search);
      const store = global.EyeKartStore;
      const sku = (params.get('sku') ?? store?.getSelectedSku() ?? 'EK-902').trim().toUpperCase();
      const requestedVariant = params.get('variant')?.trim() || store?.getActiveVariant();
      const { frame, status } = await this._getFrame(sku);
      if (!frame) {
        const missing = status === 'missing';
        document.getElementById('product-studio-state-title').textContent = missing ? 'Frame unavailable' : 'Frame details unavailable';
        document.getElementById('product-studio-status').textContent = missing
          ? 'This frame is no longer in the catalog. Browse available frames below.'
          : 'EyeKart could not check this frame. Reconnect and reload to try again.';
        this._publishVerifiedSku(null);
        return;
      }

      this._frameData = frame;
      const verified = status === 'verified';
      const available = verified && frame.stock > 0;
      const initialVariant = frame.variants.find(variant => variant.name === requestedVariant) || frame.variants[0];
      this.activeVariant = initialVariant?.name || 'Standard';
      if (verified) store?.setSelectedSku(frame.sku);

      this._bindSkuData(frame);
      this._bindColorwayButtons(frame, initialVariant, verified);
      this._bindAvailability(verified, available);
      if (available) this._bindActionButtons(frame);
      this._bindTryOn(frame, verified);
      document.getElementById('product-studio-state').hidden = true;
      detail.hidden = false;
      this._publishVerifiedSku(verified ? frame.sku : null);

      const dom = global.EyeKartDOMMap?.productStudio || {};
      this._bindAngleButtons(dom);
      this._bindLightingButtons(dom);
      this._bindBlueprintButtons(dom);
      const viewerStage = document.getElementById('viewerStage');
      if (!viewerStage || !frame.asset3D?.modelUrl) return;
      this._checkWebGLSupport();
      if (!this.webglSupported) return;
      try {
        await this._loadThreeDependencies();
        if (this.isThreeReady) {
          this._initThreeScene(viewerStage);
          await this._loadFrameModel(frame);
        }
      } catch (error) {
        console.warn('[EyeKart 3D Studio] WebGL initialization failed; showing the frame photo.', error);
      }
    }

    async _getFrame(sku) {
      if (!/^[A-Z0-9_-]{1,64}$/.test(sku)) return { status: 'missing' };
      const preview = global.CatalogService?.getAll().find(frame => frame.sku === sku);
      try {
        const response = await fetch('/api/products/' + encodeURIComponent(sku), {
          credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(4500)
        });
        if (response.status === 404) return { status: 'missing' };
        if (!response.ok) throw new Error('Frame lookup unavailable');
        const { data } = await response.json();
        if (data?.sku !== sku || !Number.isFinite(data.price)) throw new Error('Invalid frame response');
        const variants = (data.variants || []).map(variant => ({
          ...variant, price: (Math.round(data.price * 100) + Math.round(Number(variant.priceDelta || 0) * 100)) / 100
        }));
        return { status: 'verified', frame: { ...data, variants } };
      } catch {
        return preview ? { status: 'preview', frame: preview } : { status: 'unreachable' };
      }
    }

    _publishVerifiedSku(sku) {
      const reviews = document.querySelector('[data-product-reviews]');
      if (sku) reviews.dataset.sku = sku;
      global.dispatchEvent(new CustomEvent('eyekart:verified-product', { detail: { sku } }));
    }

    _bindAvailability(verified, available) {
      const notice = document.getElementById('product-studio-notice');
      const actions = document.getElementById('product-purchase-actions');
      const sticky = document.getElementById('ek-sticky-buy');
      const pricePanel = document.querySelector('[data-frame-price-panel]');
      const update = (showPrice, canBuy, message) => {
        pricePanel.hidden = !showPrice;
        actions.hidden = !canBuy;
        sticky.hidden = !canBuy;
        notice.textContent = message;
        notice.hidden = !message;
      };
      update(verified, available, verified ? (available ? '' : 'This frame is out of stock.')
        : 'Catalog preview only. Reconnect and reload to check current pricing and stock.');
      if (verified) global.addEventListener('offline', () => {
        update(false, false, 'You are offline. Reconnect and reload to check current pricing and stock.');
      });
    }

    _bindTryOn(frame, verified) {
      for (const link of document.querySelectorAll('[data-studio-try-on]')) {
        if (!verified || !frame.assetVTO?.overlayUrl) {
          link.classList.add('hidden');
          continue;
        }
        const update = () => {
          link.dataset.sku = frame.sku;
          link.dataset.variant = this.activeVariant;
          const query = new URLSearchParams({ sku: frame.sku, variant: this.activeVariant });
          link.href = global.EyeKartRouter.resolveTarget('virtual-try-on', query.toString());
        };
        update();
        document.getElementById('product-colorways').addEventListener('click', update);
      }
    }

    _checkWebGLSupport() {
      try {
        const testCanvas = document.createElement('canvas');
        const gl = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
        this.webglSupported = !!(window.WebGLRenderingContext && gl);
      } catch (e) {
        this.webglSupported = false;
      }
    }

    _loadThreeDependencies() {
      if (typeof window.THREE !== 'undefined' && typeof window.THREE.OrbitControls !== 'undefined' && typeof window.THREE.GLTFLoader !== 'undefined') {
        this.isThreeReady = true;
        return Promise.resolve(true);
      }

      return new Promise((resolve) => {
        const loadScript = (src) => {
          return new Promise((res) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = false;
            s.onload = () => res(true);
            s.onerror = () => {
              console.warn(`[EyeKart 3D Studio] Failed to load 3D dependency: ${src}`);
              res(false);
            };
            document.head.appendChild(s);
          });
        };

        // Sequential dependency loading
        loadScript('/assets/vendor/three.min.js')
          .then((threeOk) => {
            if (!threeOk || typeof window.THREE === 'undefined') return false;
            return Promise.all([
              loadScript('/assets/vendor/OrbitControls.js'),
              loadScript('/assets/vendor/GLTFLoader.js')
            ]);
          })
          .then(() => {
            this.isThreeReady = typeof window.THREE !== 'undefined';
            resolve(this.isThreeReady);
          })
          .catch(() => {
            this.isThreeReady = false;
            resolve(false);
          });
      });
    }

    _initThreeScene(stageContainer) {
      if (!this.isThreeReady || typeof window.THREE === 'undefined') return;

      const displayContainer = document.getElementById('frameDisplayContainer') || document.getElementById('rotationArea') || stageContainer;

      // Ensure canvas element exists non-destructively
      let canvas = document.getElementById('three-viewer-canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = 'three-viewer-canvas';
        canvas.className = 'absolute inset-0 w-full h-full pointer-events-auto';
        canvas.style.display = 'none'; // Hidden until verified 3D model is loaded
        canvas.style.zIndex = '5';
        displayContainer.appendChild(canvas);
      }

      const THREE = window.THREE;
      const width = displayContainer.clientWidth || 600;
      const height = displayContainer.clientHeight || 400;

      // 1. Scene
      this.scene = new THREE.Scene();

      // 2. Camera
      this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
      this.camera.position.set(0, 0, 4.5);

      // 3. Renderer
      this.renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setSize(width, height);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      if (global.EyeKartEnvMap) global.EyeKartEnvMap.applyTo(this.renderer, this.scene);

      // WebGL context-loss recovery (previously: none — a lost context left
      // a permanently blank studio). Prevent the default (which kills the
      // canvas), then rebuild the scene and reload the frame on restore.
      if (!canvas.__eyekartCtxBound) {
        canvas.__eyekartCtxBound = true;
        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this.classification = 'WEBGL CONTEXT LOST — RECOVERING';
          console.warn('[EyeKart 3D Studio] WebGL context lost; waiting for restore.');
        });
        canvas.addEventListener('webglcontextrestored', () => {
          console.info('[EyeKart 3D Studio] WebGL context restored; rebuilding scene.');
          const stage = document.getElementById('viewerStage');
          if (stage) {
            this._initThreeScene(stage);
            this._loadFrameModel(this._frameData);
          }
        });
      }

      // 4. Lighting Rig (Presets: Studio, Golden, Clinical)
      this.ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
      this.scene.add(this.ambientLight);

      this.keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
      this.keyLight.position.set(5, 8, 10);
      this.scene.add(this.keyLight);

      this.fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
      this.fillLight.position.set(-5, -2, -5);
      this.scene.add(this.fillLight);

      this.setLightingPreset(this.currentLighting);

      // 5. OrbitControls
      if (typeof THREE.OrbitControls !== 'undefined') {
        this.controls = new THREE.OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;
        this.controls.maxPolarAngle = Math.PI / 2 + 0.3;
        this.controls.minPolarAngle = Math.PI / 6;
        this.controls.minDistance = 1.2;
        this.controls.maxDistance = 8.0;
        this.controls.enablePan = false;
      }

      // 6. Responsive Resize Observer
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => {
          if (!this.renderer || !this.camera) return;
          const w = displayContainer.clientWidth || 600;
          const h = displayContainer.clientHeight || 400;
          this.camera.aspect = w / h;
          this.camera.updateProjectionMatrix();
          this.renderer.setSize(w, h);
        });
        ro.observe(displayContainer);
      }

      // 7. Render Loop
      const animate = () => {
        this.animationFrameId = requestAnimationFrame(animate);
        if (this.controls) this.controls.update();
        if (this.renderer && this.scene && this.camera) {
          this.renderer.render(this.scene, this.camera);
        }
      };
      animate();
    }

    async _loadFrameModel(frame) {
      if (!frame || !this.scene) {
        this.classification = 'WEBGL 3D VIEWER — ASSET REQUIRED';
        return;
      }

      const rawUrl = frame.asset3D && frame.asset3D.modelUrl ? frame.asset3D.modelUrl : null;
      // FIX (responsive audit 2026-12-02): catalog modelUrl values are relative
      // ("assets/models/ek902.glb"). On deep Stitch pages (e.g. the product
      // studio at /Stitch/.../eyekart_3d_product_detail_studio/) a relative URL
      // resolves against the page folder and 404s, so the studio always fell
      // back to the procedural model. Resolve to root-relative, matching
      // EyeKartThree.resolveAssetUrl used by the shelf.
      const modelUrl = rawUrl && rawUrl.charAt(0) !== '/' && !/^https?:\/\//i.test(rawUrl)
        ? '/' + rawUrl
        : rawUrl;
      if (!modelUrl) {
        this._activateAssetRequiredFallback(frame, 'No modelUrl defined in product catalog');
        return;
      }

      // Test whether model file actually exists (prevents silent 404 acceptance)
      try {
        const check = await fetch(modelUrl, { method: 'HEAD' });
        if (!check.ok) {
          this._activateAssetRequiredFallback(frame, `HTTP ${check.status} (File not found on server)`);
          return;
        }

        // If file exists, load via GLTFLoader
        if (typeof window.THREE.GLTFLoader === 'undefined') {
          this._activateAssetRequiredFallback(frame, 'GLTFLoader not available');
          return;
        }

        const loader = new window.THREE.GLTFLoader();
        loader.load(
          modelUrl,
          (gltf) => {
            // Validate geometry and mesh existence
            let meshCount = 0;
            gltf.scene.traverse((child) => {
              if (child.isMesh && child.geometry) {
                meshCount++;
              }
            });

            const box = new window.THREE.Box3().setFromObject(gltf.scene);
            const size = box.getSize(new window.THREE.Vector3());

            if (meshCount === 0 || box.isEmpty() || size.length() === 0) {
              this._activateAssetRequiredFallback(frame, 'Loaded 3D asset contains zero valid mesh geometry');
              return;
            }

            // Real 3D model validated successfully!
            if (this.currentModel) this.scene.remove(this.currentModel);
            this.currentModel = gltf.scene;

            // Colourway support for real GLB frames: the studio's variant
            // buttons call currentModel.updateFinishColor() (previously only
            // procedural models had one). Recolours the GLB's FrameMaterial.
            const frameMats = [];
            gltf.scene.traverse((child) => {
              if (child.isMesh && child.material && child.material.name === 'FrameMaterial') frameMats.push(child.material);
            });
            if (frameMats.length) {
              this.currentModel.updateFinishColor = (hex) => {
                frameMats.forEach((m) => { if (m.color) m.color.setHex(hex); });
              };
              const activeVariantName = this.activeVariant;
              if (activeVariantName) this.currentModel.updateFinishColor(this._resolveVariantHex(activeVariantName));
            }

            // Center model
            const center = box.getCenter(new window.THREE.Vector3());
            this.currentModel.position.sub(center);
            this.scene.add(this.currentModel);

            this.hasLoaded3DModel = true;
            this.classification = 'REAL WEBGL 3D PRODUCT VIEWER';

            // Reveal WebGL canvas, suppress 2D image
            const canvas = document.getElementById('three-viewer-canvas');
            const mainImg = document.getElementById('mainFrameImage');
            if (canvas) canvas.style.display = 'block';
            if (mainImg) mainImg.style.display = 'none';

            console.info(`[EyeKart 3D Studio] Real WebGL 3D Model loaded successfully for ${frame.sku} (${meshCount} meshes). Classification: REAL WEBGL 3D PRODUCT VIEWER`);
          },
          undefined,
          (err) => {
            this._activateAssetRequiredFallback(frame, `GLTF parse error: ${err.message}`);
          }
        );
      } catch (err) {
        this._activateAssetRequiredFallback(frame, `Network fetch failed: ${err.message}`);
      }
    }

    _activateAssetRequiredFallback(frame, reason) {
      const canvas = document.getElementById('three-viewer-canvas');
      const mainImg = document.getElementById('mainFrameImage');
      const THREE = window.THREE;

      // If Three.js and ProceduralEyewearModel are available, mount procedural 3D model!
      if (this.scene && THREE && global.ProceduralEyewearModel) {
        if (this.currentModel) this.scene.remove(this.currentModel);

        const initialVariant = this.activeVariant;
        const initialColor = this._resolveVariantHex(initialVariant);
        this.currentModel = global.ProceduralEyewearModel.create(THREE, initialColor);
        this.currentModel.scale.set(1.4, 1.4, 1.4);
        this.scene.add(this.currentModel);

        this.hasLoaded3DModel = true;
        this.classification = 'INTERACTIVE PROCEDURAL 3D DEMO — GLB PIPELINE READY';

        if (canvas) canvas.style.display = 'block';
        if (mainImg) mainImg.style.display = 'none';

        this._mountStudioStatusBadge('Procedural 3D Model • Real GLB Pipeline Ready');
        console.info(`[EyeKart 3D Studio] Verified GLB file not found (${reason}). Procedural 3D Eyewear loaded. Classification: INTERACTIVE PROCEDURAL 3D DEMO`);
        return;
      }

      this.hasLoaded3DModel = false;
      this.classification = 'WEBGL 3D VIEWER — ASSET REQUIRED';

      // Keep canvas hidden, ensure 2D photographic display is active
      if (canvas) canvas.style.display = 'none';
      if (mainImg) {
        mainImg.style.display = 'block';
        mainImg.style.opacity = '1';
      }

      console.info(`[EyeKart 3D Studio] WebGL viewer architecture initialized. Verified 3D GLB asset for ${frame ? frame.sku : 'EK-902'} is unavailable (${reason}). Active Classification: WEBGL 3D VIEWER — ASSET REQUIRED. 2D photographic fallback preserved.`);
    }

    _resolveVariantHex(name) {
      const color = this._frameData?.variants.find(variant => variant.name === name)?.colorHex;
      if (/^#[0-9a-f]{6}$/i.test(color)) return parseInt(color.slice(1), 16);
      const map = {
        'Obsidian Black': 0x202224,
        'Matte Obsidian Black': 0x202224,
        'Brushed Champagne Titanium': 0xE5D7B7,
        'Champagne Gold': 0xE5C158,
        'Raw Brushed Platinum': 0xD1D5DB,
        'Matte Platinum': 0xD5D8DC,
        'Havana Tortoise': 0x6B3E11,
        'Havana Tortoise & Rose Titanium': 0x6B3E11,
        'Forest Acacia': 0x1B4332,
        'Midnight Navy': 0x1E293B
      };
      return map[name] || 0x202224;
    }

    _mountStudioStatusBadge(text) {
      const container = document.getElementById('rotationArea') || document.getElementById('viewerStage');
      if (!container) return;
      let badge = document.getElementById('studio-3d-status-pill');
      if (!badge) {
        badge = document.createElement('div');
        badge.id = 'studio-3d-status-pill';
        badge.className = 'absolute top-3 right-3 z-20 eyekart-status-pill shadow-sm';
        container.appendChild(badge);
      }
      badge.innerHTML = `<span class="material-symbols-outlined text-[13px] text-cyan-accent">tune</span><span>${text}</span>`;
    }

    setLightingPreset(preset) {
      this.currentLighting = preset;
      if (!this.keyLight || !this.ambientLight) return;

      const THREE = window.THREE;
      if (!THREE) return;

      if (preset === 'studio') {
        this.keyLight.color.setHex(0xffffff);
        this.keyLight.intensity = 1.2;
        this.ambientLight.color.setHex(0xffffff);
        this.ambientLight.intensity = 0.9;
      } else if (preset === 'golden') {
        this.keyLight.color.setHex(0xffe0b2);
        this.keyLight.intensity = 1.35;
        this.ambientLight.color.setHex(0xfff3e0);
        this.ambientLight.intensity = 0.95;
      } else if (preset === 'clinical') {
        this.keyLight.color.setHex(0xe8f4ff);
        this.keyLight.intensity = 1.25;
        this.ambientLight.color.setHex(0xf0f8ff);
        this.ambientLight.intensity = 0.85;
      }
    }

    setAngle(angle) {
      this.currentAngle = angle;

      // 1. If real 3D model is active in scene, orbit camera around model
      if (this.hasLoaded3DModel && this.camera) {
        const rad = (angle * Math.PI) / 180;
        const radius = 4.5;
        this.camera.position.x = radius * Math.sin(rad);
        this.camera.position.z = radius * Math.cos(rad);
        this.camera.lookAt(0, 0, 0);
        if (this.controls) this.controls.update();
      } else {
        // 2. Fallback / Asset Required: Apply smooth 2D CSS rotation transform
        const targetCanvas = document.getElementById('mainFrameImage') || document.querySelector('#viewerStage img');
        if (targetCanvas) {
          targetCanvas.style.transition = 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)';
          targetCanvas.style.transform = `rotateY(${angle}deg)`;
        }
      }

      const hudAngle = document.getElementById('rotationAngleDisplay');
      if (hudAngle) {
        hudAngle.textContent = `ROTATION: ${angle}° VIEW`;
      }
    }

    _updateFrameOnlyPrice(frame, variantName) {
      const price = frame.variants.find(option => option.name === variantName)?.price ?? frame.price;
      for (const node of document.querySelectorAll('[data-frame-only-price]')) {
        node.textContent = global.CatalogService.formatPriceKSh(price);
      }
      const comparison = document.querySelector('[data-frame-compare-price]');
      comparison.hidden = !(frame.compareAtPrice > price);
      comparison.textContent = comparison.hidden ? '' : global.CatalogService.formatPriceKSh(frame.compareAtPrice);
      return price;
    }

    _bindSkuData(frame) {
      for (const [key, value] of Object.entries({ name: frame.name, sku: frame.sku, material: frame.material })) {
        for (const node of document.querySelectorAll(`[data-frame-${key}]`)) node.textContent = value || '';
      }
      document.title = `${frame.name} | EyeKart`;
      if (frame.sku !== 'EK-902') {
        for (const node of document.querySelectorAll('[data-ek902-preview]')) node.classList.add('hidden');
      }

      const photo = document.getElementById('mainFrameImage');
      const image = frame.gallery?.[0];
      if (image) {
        photo.src = image;
        photo.alt = frame.name;
      } else {
        photo.removeAttribute('src');
        photo.style.display = 'none';
        document.getElementById('product-photo-unavailable').hidden = false;
      }

      const dimensions = { 'Lens Width': frame.lensWidth, 'Nose Bridge': frame.bridge, 'Temple Arm': frame.temple };
      for (const cell of document.querySelectorAll('.grid-cols-4 .bg-surface.p-2.rounded')) {
        const label = cell.querySelector('.font-label-sm')?.textContent.trim();
        const value = cell.querySelector('.font-data-metric');
        if (!value) continue;
        if (label === 'Net Weight') value.textContent = frame.weight || '—';
        if (Object.hasOwn(dimensions, label)) value.textContent = dimensions[label] ? `${dimensions[label]} mm` : '—';
      }
      const fitModal = document.getElementById('fitModal');
      fitModal.querySelector('h3').textContent = `Frame fit guide · ${frame.name}`;
      const fitText = fitModal.querySelector('.font-mono');
      fitText.parentElement.textContent = frame.lensWidth && frame.bridge && frame.temple
        ? `Compare these dimensions with the numbers on the inside of your current frames: ${frame.lensWidth} ▢ ${frame.bridge} ${frame.temple} mm.`
        : 'Detailed fit measurements are unavailable for this frame.';
    }

    _bindColorwayButtons(frame, initial, verified) {
      const options = document.getElementById('product-colorways');
      const selected = document.getElementById('selectedColorName');
      const store = global.EyeKartStore;
      const apply = variant => {
        this.activeVariant = variant?.name || 'Standard';
        selected.textContent = this.activeVariant;
        if (verified) {
          store?.setActiveVariant(this.activeVariant);
          this._updateFrameOnlyPrice(frame, this.activeVariant);
        }
        for (const button of options.querySelectorAll('button')) {
          const active = button.dataset.color === this.activeVariant;
          button.classList.toggle('ring-2', active);
          button.classList.toggle('ring-primary', active);
          button.setAttribute('aria-pressed', String(active));
        }
        this.currentModel?.updateFinishColor?.(this._resolveVariantHex(this.activeVariant));
      };
      for (const variant of frame.variants) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'color-btn w-9 h-9 rounded-full p-0.5 shadow-sm focus-visible:ring-2 focus-visible:ring-secondary';
        button.dataset.color = variant.name;
        button.setAttribute('aria-label', variant.name);
        button.title = variant.name;
        button.style.backgroundColor = /^#[0-9a-f]{6}$/i.test(variant.colorHex) ? variant.colorHex : '#334155';
        button.addEventListener('click', () => apply(variant));
        options.appendChild(button);
      }
      apply(initial);
    }

    _bindAngleButtons(dom) {
      const origSwitchAngle = global.switchAngle;
      global.switchAngle = (type, degrees, btn) => {
        this.setAngle(degrees);
        if (typeof origSwitchAngle === 'function') {
          origSwitchAngle(type, degrees, btn);
        }
      };

      const angleButtons = document.querySelectorAll(dom.angleButtons || 'button[onclick*="switchAngle"]');
      angleButtons.forEach(btn => {
        if (btn.__eyekart_bound) return;
        btn.__eyekart_bound = true;
        btn.addEventListener('click', () => {
          const match = btn.getAttribute('onclick')?.match(/switchAngle\s*\(\s*['"]([^'"]+)['"]\s*,\s*([0-9]+)/);
          if (match) {
            this.setAngle(parseInt(match[2], 10));
          }
        });
      });
    }

    _bindLightingButtons(dom) {
      const origSetStudioLight = global.setStudioLight;
      global.setStudioLight = (preset) => {
        this.setLightingPreset(preset);
        if (typeof origSetStudioLight === 'function') {
          origSetStudioLight(preset);
        }
      };

      const lights = [
        { btn: document.querySelector(dom.lightStudio || '#lightStudio'), mode: 'studio' },
        { btn: document.querySelector(dom.lightGolden || '#lightGolden'), mode: 'golden' },
        { btn: document.querySelector(dom.lightClinical || '#lightClinical'), mode: 'clinical' }
      ];

      lights.forEach(({ btn, mode }) => {
        if (btn && !btn.__eyekart_bound) {
          btn.__eyekart_bound = true;
          btn.addEventListener('click', () => {
            this.setLightingPreset(mode);
          });
        }
      });
    }

    _bindBlueprintButtons(dom) {
      const bpBtn = document.querySelector(dom.blueprintBtn || '#blueprintBtn');
      const bpOverlay = document.querySelector(dom.blueprintOverlay || '#blueprintReticle');

      if (bpBtn && !bpBtn.__eyekart_bound) {
        bpBtn.__eyekart_bound = true;
        bpBtn.addEventListener('click', () => {
          this.isBlueprintActive = !this.isBlueprintActive;
          if (bpOverlay) {
            bpOverlay.classList.toggle('hidden', !this.isBlueprintActive);
          }
        });
      }
    }

    _bindActionButtons(frame) {
      const store = global.EyeKartStore;
      const router = global.EyeKartRouter;
      const purchase = document.getElementById('product-add-frame');
      const checkout = document.getElementById('product-review-checkout');
      if (!store || !router) return;
      document.querySelectorAll('#product-purchase-actions a[data-path="lens-customizer"], #ek-sticky-buy a[data-path="lens-customizer"]').forEach(link => {
        link.addEventListener('click', event => {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!navigator.onLine) return;
          const query = new URLSearchParams({ sku: frame.sku, variant: this.activeVariant });
          router.navigate('lens-customizer', query.toString());
        }, true);
      });

      const addFrame = () => {
        if (!navigator.onLine) return false;
        const price = this._updateFrameOnlyPrice(frame, this.activeVariant);
        store.addCartItem({ sku: frame.sku, name: frame.name, variant: this.activeVariant,
          lensConfig: null, framePrice: price, totalPrice: price, qty: 1 });
        return true;
      };
      purchase.disabled = false;
      checkout.disabled = false;
      purchase.addEventListener('click', addFrame);
      checkout.addEventListener('click', () => { if (addFrame()) router.navigate('checkout'); });
    }

  }

  const studioInstance = new Studio3D();
  global.EyeKart3DStudio = studioInstance;

})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
