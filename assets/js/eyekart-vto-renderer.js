/* Renders the selected catalog GLB over media that stays on the page.
 * A frame's bridge is the local origin. CSS pixels become camera-plane units
 * at z=0; backing-buffer resolution changes quality, rather than fitting.
 */
(function (root) {
  'use strict';

  const MAX_MODEL_BYTES = 2 * 1024 * 1024;
  const MAX_RENDER_PIXELS = 1050000;
  const MODEL_UNITS_PER_MM = 1 / 52.3;
  const MODEL_CONVENTION = '1 unit = 52.3mm; front faces +Z; temples extend -Z';
  const FACE_CONTOUR = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109
  ];
  const OCCLUSION_POINTS = [1, ...FACE_CONTOUR];

  function modelPath(frame) {
    const sku = frame?.sku;
    if (typeof sku !== 'string' || !/^EK-[0-9]{3}$/.test(sku)) return null;
    const expected = '/assets/models/' + sku.toLowerCase().replace('-', '') + '.glb';
    const supplied = frame.asset3D?.modelUrl;
    return supplied === expected || supplied === expected.slice(1) ? expected : null;
  }

  function inspectGlb(buffer, sku) {
    if (buffer.byteLength < 28 || buffer.byteLength > MAX_MODEL_BYTES) throw new Error('Invalid model size');
    const view = new DataView(buffer);
    const length = view.getUint32(12, true);
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2
      || view.getUint32(8, true) !== buffer.byteLength || view.getUint32(16, true) !== 0x4e4f534a
      || length < 2 || 20 + length > buffer.byteLength) throw new Error('Invalid GLB header');
    const model = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
    const extras = model.asset?.extras;
    const dimensions = extras?.dimensionsMm;
    if (extras?.sku !== sku || extras.sceneScale !== MODEL_CONVENTION || !dimensions
      || !['frameTotalWidth', 'lensWidth', 'lensHeight', 'bridge', 'temple'].every(key =>
        Number.isFinite(dimensions[key]) && dimensions[key] > 0)
      || !Array.isArray(model.buffers) || model.buffers.length !== 1
      || model.buffers.some(bufferInfo => bufferInfo.uri !== undefined)
      || model.images?.some(image => image.uri !== undefined)
      || model.extensionsRequired?.length) throw new Error('Uncalibrated or unsupported eyewear model');
    return dimensions;
  }

  function measureModel(THREE, object, dimensions) {
    const bridge = object.getObjectByName('Bridge');
    const hinges = ['Hinge_L', 'Hinge_R'].map(name => object.getObjectByName(name));
    const temples = ['TempleTip_L', 'TempleTip_R'].map(name => object.getObjectByName(name));
    const lenses = ['Lens_L', 'Lens_R'].map(name => object.getObjectByName(name));
    if (!bridge?.geometry?.attributes?.position || [...hinges, ...temples, ...lenses].some(mesh => !mesh?.isMesh)) {
      throw new Error('Missing bridge, hinge, temple or lens geometry');
    }
    object.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    const anchor = new THREE.Box3();
    const bridgePosition = bridge.geometry.attributes.position;
    const centerBand = dimensions.bridge * MODEL_UNITS_PER_MM * 0.3;
    for (let index = 0; index < bridgePosition.count; index++) {
      p.fromBufferAttribute(bridgePosition, index).applyMatrix4(bridge.matrixWorld);
      if (Math.abs(p.x) <= centerBand) anchor.expandByPoint(p);
    }
    const hingeCenters = hinges.map(mesh => new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()));
    const width = hingeCenters[1].x - hingeCenters[0].x;
    const depth = Math.min(...temples.map(mesh => new THREE.Box3().setFromObject(mesh).min.z));
    if (anchor.isEmpty() || !(width > 0) || Math.abs(width / (dimensions.frameTotalWidth * MODEL_UNITS_PER_MM) - 1) > 0.08
      || !(depth < -(dimensions.temple * MODEL_UNITS_PER_MM * 0.7))) {
      throw new Error('Unexpected eyewear bounds or orientation');
    }
    const bridgeCenter = anchor.getCenter(new THREE.Vector3());
    const front = new THREE.Box3();
    object.traverse(mesh => {
      if (mesh.isMesh && /^(Lens|Rim|Hinge)_[LR]$|^Bridge$/.test(mesh.name)) front.expandByObject(mesh);
    });
    // The two lens apertures vary by SKU. Use their geometric centres, with
    // the visual eye line 10% of the aperture height above centre. This is a
    // styling estimate for wear position, not an optical prescription centre.
    const sightHeights = lenses.map(lens => {
      const bounds = new THREE.Box3().setFromObject(lens);
      if (bounds.isEmpty() || !Number.isFinite(bounds.min.y + bounds.max.y)) throw new Error('Invalid lens geometry');
      return bounds.min.y + 0.6 * (bounds.max.y - bounds.min.y);
    });
    const sightHeight = (sightHeights[0] + sightHeights[1]) / 2 - bridgeCenter.y;
    return { bridge: bridgeCenter, width, sightHeight, frontDepth: Math.max(0, bridgeCenter.z - front.min.z) };
  }

  function lensHeightAdjustment(fit, modelWidth, sightHeight) {
    if (!Number.isFinite(fit.eyeHeightMm) || !(fit.widthMm > 0)) return 0;
    const unitsPerMm = modelWidth / fit.widthMm;
    const difference = fit.eyeHeightMm - sightHeight / unitsPerMm;
    // Keep the nose as the primary anchor when facial proportions or estimated
    // landmark depth differ from the priors. Only translate along head-local Y.
    return Math.max(-12, Math.min(12, difference)) * unitsPerMm;
  }

  function unproject(x, y, z, width, height, distance, target = [], offset = 0) {
    const perspective = (distance - z) / distance;
    target[offset] = (x - width / 2) * perspective;
    target[offset + 1] = (height / 2 - y) * perspective;
    target[offset + 2] = z;
    return target;
  }

  // Intersect the ray through a display pixel with a plane just behind the
  // frame front. A camera-space Z cap alone cuts through the far lens on yaw.
  function faceDepthLimit(x, y, fit, width, height, distance, clearance) {
    const [nx, ny, nz] = fit.basis.forward;
    const rayX = x - width / 2;
    const rayY = height / 2 - y;
    const facing = nz - (nx * rayX + ny * rayY) / distance;
    if (facing <= 0.05) return null;
    return (nx * (fit.x - x) + ny * (y - fit.y) - clearance) / facing;
  }

  function releaseModel(object) {
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    object?.traverse(child => {
      if (!child.isMesh) return;
      if (child.geometry) geometries.add(child.geometry);
      for (const material of [child.material].flat()) if (material) materials.add(material);
    });
    for (const material of materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.dispose();
    }
    for (const geometry of geometries) geometry.dispose();
    for (const texture of textures) {
      texture.dispose();
      texture.image?.close?.();
    }
  }

  // Small per-renderer studio lighting probe. A render target created in
  // another WebGL context cannot supply this context with its pixel contents.
  function createEnvironment(THREE, renderer) {
    const width = 64;
    const height = 32;
    const levels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const polar = Math.PI * y / (height - 1);
      const sinPolar = Math.sin(polar);
      const ny = Math.cos(polar);
      for (let x = 0; x < width; x++) {
        const azimuth = 2 * Math.PI * x / (width - 1);
        const nx = Math.cos(azimuth) * sinPolar;
        const nz = Math.sin(azimuth) * sinPolar;
        const key = Math.pow(Math.max(0, -0.55 * nx + 0.65 * ny + 0.52 * nz), 8);
        const fill = Math.pow(Math.max(0, 0.78 * nx + 0.22 * ny - 0.58 * nz), 5);
        const offset = (y * width + x) * 4;
        levels.set([45 + 180 * key + 25 * fill, 47 + 168 * key + 52 * fill,
          50 + 150 * key + 83 * fill, 255], offset);
      }
    }
    const texture = new THREE.DataTexture(levels, width, height, THREE.RGBAFormat);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.encoding = THREE.sRGBEncoding;
    texture.needsUpdate = true;
    const generator = new THREE.PMREMGenerator(renderer);
    try {
      return generator.fromEquirectangular(texture);
    } finally {
      generator.dispose();
      texture.dispose();
    }
  }

  class EyeKartVtoRenderer {
    constructor(canvas, { onStatus = () => {} } = {}) {
      this.canvas = canvas;
      this.onStatus = onStatus;
      this.status = 'idle';
      this.generation = 0;
      this.antiReflective = true;
      this.contextLost = event => {
        if (event.target !== this.canvas || this.disposed) return;
        event.preventDefault();
        this.generation++;
        this.abort?.abort();
        this.drawn = false;
        this.setStatus('context-lost');
      };
      this.contextRestored = () => {
        // Three restores its GL state in another listener on the same canvas.
        // Generated reflection targets need fresh pixels in the new context.
        queueMicrotask(() => {
          if (this.disposed || this.status !== 'context-lost') return;
          if (!this.selection || !this.renderer) {
            this.setStatus('unavailable');
            return;
          }
          this.environment?.dispose();
          this.environment = null;
          this.scene.environment = null;
          this.setEnvironment(root.THREE);
          this.releaseCurrentModel();
          this.url = null;
          this.pending = null;
          this.setStatus('loading');
          this.select(this.selection.frame, this.selection.variantName);
        });
      };
      canvas.addEventListener('webglcontextlost', this.contextLost);
      canvas.addEventListener('webglcontextrestored', this.contextRestored);
    }

    setStatus(status) {
      if (this.status === status) return;
      this.status = status;
      this.onStatus(status);
    }

    select(frame, variantName) {
      if (this.disposed) return Promise.resolve(false);
      this.selection = { frame, variantName };
      if (this.status === 'context-lost') return Promise.resolve(false);
      const url = modelPath(frame);
      this.variant = frame?.variants?.find(variant => variant.name === variantName) || frame?.variants?.[0];
      if (url && url === this.url && this.model) {
        this.updateMaterials();
        return Promise.resolve(true);
      }
      if (url && url === this.url && this.pending) return this.pending;

      const generation = ++this.generation;
      this.abort?.abort();
      this.url = url;
      this.pending = null;
      this.clear();
      this.releaseCurrentModel();
      if (!url) {
        this.setStatus('unavailable');
        return Promise.resolve(false);
      }
      const controller = new AbortController();
      this.abort = controller;
      this.setStatus('loading');
      this.pending = this.loadModel(frame.sku, url, generation, controller);
      return this.pending;
    }

    async loadModel(sku, url, generation, controller) {
      let object;
      const timer = root.setTimeout(() => controller.abort(), 8000);
      let rejectLoad;
      const cancelled = new Promise((_, reject) => {
        rejectLoad = () => reject(new Error('3D model load interrupted'));
        controller.signal.addEventListener('abort', rejectLoad, { once: true });
      });
      try {
        const THREE = await Promise.race([root.EyeKartThree?.load(), cancelled]);
        if (!THREE?.GLTFLoader || controller.signal.aborted) throw new Error('3D loader unavailable');
        const response = await root.fetch(url, { signal: controller.signal, credentials: 'same-origin', redirect: 'error' });
        if (!response.ok || Number(response.headers.get('content-length')) > MAX_MODEL_BYTES) throw new Error('3D model unavailable');
        const buffer = await response.arrayBuffer();
        const dimensions = inspectGlb(buffer, sku);
        const result = await new Promise((resolve, reject) => new THREE.GLTFLoader().parse(buffer, '', resolve, reject));
        object = result.scene;
        const { bridge, width, frontDepth, sightHeight } = measureModel(THREE, object, dimensions);
        if (this.disposed || generation !== this.generation || controller.signal.aborted) {
          releaseModel(object);
          if (!this.disposed && generation === this.generation) this.setStatus('unavailable');
          return false;
        }
        if (!this.renderer) this.initialize(THREE);
        this.model = object;
        this.modelWidth = width;
        this.modelSightHeight = sightHeight;
        this.modelBridgeY = bridge.y;
        this.modelFrontDepth = frontDepth;
        object.position.sub(bridge);
        this.group.add(object);
        this.updateMaterials();
        this.setStatus('ready');
        return true;
      } catch {
        if (this.model === object) this.releaseCurrentModel();
        else releaseModel(object);
        if (!this.disposed && generation === this.generation) this.setStatus('unavailable');
        return false;
      } finally {
        controller.signal.removeEventListener('abort', rejectLoad);
        root.clearTimeout(timer);
        if (generation === this.generation) this.pending = null;
      }
    }

    setEnvironment(THREE) {
      try {
        this.environment = createEnvironment(THREE, this.renderer);
        this.scene.environment = this.environment.texture;
      } catch {
        // Direct light still provides readable acetate and metal shading.
      }
    }

    initialize(THREE) {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas, alpha: true, antialias: true, powerPreference: 'low-power'
      });
      this.renderer.setClearColor(0, 0);
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(46, 1, 0.1, 10000);
      this.group = new THREE.Group();
      this.matrix = new THREE.Matrix4();
      [this.right, this.up, this.forward] = Array.from({ length: 3 }, () => new THREE.Vector3());
      this.scene.add(this.group);
      this.scene.add(new THREE.HemisphereLight(0xf9f7f2, 0x8e8c87, 0.95));
      const key = new THREE.DirectionalLight(0xfff7eb, 1.65);
      key.position.set(-2, 3, 5);
      this.scene.add(key);
      this.setEnvironment(THREE);

      this.occlusionVertices = new Float32Array((FACE_CONTOUR.length + 1) * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(this.occlusionVertices, 3).setUsage(THREE.DynamicDrawUsage));
      geometry.setIndex(FACE_CONTOUR.flatMap((_, index) => [0, index + 1, (index + 1) % FACE_CONTOUR.length + 1]));
      const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide });
      this.occluder = new THREE.Mesh(geometry, material);
      this.occluder.renderOrder = -10;
      this.occluder.frustumCulled = false;
      this.occluder.visible = false;
      this.scene.add(this.occluder);
    }

    setAntiReflective(enabled) {
      if (this.antiReflective === Boolean(enabled)) return;
      this.antiReflective = Boolean(enabled);
      this.updateMaterials();
    }

    updateMaterials() {
      const hex = this.variant?.colorHex;
      const lensTint = this.variant?.lensTint?.colorHex;
      this.model?.traverse(child => {
        if (!child.isMesh) return;
        const material = child.material;
        if (material.name === 'FrameMaterial' || material.name === 'TempleTipMaterial') {
          if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
            material.color.set(hex).convertSRGBToLinear();
            if (material.name === 'TempleTipMaterial') material.color.multiplyScalar(0.58);
          }
          material.envMapIntensity = material.metalness > 0.5 ? 0.85 : 0.55;
          if (!this.environment && material.metalness > 0.55) material.metalness = 0.55;
        }
        if (material.name === 'LensMaterial') {
          const tint = typeof lensTint === 'string' && /^#[0-9a-f]{6}$/i.test(lensTint);
          material.color.set(tint ? lensTint : '#f9fbfc').convertSRGBToLinear();
          material.opacity = tint ? 0.28 : 0.12;
          material.transparent = true;
          material.depthWrite = false;
          material.roughness = 0.15;
          material.envMapIntensity = this.antiReflective ? 0.30 : 0.65;
          material.needsUpdate = true;
        }
      });
    }

    resize(width, height) {
      const pixelBudget = this.lowPower ? 160000 : MAX_RENDER_PIXELS;
      const ratio = Math.min(root.devicePixelRatio || 1, this.lowPower ? 1 : 1.5, Math.sqrt(pixelBudget / (width * height)));
      if (this.width === width && this.height === height && this.ratio === ratio) return;
      this.width = width;
      this.height = height;
      this.ratio = ratio;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
      this.distance = height / (2 * Math.tan(this.camera.fov * Math.PI / 360));
      this.camera.aspect = width / height;
      this.camera.position.z = this.distance;
      this.camera.updateProjectionMatrix();
    }

    updateOcclusion(fit, occlusion) {
      this.occluder.visible = false;
      if (!occlusion?.landmarks || !occlusion.projection || !Number.isFinite(fit.z) || !(fit.pxPerMm > 0)) return;
      // Bias depth behind the tracked surface to avoid noisy nose or cheek
      // samples punching holes through the frames. Hair and ears are unmodeled.
      const bias = 3 * fit.pxPerMm;
      const clearance = this.modelFrontDepth * fit.frameWidth / this.modelWidth + fit.pxPerMm;
      for (let index = 0; index < OCCLUSION_POINTS.length; index++) {
        const landmark = occlusion.landmarks[OCCLUSION_POINTS[index]];
        if (!landmark) return;
        const p = occlusion.projection.point(landmark);
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return;
        const limit = faceDepthLimit(p.x, p.y, fit, this.width, this.height, this.distance, clearance);
        if (limit === null) return;
        const z = Math.min(p.z - fit.z - bias, limit);
        unproject(p.x, p.y, z, this.width, this.height, this.distance, this.occlusionVertices, index * 3);
      }
      this.occluder.geometry.attributes.position.needsUpdate = true;
      this.occluder.visible = true;
    }

    render(fit, width, height, occlusion) {
      if (this.status !== 'ready' || !this.model || !fit?.basis
        || !(width > 0 && height > 0 && fit.frameWidth > 0) || ![fit.x, fit.y, fit.frameWidth].every(Number.isFinite)) {
        this.clear();
        return false;
      }
      this.resize(width, height);
      const { right, up, forward } = fit.basis;
      this.matrix.makeBasis(this.right.fromArray(right), this.up.fromArray(up), this.forward.fromArray(forward));
      this.group.quaternion.setFromRotationMatrix(this.matrix);
      this.group.position.set(fit.x - width / 2, height / 2 - fit.y, 0);
      this.group.scale.setScalar(fit.frameWidth / this.modelWidth);
      this.model.position.y = -this.modelBridgeY + lensHeightAdjustment(fit, this.modelWidth, this.modelSightHeight);
      this.updateOcclusion(fit, occlusion);
      this.renderer.render(this.scene, this.camera);
      this.drawn = true;
      return true;
    }

    drawSnapshot(context, x, y, width, height) {
      if (!this.drawn || this.status !== 'ready') return false;
      // preserveDrawingBuffer stays disabled. Draw again and read in the
      // same JavaScript turn, before the compositor clears the framebuffer.
      this.renderer.render(this.scene, this.camera);
      context.drawImage(this.canvas, x, y, width, height);
      return true;
    }

    clear() {
      if (!this.drawn) return;
      this.drawn = false;
      if (this.renderer && this.status !== 'context-lost') this.renderer.clear(true, true, true);
    }

    releaseCurrentModel() {
      if (!this.model) return;
      this.group.remove(this.model);
      releaseModel(this.model);
      this.model = null;
    }

    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.generation++;
      this.abort?.abort();
      this.pending = null;
      this.canvas.removeEventListener('webglcontextlost', this.contextLost);
      this.canvas.removeEventListener('webglcontextrestored', this.contextRestored);
      this.releaseCurrentModel();
      this.occluder?.geometry.dispose();
      this.occluder?.material.dispose();
      this.environment?.dispose();
      this.renderer?.dispose();
      this.renderer?.forceContextLoss();
      this.renderer = null;
      this.scene = null;
      this.selection = null;
      this.group = null;
      this.camera = null;
      this.occluder = null;
      this.environment = null;
      this.abort = null;
      this.drawn = false;
    }
  }

  if (typeof module === 'object' && module.exports) module.exports = { inspectGlb, measureModel, modelPath, unproject, faceDepthLimit, lensHeightAdjustment };
  else root.EyeKartVtoRenderer = EyeKartVtoRenderer;
})(typeof window === 'object' ? window : globalThis);
