/**
 * EyeKart Virtual Try-On (VTO) & Real Camera Viewport Controller
 * Coordinates consent, local inference and SKU-specific rendering in the Studio.
 * The PD and collection pages also use this controller's detector.
 */
(function (global) {
  'use strict';

  class VTOEngine {
    constructor() {
      this.stream = null;
      this.videoEl = null;
      this.overlayCanvas = null;
      this.sourceVersion = 0;
      this.trackerVersion = 0;
      this.modeQueue = Promise.resolve();
      this.modeJobs = 0;
      this.inferenceInterval = 32;
      this.metrics = { inferences: 0, renders: 0, inferenceMs: 0, maxInferenceMs: 0 };
      this.mediaMode = 'idle';
      this.photoUrl = null;
      this.isMirrored = false;
      this.activeSku = 'EK-902';
      this.activeVariant = 'Brushed Champagne Titanium';
      this.lightingMode = 'office';
      this.isCameraActive = false;
      this.cameraStatus = 'IDLE'; // 'IDLE' | 'STARTING' | 'ACTIVE' | 'DENIED' | 'FALLBACK'
      this.calibratedPd = 63.5;
      this.verticalOffsetMm = 0;
      this.isBareFaceActive = false;
      this.isAntiReflect = true;
      this.faceLandmarker = null;
      this.isModelLoaded = false;
      this.modelLoading = false;
      // QA11: shared promise for the in-flight MediaPipe load, so every
      // gesture that needs the model (Start camera, iris scan, photo
      // upload, collection try-on) awaits the SAME load instead of each
      // racing its own. Null when no load is in flight.
      this._mediaPipePromise = null;
      // QA9: the last model-load failure, if any (script fetch, wasm,
      // model file, or the load timeout). Null while the model is
      // unloaded-or-loading and after a successful load. The status UI
      // reads this so a failed load is visible state, not a console-only
      // warning — the camera can be live with no tracking, and the page
      // must say so instead of implying the frame will follow the face.
      this.mediaPipeError = null;
      // PD measurement state (PD calibration page only)
      this._pdMeasuring = false;
      this._pdStream = null;
      this.lastVideoTime = -1;
      this.lastInferenceTime = 0;
      this.animFrameId = null;
      this.latestLandmarks = null;
      this.classification = 'REAL VTO — INITIALIZING';

      // Performance & Telemetry
      this.telemetry = {
        fps: 0,
        latencyMs: 0,
        faceCount: 0,
        frameCount: 0,
        lastFpsUpdate: performance.now()
      };

      // Head pose + tracking-loss state (Phase: 3D Universe upgrade)
      this.framesWithoutFace = 0;
      this.latestPoseMatrix = null;
      this.pose = { yawRad: 0, pitchRad: 0, rollRad: 0, yawProxy: 0, source: 'none' };
      this.trackingState = 'SEARCHING'; // 'SEARCHING' | 'TRACKING' | 'LOST'

      // Temporal Smoothing Matrix (Exponential Moving Average)
      this.smoothingAlpha = 0.35;
      this.smoothed = {
        midX: 0.5,
        midY: 0.43,
        interEyeDist: 140,
        rollRad: 0.0,
        scale: 1.0,
        initialized: false
      };
    }

    async init() {
      if (this.initialized) return;
      this.initialized = true;
      const DOM = (global.EyeKartDOMMap && global.EyeKartDOMMap.vto) || {};

      // 1. Parse SKU and Variant from URL search params or centralized store
      let hasUrlSku = false;
      let activeVariant = null;
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const urlSku = params.get('sku');
        if (urlSku) {
          this.activeSku = urlSku.replace(/[^A-Za-z0-9\-_]/g, '').trim() || 'EK-902';
          hasUrlSku = true;
        }
        const urlVariant = params.get('variant');
        if (urlVariant) {
          activeVariant = urlVariant.trim();
        }
      }
      if (!hasUrlSku && global.EyeKartStore) {
        this.activeSku = global.EyeKartStore.getSelectedSku() || 'EK-902';
      }
      // If a measured PD was saved earlier (PD calibration page), use it
      // instead of the 63.5 mm default estimate. The HUD labels the value
      // as "(sample)" unless it really was measured — never present the
      // 63.5 mm default as a measurement.
      this.pdSource = 'sample';
      if (global.EyeKartStore && typeof global.EyeKartStore.getMeasuredPD === 'function') {
        const measured = global.EyeKartStore.getMeasuredPD();
        if (measured && measured.pd) {
          this.calibratedPd = measured.pd;
          this.pdSource = 'measured';
        }
      }
      if (!activeVariant && global.EyeKartStore) {
        activeVariant = global.EyeKartStore.getActiveVariant();
      }

      if (activeVariant) this.activeVariant = activeVariant;
      if (global.EyeKartStore) {
        global.EyeKartStore.setSelectedSku(this.activeSku);
        if (activeVariant) {
          this.activeVariant = activeVariant;
          global.EyeKartStore.setActiveVariant(activeVariant);
        }
      }

      // 2. Mount Viewport Video & Overlay Canvas
      this._mountViewportElements(DOM);

      // 3. Bind UI Controls
      this._bindCameraControls(DOM);
      this._bindLightingModes(DOM);
      this._bindFinishSwatches(DOM);
      this._bindFrameSwitcher(DOM);
      this._bindBareFaceComparison(DOM);
      this._bindOffsetSlider(DOM);
      this._bindAntiReflectToggle(DOM);
      this._bindBiometricCalibrator(DOM);
      this._bindSnapshot(DOM);
      this._bindActionButtons(DOM);
      this._bindFullscreenToggle(DOM);

      // Sync initial right-hand product panel to match selected SKU
      this._updateProductPanel(this.activeSku);

      // Sync the honest status UI (camera off / sample PD) before the
      // camera request below resolves — the page must never show a live or
      // calibrated claim before anything is actually live or measured.
      this._updateStatusUI();

      this._hasViewport = Boolean(this.viewport);
      global.addEventListener('pagehide', () => this.cleanup());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.mediaMode === 'camera') this.stopCamera();
        else if (!document.hidden && this.mediaMode === 'photo') this._renderFit();
      });
    }

    _mountViewportElements(dom) {
      const viewportStage = document.querySelector(dom.viewportStage || '#vtoViewportStage');
      if (!viewportStage) return;

      const container = viewportStage.querySelector('.absolute.inset-0') || viewportStage;

      // Video element
      let videoEl = document.getElementById('vto-camera-feed');
      if (!videoEl) {
        videoEl = document.createElement('video');
        videoEl.id = 'vto-camera-feed';
        videoEl.autoplay = true;
        videoEl.playsInline = true;
        videoEl.muted = true;
        videoEl.className = 'w-full h-full object-cover object-center hidden';
        videoEl.style.position = 'absolute';
        videoEl.style.inset = '0';
        videoEl.style.zIndex = '1';
        container.appendChild(videoEl);
      }
      this.videoEl = videoEl;

      this.viewport = container;
      this.portrait = document.getElementById('arModelFace');
      this.samplePhoto = this.portrait?.getAttribute('src');
      const resize = () => {
        this.fit = null;
        this._renderFit();
      };
      if (global.ResizeObserver) {
        const observer = new ResizeObserver(resize);
        observer.observe(container);
        global.addEventListener('pagehide', () => observer.disconnect());
        global.addEventListener('pageshow', event => { if (event.persisted) observer.observe(container); });
      } else global.addEventListener('resize', resize);
    }

    _ensureRenderer() {
      if (this.renderer || !this.viewport || !global.EyeKartVtoRenderer) return;
      const canvas = document.createElement('canvas');
      canvas.id = 'vto-overlay-canvas';
      canvas.className = 'w-full h-full absolute inset-0 pointer-events-none';
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';
      canvas.setAttribute('aria-hidden', 'true');
      this.viewport.append(canvas);
      this.overlayCanvas = canvas;
      this.renderer = new global.EyeKartVtoRenderer(canvas, { onStatus: status => {
        this.assetStatus = status;
        if (status === 'ready') this._renderFit();
        this._updateStatusUI();
      } });
    }

    _selectedFrame() {
      return global.CatalogService?.getAll().find(frame => frame.sku === this.activeSku);
    }

    async _selectAsset() {
      this._ensureRenderer();
      if (!this.renderer) {
        this.assetStatus = 'unavailable';
        this._updateStatusUI();
        return;
      }
      const key = `${this.activeSku}:${this.activeVariant}`;
      this.assetKey = key;
      this.renderer.clear();
      const selected = await this.renderer.select(this._selectedFrame(), this.activeVariant);
      if (selected && this.assetKey === key) this._renderFit();
    }

    _initMediaPipe(mode = 'VIDEO') {
      if (this.faceLandmarker) return Promise.resolve(this.faceLandmarker);
      if (this._mediaPipePromise) return this._mediaPipePromise;
      const version = this.trackerVersion;
      this.mediaPipeError = null;
      this.modelLoading = true;
      let timer;
      let expired = false;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new Error('Face tracking took too long to load.'));
        }, 30000);
      });
      const loaded = this._loadMediaPipe(mode).then(detector => {
        if (expired || version !== this.trackerVersion) {
          detector.close();
          return null;
        }
        return detector;
      });
      const pending = Promise.race([loaded, timeout]).then(detector => {
        if (detector && version === this.trackerVersion) {
          this.faceLandmarker = detector;
          this.detectorMode = mode;
          this.isModelLoaded = true;
        }
        return detector;
      }).catch(error => {
        if (version === this.trackerVersion) this.mediaPipeError = error;
        throw error;
      }).finally(() => {
        clearTimeout(timer);
        if (this._mediaPipePromise === pending) {
          this._mediaPipePromise = null;
          this.modelLoading = false;
          this._updateStatusUI();
        }
      });
      this._mediaPipePromise = pending;
      return pending;
    }

    async _loadMediaPipe(mode) {
      if (!global.Vision) {
        this.visionScript ||= new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = '/assets/vendor/mediapipe/vision_bundle.js';
          script.onload = resolve;
          script.onerror = () => {
            script.remove();
            this.visionScript = null;
            reject(new Error('Face tracking could not be loaded.'));
          };
          document.head.appendChild(script);
        });
        await this.visionScript;
      }
      const { FilesetResolver, FaceLandmarker } = global.Vision;
      const vision = await FilesetResolver.forVisionTasks('/assets/vendor/mediapipe');
      const options = delegate => ({
        baseOptions: { modelAssetPath: '/assets/vendor/mediapipe/face_landmarker.task', delegate },
        runningMode: mode, numFaces: mode === 'IMAGE' ? 2 : 1, outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true
      });
      // A still needs a single pass. Avoid constructing a second GPU context
      // and rebuilding a VIDEO graph before the first IMAGE detection.
      if (mode === 'IMAGE') return FaceLandmarker.createFromOptions(vision, options('CPU'));
      try {
        return await FaceLandmarker.createFromOptions(vision, options('GPU'));
      } catch {
        return FaceLandmarker.createFromOptions(vision, options('CPU'));
      }
    }

    _withDetector(mode, source) {
      const version = this.trackerVersion;
      const detector = this.faceLandmarker;
      if (!detector) return Promise.resolve(null);
      this.modeJobs++;
      const job = this.modeQueue.then(async () => {
        if (version !== this.trackerVersion) return null;
        if (this.detectorMode !== mode) {
          await detector.setOptions({ runningMode: mode, numFaces: mode === 'IMAGE' ? 2 : 1 });
          if (version !== this.trackerVersion) return null;
          this.detectorMode = mode;
        }
        return source ? detector.detect(source) : detector;
      }).finally(() => { this.modeJobs--; });
      this.modeQueue = job.catch(() => {});
      return job;
    }

    async detectImage(source) {
      try {
        return await this._withDetector('IMAGE', source);
      } finally {
        if (this.mediaMode === 'camera' && this.faceLandmarker) await this._withDetector('VIDEO');
      }
    }

    async startCamera() {
      if (!this.viewport || this.cameraStatus === 'STARTING' || this.isCameraActive) return;
      const version = this._resetSource('camera');
      this.cameraStatus = 'STARTING';
      this._updateStatusUI();
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable');
        const constraints = { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: constraints });
        } catch (error) {
          if (error.name !== 'OverconstrainedError' || version !== this.sourceVersion) throw error;
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        if (version !== this.sourceVersion || document.hidden) {
          stream.getTracks().forEach(track => track.stop());
          if (version === this.sourceVersion) this.stopCamera();
          return;
        }
        this.stream = stream;
        for (const track of stream.getVideoTracks()) {
          track.addEventListener('ended', () => {
            if (version === this.sourceVersion) this.useFallbackPortrait();
          }, { once: true });
        }
        this.videoEl.srcObject = stream;
        this.videoEl.classList.remove('hidden');
        this._updateStatusUI();
        await this._waitForCameraVideo();
        if (version !== this.sourceVersion) return;
        this.portrait?.classList.add('hidden');
        this.isCameraActive = true;
        this.cameraStatus = 'ACTIVE';
        this._updateStatusUI();
        this._selectAsset();
        await this._prepareVideoTracking(version);
      } catch (error) {
        if (version !== this.sourceVersion) return;
        if (this.isCameraActive) {
          this.mediaPipeError = error;
          this._updateStatusUI();
        } else this.useFallbackPortrait();
      }
    }

    _waitForCameraVideo() {
      const video = this.videoEl;
      return new Promise((resolve, reject) => {
        let playing = false;
        const finish = error => {
          clearTimeout(timer);
          video.removeEventListener('loadeddata', check);
          video.removeEventListener('canplay', check);
          if (this.cancelCameraStartup === cancel) this.cancelCameraStartup = null;
          if (error) reject(error);
          else resolve();
        };
        const check = () => {
          if (playing && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) finish();
        };
        const cancel = () => finish();
        const timer = setTimeout(() => finish(new Error('The camera did not deliver a video frame.')), 10000);
        this.cancelCameraStartup = cancel;
        video.addEventListener('loadeddata', check);
        video.addEventListener('canplay', check);
        Promise.resolve().then(() => video.play()).then(() => {
          playing = true;
          check();
        }, finish);
      });
    }

    useFallbackPortrait() {
      this.stopCamera();
      this.cameraUnavailable = true;
      this._updateStatusUI();
    }

    _resetSource(mode) {
      this.sourceVersion++;
      this.cancelCameraStartup?.();
      this._cancelFrame();
      this._cancelFitAnimation();
      for (const track of this.stream?.getTracks() || []) track.stop();
      this.stream = null;
      if (this.videoEl) {
        this.videoEl.srcObject = null;
        this.videoEl.classList.add('hidden');
      }
      if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
      this.photoUrl = null;
      if (this.portrait) {
        if (this.samplePhoto) this.portrait.src = this.samplePhoto;
        this.portrait.classList.remove('hidden');
      }
      this.mediaMode = mode;
      this.photoMode = mode === 'photo';
      this.trackingDelegate = null;
      this.averageInferenceMs = null;
      if (this.renderer) this.renderer.lowPower = false;
      document.documentElement.classList.remove('go03-camera-economy');
      this.cameraUnavailable = false;
      this.cameraStatus = 'IDLE';
      this.isCameraActive = false;
      this.latestLandmarks = null;
      this.fit = null;
      this.lastVideoTime = -1;
      this.lastInferenceTime = 0;
      this.inferenceInterval = 32;
      this.mediaPipeError = null;
      this.photoMessage = '';
      this.worker?.close();
      this.worker = null;
      this.renderer?.clear();
      return this.sourceVersion;
    }

    stopCamera() {
      this._resetSource('idle');
      this._disposeTracker();
      this.renderer?.dispose();
      this.renderer = null;
      this.overlayCanvas?.remove();
      this.overlayCanvas = null;
      this.assetKey = null;
      this.assetStatus = 'idle';
      this._updateStatusUI();
    }

    _disposeTracker() {
      this.trackerVersion++;
      this._mediaPipePromise = null;
      this.isModelLoaded = false;
      this.modelLoading = false;
      const detector = this.faceLandmarker;
      this.faceLandmarker = null;
      if (detector) this.modeQueue.then(() => detector.close()).catch(() => {});
    }

    async loadPhotoFile(file) {
      if (!this.portrait || !file || !/^image\/(jpeg|png|webp|avif)$/i.test(file.type) || file.size > 12 * 1024 * 1024) {
        this.photoMessage = 'Choose a JPEG, PNG, WebP or AVIF photo no larger than 12 MB.';
        this._updateStatusUI();
        return;
      }
      const version = this._resetSource('photo');
      this.photoMessage = 'Preparing your photo…';
      this._updateStatusUI();
      const url = URL.createObjectURL(file);
      this.photoUrl = url;
      const image = new Image();
      image.src = url;
      let decoded = false;
      try {
        await image.decode();
        if (version !== this.sourceVersion) return;
        if (image.naturalWidth * image.naturalHeight > 24_000_000) throw new Error('Image dimensions are too large.');
        this.portrait.src = url;
        this.portrait.style.display = '';
        await this.portrait.decode();
        if (version !== this.sourceVersion) return;
        decoded = true;
        this.photoMessage = 'Looking for a face…';
        this._updateStatusUI();
        this._selectAsset();
        if (!await this._initMediaPipe('IMAGE') || version !== this.sourceVersion) return;
        const results = await this.detectImage(image);
        if (version !== this.sourceVersion) return;
        const faces = results?.faceLandmarks || [];
        this.latestLandmarks = faces.length === 1 ? faces[0] : null;
        this.photoMessage = faces.length > 1 ? 'Choose a photo with just one face.' :
          (!this.latestLandmarks ? 'No face found. Try a clear, front-facing photo.' : '');
        this._renderFit();
      } catch {
        if (version !== this.sourceVersion) return;
        if (!decoded) this.photoMessage = 'The photo could not be processed. Try a smaller JPEG, PNG, WebP or AVIF.';
        else if (this.assetStatus === 'unavailable') this.photoMessage = '3D preview is unavailable for this frame or browser.';
        else this.photoMessage = 'Face tracking is unavailable. Check browser graphics support or try another browser.';
      }
      this._updateStatusUI();
    }

    _faceDetected() {
      return Boolean(this.latestLandmarks?.length >= 468);
    }

    _updateStatusUI() {
      const live = this.isCameraActive;
      const photo = this.mediaMode === 'photo';
      const starting = this.cameraStatus === 'STARTING';
      const camera = live ? 'Camera on' : starting ? (this.stream ? 'Starting camera…' : 'Waiting for camera permission…') : photo ? 'Photo preview' :
        this.cameraUnavailable ? 'Camera unavailable. Try a photo or check your browser permissions.' : 'Camera off';
      const fit = this.photoMessage || (this.mediaPipeError ? 'Face tracking is unavailable. Try again.' :
        this.assetStatus === 'unavailable' || this.assetStatus === 'context-lost' ? '3D preview is unavailable for this frame or browser.' :
        this.assetStatus === 'loading' ? 'Loading the selected frame…' :
        this.isBareFaceActive && (photo || live) ? 'Frame hidden.' :
        this._faceDetected() && this.renderer?.drawn ? 'Frame aligned for a visual preview.' :
        this._faceDetected() ? 'Face forward to align the frame.' :
        live ? 'Face the camera in even light.' : 'Start the camera or choose a photo.');
      for (const [id, value] of [['vtoCameraStatus', camera], ['vtoLiveStatus', camera], ['vtoViewportStatus', camera], ['vtoFitStatus', fit]]) {
        const node = document.getElementById(id);
        if (node && node.textContent !== value) node.textContent = value;
      }
      document.getElementById('vtoCameraOffOverlay')?.classList.toggle('hidden', live || photo || starting);
      const stop = document.getElementById('vtoStopCameraDock');
      const start = document.getElementById('vtoStartCameraDock');
      if (stop) {
        const hidden = !live && !starting && !photo;
        stop.classList.toggle('hidden', hidden);
        if (stop.hidden !== hidden) stop.hidden = hidden;
        const label = photo ? 'Clear photo' : 'Stop camera';
        if (stop.getAttribute('aria-label') !== label) {
          stop.setAttribute('aria-label', label);
          stop.lastElementChild.textContent = label;
        }
      }
      if (start) {
        start.classList.toggle('hidden', live || starting);
        if (start.hidden !== (live || starting)) start.hidden = live || starting;
      }
      const snapshot = document.getElementById('btnCaptureSnapshot');
      const canCapture = live || (photo && this.portrait?.src === this.photoUrl && this.portrait.complete);
      if (snapshot && snapshot.disabled === Boolean(canCapture)) snapshot.disabled = !canCapture;
      const primary = document.getElementById('vtoStartCamera');
      if (primary && primary.disabled !== starting) primary.disabled = starting;
    }

    async _prepareVideoTracking(version, allowWorker = true) {
      const WorkerClient = global.EyeKartVTOWorker;
      if (allowWorker && WorkerClient?.isSupported()) {
        try {
          const worker = new WorkerClient();
          this.worker = worker;
          await worker.ready();
          if (version !== this.sourceVersion || this.worker !== worker) return;
          this.trackingDelegate = 'worker';
          this._scheduleFrame();
          return;
        } catch {
          if (version !== this.sourceVersion) return;
          this.worker?.close();
          this.worker = null;
        }
      }
      if (!await this._initMediaPipe() || version !== this.sourceVersion) return;
      await this._withDetector('VIDEO');
      if (version === this.sourceVersion) {
        this.trackingDelegate = 'main';
        this._scheduleFrame();
      }
    }

    _scheduleFrame() {
      if (this.frameRequest != null || !this.isCameraActive || document.hidden) return;
      const useVideoCallback = typeof this.videoEl.requestVideoFrameCallback === 'function';
      this.videoCallback = useVideoCallback;
      const version = this.sourceVersion;
      const run = async (timestamp, frame) => {
        this.frameRequest = null;
        if (!this.isCameraActive || document.hidden || version !== this.sourceVersion) return;
        const mediaTime = frame?.mediaTime ?? this.videoEl.currentTime;
        const canDetect = this.worker || (this.faceLandmarker && !this.modeJobs && this.detectorMode === 'VIDEO');
        if (this.videoEl.readyState >= 2 && canDetect && mediaTime !== this.lastVideoTime && timestamp - this.lastInferenceTime >= this.inferenceInterval) {
          this.lastVideoTime = mediaTime;
          const started = performance.now();
          try {
            const results = this.worker ? await this.worker.detect(this.videoEl, timestamp) :
              this.faceLandmarker.detectForVideo(this.videoEl, timestamp);
            if (version !== this.sourceVersion) return;
            this.latestLandmarks = results?.faceLandmarks?.[0] || null;
          } catch {
            if (version !== this.sourceVersion) return;
            this.latestLandmarks = null;
            if (this.worker) {
              this.worker.close();
              this.worker = null;
              this._renderFit();
              this._prepareVideoTracking(version, false).catch(() => this._updateStatusUI());
              return;
            }
          }
          const cost = performance.now() - started;
          this.metrics.inferences++;
          this.metrics.inferenceMs += cost;
          this.metrics.maxInferenceMs = Math.max(this.metrics.maxInferenceMs, cost);
          this.averageInferenceMs = this.averageInferenceMs == null ? cost : this.averageInferenceMs * 0.8 + cost * 0.2;
          if (this.renderer) {
            // Hysteresis avoids reallocating the framebuffer around the threshold.
            if (this.averageInferenceMs > 130) this.renderer.lowPower = true;
            else if (this.averageInferenceMs < 60) this.renderer.lowPower = false;
            document.documentElement.classList.toggle('go03-camera-economy', Boolean(this.renderer.lowPower));
            if (this.worker) this.worker.maxInputEdge = this.renderer.lowPower ? 400 : 640;
          }
          this.lastInferenceTime = timestamp;
          this.inferenceInterval = Math.max(32, Math.min(120, cost * 1.6));
          this._renderFit(performance.now());
          this._updateStatusUI();
        }
        this._scheduleFrame();
      };
      this.frameRequest = useVideoCallback ? this.videoEl.requestVideoFrameCallback(run) : requestAnimationFrame(run);
    }

    _cancelFrame() {
      if (this.frameRequest == null) return;
      if (this.videoCallback) this.videoEl.cancelVideoFrameCallback(this.frameRequest);
      else cancelAnimationFrame(this.frameRequest);
      this.frameRequest = null;
    }

    _cancelFitAnimation() {
      if (this.fitAnimation != null) cancelAnimationFrame(this.fitAnimation);
      this.fitAnimation = null;
    }

    _renderFit(timestamp = performance.now()) {
      this._cancelFitAnimation();
      if (!this.renderer || !this.viewport || document.hidden) return;
      if (!this.latestLandmarks || this.isBareFaceActive) {
        this.fit = null;
        this.renderer.clear();
        return;
      }
      const fitting = global.EyeKartVTOFit;
      const frame = this._selectedFrame();
      const source = this.isCameraActive ? this.videoEl : this.portrait;
      const sourceWidth = source?.videoWidth || source?.naturalWidth;
      const sourceHeight = source?.videoHeight || source?.naturalHeight;
      const { width, height } = this.viewport.getBoundingClientRect();
      if (!fitting || !frame || !sourceWidth || !sourceHeight || !width || !height) return;
      const projection = fitting.createProjection({ sourceWidth, sourceHeight, width, height, mirror: this.isMirrored });
      const next = fitting.fitFace(this.latestLandmarks, projection, frame);
      if (!next) {
        this.fit = null;
        this.renderer.clear();
        return;
      }
      next.y += this.verticalOffsetMm * next.pxPerMm;
      const occlusion = { landmarks: this.latestLandmarks, projection };
      const paint = now => {
        this.fitAnimation = null;
        if (!this.renderer || document.hidden) return;
        this.fit = this.isCameraActive ? fitting.smoothFit(this.fit, next, now - this.lastFitAt) : next;
        this.lastFitAt = now;
        const start = performance.now();
        if (!this.renderer.render(this.fit, width, height, occlusion)) return;
        this.metrics.renders++;
        // Settle significant movement on display ticks between camera inferences.
        // Still photos, stationary faces and slow renders need no extra draws.
        const residualPx = Math.max(Math.hypot(next.x - this.fit.x, next.y - this.fit.y),
          Math.abs(next.frameWidth - this.fit.frameWidth),
          next.frameWidth * Math.hypot(...next.basis.forward.map((v, i) => v - this.fit.basis.forward[i])),
          next.frameWidth * Math.hypot(...next.basis.right.map((v, i) => v - this.fit.basis.right[i])));
        if (this.isCameraActive && residualPx > 0.6 && now - timestamp < 90 && !this.renderer.lowPower && performance.now() - start < 20) {
          this.fitAnimation = requestAnimationFrame(paint);
        }
      };
      paint(timestamp);
    }

    // Legacy collection thumbnails still use this deliberately approximate 2D path.
    _drawEyewear(ctx, width, height) {
      const s = this.smoothed;
      const frame = (global.CatalogService && global.CatalogService.getBySku(this.activeSku)) || {
        shape: 'round',
        frameTotalWidth: 136,
        lensWidth: 50,
        lensHeight: 44,
        bridge: 19
      };

      // Calculate anchor point in pixel space
      const yawRad = this.pose ? this.pose.yawRad : 0;
      const renderX = ((this.isMirrored ? (1 - s.midX) : s.midX) * width) + Math.sin(yawRad) * width * 0.012;
      const renderY = (s.midY * height) + (this.verticalOffsetMm * 3);

      // Frame scale proportional to measured inter-pupillary distance
      // Base calibration: at standard reference distance, inter-eye distance is ~0.173 of viewport
      const baseDistPx = 0.173 * width;
      const scaleFactor = Math.max(0.4, Math.min(2.5, s.interEyeDist / baseDistPx));

      // Per-SKU calibrated geometry (was: hardcoded 190px width / 26px bridge
      // for every frame). The legacy 190px base was tuned on a ~136mm frame;
      // other SKUs now scale by their catalog frameTotalWidth, and the bridge
      // uses the catalog bridge as a proportion of total width. This is
      // RELATIVE calibration between SKUs — absolute fit still depends on
      // the wearer's real PD, which is not measured here.
      const totalWmm = frame.frameTotalWidth || (2 * (frame.lensWidth || 50) + (frame.bridge || 19) + 12);
      const widthRatio = totalWmm / 136;
      // Perspective foreshortening when the head turns: a real frame's
      // projected width narrows roughly with cos(yaw).
      const yawNarrow = Math.max(0.55, Math.cos(yawRad || 0));
      const frameWidth = 190 * scaleFactor * widthRatio * yawNarrow;
      const frameHeight = (frame.lensHeight / frame.lensWidth) * (frameWidth / yawNarrow * 0.44);
      const halfWidth = frameWidth / 2;
      const halfHeight = frameHeight / 2;
      const bridgeWidth = (190 * scaleFactor * widthRatio) * ((frame.bridge || 19) / totalWmm);
      const lensRadius = (halfWidth - bridgeWidth / 2) / 2;

      // Colorway finish palette
      const finishColor = this._getFinishHex(this.activeVariant);

      ctx.save();
      ctx.translate(renderX, renderY);
      ctx.rotate(this.isMirrored ? -s.rollRad : s.rollRad);

      // 1. Lenses with Equatorial Anti-Reflective Sheen
      const leftLensX = halfWidth - lensRadius;
      const rightLensX = -halfWidth + lensRadius;
      const lensY = 0;

      [leftLensX, rightLensX].forEach(lx => {
        ctx.save();
        ctx.beginPath();
        if (frame.shape === 'octagonal') {
          this._drawOctagon(ctx, lx, lensY, lensRadius, frameHeight * 0.48);
        } else if (frame.shape === 'aviator') {
          this._drawAviator(ctx, lx, lensY, lensRadius, frameHeight * 0.52);
        } else {
          ctx.ellipse(lx, lensY, lensRadius, frameHeight * 0.46, 0, 0, Math.PI * 2);
        }
        ctx.closePath();

        // Lens transparency and subtle tint
        ctx.fillStyle = 'rgba(235, 245, 255, 0.10)';
        ctx.fill();

        // Anti-Reflective Crizal Glare Coat Reflex
        if (this.isAntiReflect) {
          const reflexGrad = ctx.createLinearGradient(lx - lensRadius, lensY - lensRadius, lx + lensRadius, lensY + lensRadius);
          reflexGrad.addColorStop(0, 'rgba(6, 182, 212, 0.14)'); // Equatorial Cyan Reflex
          reflexGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.04)');
          reflexGrad.addColorStop(1, 'rgba(147, 51, 234, 0.08)'); // High-index violet bloom
          ctx.fillStyle = reflexGrad;
          ctx.fill();
        } else {
          // Specular Glare Flare
          const glareGrad = ctx.createLinearGradient(lx - lensRadius, lensY - lensRadius, lx, lensY);
          glareGrad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
          glareGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = glareGrad;
          ctx.fill();
        }
        ctx.restore();
      });

      // 2. High-Precision Titanium/Acetate Frame Rims
      ctx.lineWidth = 3 * scaleFactor;
      ctx.strokeStyle = finishColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Subtle drop shadow under frame
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 6 * scaleFactor;
      ctx.shadowOffsetY = 2 * scaleFactor;

      [leftLensX, rightLensX].forEach(lx => {
        ctx.beginPath();
        if (frame.shape === 'octagonal') {
          this._drawOctagon(ctx, lx, lensY, lensRadius, frameHeight * 0.48);
        } else if (frame.shape === 'aviator') {
          this._drawAviator(ctx, lx, lensY, lensRadius, frameHeight * 0.52);
        } else {
          ctx.ellipse(lx, lensY, lensRadius, frameHeight * 0.46, 0, 0, Math.PI * 2);
        }
        ctx.stroke();
      });

      // 3. Nose Bridge Architecture
      ctx.beginPath();
      ctx.moveTo(-bridgeWidth / 2, -2 * scaleFactor);
      ctx.quadraticCurveTo(0, -10 * scaleFactor, bridgeWidth / 2, -2 * scaleFactor);
      ctx.stroke();

      // For Aviator: Top Brow Bar
      if (frame.shape === 'aviator') {
        ctx.beginPath();
        ctx.moveTo(-halfWidth + 10 * scaleFactor, -frameHeight * 0.46);
        ctx.lineTo(halfWidth - 10 * scaleFactor, -frameHeight * 0.46);
        ctx.stroke();
      }

      // 4. Temple Hinges + temple-arm stubs. In 2D these can only suggest
      // the temple going back toward the ear: length is proportional to the
      // frame width, and the far segment angles away on the side the head
      // is turning toward (yaw-aware), instead of the old fixed 12px ticks.
      const stub = frameWidth * 0.11;
      const templeDrop = stub * 0.35 * (1 + Math.abs(yawRad || 0));
      ctx.beginPath();
      ctx.moveTo(-halfWidth, -4 * scaleFactor);
      ctx.lineTo(-halfWidth - stub, -2 * scaleFactor);
      ctx.lineTo(-halfWidth - stub * 1.35, -2 * scaleFactor + templeDrop * ((yawRad || 0) < 0 ? 1.6 : 0.7));
      ctx.moveTo(halfWidth, -4 * scaleFactor);
      ctx.lineTo(halfWidth + stub, -2 * scaleFactor);
      ctx.lineTo(halfWidth + stub * 1.35, -2 * scaleFactor + templeDrop * ((yawRad || 0) > 0 ? 1.6 : 0.7));
      ctx.stroke();

      // 5. Nose Pads
      ctx.lineWidth = 1.5 * scaleFactor;
      ctx.strokeStyle = '#FFFFFF';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      [-bridgeWidth * 0.4, bridgeWidth * 0.4].forEach(px => {
        ctx.beginPath();
        ctx.ellipse(px, 6 * scaleFactor, 2.5 * scaleFactor, 5 * scaleFactor, 0.2 * (px > 0 ? 1 : -1), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      ctx.restore();
    }

    _drawOctagon(ctx, cx, cy, rx, ry) {
      const step = (Math.PI * 2) / 8;
      for (let i = 0; i < 8; i++) {
        const theta = i * step - Math.PI / 8;
        const x = cx + rx * Math.cos(theta);
        const y = cy + ry * Math.sin(theta);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }

    _drawAviator(ctx, cx, cy, rx, ry) {
      ctx.beginPath();
      ctx.moveTo(cx - rx, cy - ry * 0.7);
      ctx.lineTo(cx + rx, cy - ry * 0.7);
      ctx.bezierCurveTo(cx + rx * 1.1, cy + ry * 0.2, cx + rx * 0.6, cy + ry, cx, cy + ry * 0.9);
      ctx.bezierCurveTo(cx - rx * 0.6, cy + ry, cx - rx * 1.1, cy + ry * 0.2, cx - rx, cy - ry * 0.7);
      ctx.closePath();
    }

    _getFinishHex(finishName) {
      const map = {
        'Brushed Champagne Titanium': '#E5D7B7',
        'Champagne Gold': '#E5C158',
        'Matte Obsidian Black': '#202224',
        'Rift Rose Gold': '#E0A899',
        'Raw Matte Silver': '#D1D5DB',
        'Matte Platinum': '#D5D8DC',
        'Havana Tortoise & Rose Titanium': '#6B3E11'
      };
      return map[finishName] || '#E5D7B7';
    }

    _bindCameraControls(dom) {
      const mirrorToggle = document.querySelector(dom.toggleMirrorFeed || '#toggleMirrorFeed');
      if (mirrorToggle && !mirrorToggle.__eyekart_bound) {
        mirrorToggle.__eyekart_bound = true;
        mirrorToggle.addEventListener('click', () => {
          this.isMirrored = !this.isMirrored;
          if (this.videoEl) {
            this.videoEl.style.transform = this.isMirrored ? 'scaleX(-1)' : 'none';
          }
          const arModelFace = document.getElementById('arModelFace');
          if (arModelFace) {
            arModelFace.style.transform = this.isMirrored ? 'scaleX(-1)' : 'none';
          }
          mirrorToggle.classList.toggle('text-cyan-accent', this.isMirrored);
          mirrorToggle.setAttribute('aria-pressed', String(this.isMirrored));
          this.fit = null;
          this._renderFit();
        });
      }

      // Start / stop camera and photo-upload controls. QA8: these are the
      // ONLY paths that start the camera — an explicit tap on "Start
      // camera" (#vtoStartCamera / #vtoStartCameraDock). init() never
      // starts it. The buttons also let the user retry after a denial,
      // stop the camera, or upload a photo instead — so the page is usable
      // even where there is no camera.
      const startBtn = document.getElementById('vtoStartCamera');
      if (startBtn && !startBtn.__eyekart_bound) {
        startBtn.__eyekart_bound = true;
        startBtn.addEventListener('click', () => this.startCamera());
      }
      const startDock = document.getElementById('vtoStartCameraDock');
      if (startDock && !startDock.__eyekart_bound) {
        startDock.__eyekart_bound = true;
        startDock.addEventListener('click', () => this.startCamera());
      }
      const stopDock = document.getElementById('vtoStopCameraDock');
      if (stopDock && !stopDock.__eyekart_bound) {
        stopDock.__eyekart_bound = true;
        stopDock.addEventListener('click', () => this.stopCamera());
      }
      const photoInput = document.getElementById('vtoPhotoInput');
      const openPicker = () => { if (photoInput) photoInput.click(); };
      const uploadBtn = document.getElementById('vtoUploadPhoto');
      if (uploadBtn && !uploadBtn.__eyekart_bound) {
        uploadBtn.__eyekart_bound = true;
        uploadBtn.addEventListener('click', openPicker);
      }
      const uploadDock = document.getElementById('vtoUploadPhotoDock');
      if (uploadDock && !uploadDock.__eyekart_bound) {
        uploadDock.__eyekart_bound = true;
        uploadDock.addEventListener('click', openPicker);
      }
      if (photoInput && !photoInput.__eyekart_bound) {
        photoInput.__eyekart_bound = true;
        photoInput.addEventListener('change', () => {
          const file = photoInput.files && photoInput.files[0];
          if (file) this.loadPhotoFile(file);
          photoInput.value = '';
        });
      }
    }

    _bindBareFaceComparison(dom) {
      const toggleBare = document.querySelector(dom.toggleBareFace || '#toggleBareFace');
      const bareFaceNotice = document.getElementById('bareFaceNotice');
      if (!toggleBare || toggleBare.__eyekart_bare_bound) return;
      toggleBare.__eyekart_bare_bound = true;

      toggleBare.addEventListener('click', () => {
        this.isBareFaceActive = !this.isBareFaceActive;
        toggleBare.setAttribute('aria-pressed', String(this.isBareFaceActive));
        bareFaceNotice?.classList.toggle('hidden', !this.isBareFaceActive);
        bareFaceNotice?.classList.toggle('flex', this.isBareFaceActive);
        this._renderFit();
        this._updateStatusUI();
      });
    }

    _bindOffsetSlider(dom) {
      const slider = document.querySelector(dom.verticalOffsetSlider || '#verticalOffsetSlider');
      const readout = document.querySelector(dom.offsetValue || '#offsetValue');
      if (!slider || slider.__eyekart_slider_bound) return;
      slider.__eyekart_slider_bound = true;

      slider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value) || 0;
        this.verticalOffsetMm = val;
        if (readout) {
          readout.textContent = val ? (val > 0 ? '+' : '') + val.toFixed(1) : 'Centered';
        }
        this.fit = null;
        this._renderFit();
      });
    }

    _bindAntiReflectToggle(dom) {
      const btn = document.querySelector(dom.toggleAntiReflect || '#toggleAntiReflect');
      if (!btn || btn.__eyekart_ar_bound) return;
      btn.__eyekart_ar_bound = true;

      btn.addEventListener('click', () => {
        this.isAntiReflect = !this.isAntiReflect;
        btn.classList.toggle('text-cyan-accent', this.isAntiReflect);
        btn.classList.toggle('text-optical-white/50', !this.isAntiReflect);
        if (global.EyeKartStore) {
          global.EyeKartStore.showToast(
            this.isAntiReflect ? 'Crizal Sapphire anti-glare coat active' : 'Glare coat disabled (specular reflection preview)',
            'lens_blur'
          );
        }
      });
    }

    _bindLightingModes(dom) {
      const btnOffice = document.querySelector(dom.btnLightOffice || '#btnLightOffice');
      const btnSun = document.querySelector(dom.btnLightSun || '#btnLightSun');
      const btnSunset = document.querySelector(dom.btnLightSunset || '#btnLightSunset');
      const lightingLayer = document.querySelector(dom.lightingLayer || '#lightingLayer');

      const presets = [
        { btn: btnOffice, mode: 'office', color: 'transparent' },
        { btn: btnSun, mode: 'sun', color: 'rgba(6, 182, 212, 0.08)' },
        { btn: btnSunset, mode: 'sunset', color: 'rgba(255, 183, 125, 0.16)' }
      ];

      presets.forEach(({ btn, mode, color }) => {
        if (!btn || btn.__eyekart_bound) return;
        btn.__eyekart_bound = true;
        btn.addEventListener('click', () => {
          this.lightingMode = mode;
          if (lightingLayer) lightingLayer.style.backgroundColor = color;
          presets.forEach(p => {
            if (p.btn) {
              p.btn.className = (p.mode === mode)
                ? 'px-2.5 py-1 rounded-full text-xs font-label-sm transition-all bg-optical-white/20 text-on-primary font-bold hover:bg-optical-white/30'
                : 'px-2.5 py-1 rounded-full text-xs font-label-sm transition-all text-optical-white/70 hover:text-on-primary hover:bg-optical-white/20';
            }
          });
        });
      });
    }

    _bindFinishSwatches(dom) {
      const swatches = document.querySelectorAll(dom.finishSwatches || '.finish-swatch');
      const finishLabel = document.querySelector(dom.currentFinishLabel || '#currentFinishLabel');

      swatches.forEach(swatch => {
        if (swatch.__eyekart_swatch_bound) return;
        swatch.__eyekart_swatch_bound = true;
        swatch.addEventListener('click', () => {
          const finish = swatch.getAttribute('data-finish') || swatch.getAttribute('title') || 'Brushed Champagne Titanium';
          this.activeVariant = finish;
          if (finishLabel) finishLabel.textContent = finish;
          swatches.forEach(s => s.classList.remove('scale-110', 'ring-2', 'ring-primary'));
          swatch.classList.add('scale-110');
          swatches.forEach(item => item.setAttribute('aria-pressed', String(item === swatch)));
          document.querySelectorAll('[data-vto-selected-product]').forEach(link => { link.dataset.variant = finish; });
          global.EyeKartStore?.setActiveVariant(finish);
          if (this.mediaMode !== 'idle') this._selectAsset();
        });
      });
    }

    _bindFrameSwitcher(dom) {
      const frameCards = document.querySelectorAll(dom.frameCards || '.frame-selector-card');
      frameCards.forEach(card => {
        if (card.__eyekart_bound) return;
        card.__eyekart_bound = true;
        card.addEventListener('click', () => {
          const textSku = card.textContent.match(/EK-\d+/)?.[0];
          let sku = card.getAttribute('data-vto-sku') || card.getAttribute('data-sku') || textSku;
          if (!sku) {
            if (card.textContent.includes('Mara Round')) sku = 'EK-612';
            else if (card.textContent.includes('Karen Aviator')) sku = 'EK-915';
            else if (card.textContent.includes('Muthaiga')) sku = 'EK-102';
            else sku = 'EK-902';
          }
          this.activeSku = sku;
          if (global.EyeKartStore) {
            global.EyeKartStore.setSelectedSku(sku);
            const frame = global.CatalogService?.getBySku(sku);
            if (frame && frame.variants && frame.variants[0]) {
              this.activeVariant = frame.variants[0].name;
              global.EyeKartStore.setActiveVariant(frame.variants[0].name);
            }
          }
          frameCards.forEach(c => {
            c.classList.remove('bg-optical-white/20');
            c.classList.add('bg-optical-white/5');
          });
          card.classList.add('bg-optical-white/20');
          card.classList.remove('bg-optical-white/5');

          frameCards.forEach(item => item.setAttribute('aria-pressed', String(item === card)));
          this.fit = null;
          this._updateProductPanel(sku);
          if (this.mediaMode !== 'idle') this._selectAsset();
        });
      });
    }

    _updateProductPanel(sku) {
      const frame = this._selectedFrame();
      const details = document.querySelector('.go03-vto-details');
      if (!frame) {
        if (details) details.hidden = true;
        return;
      }
      if (details) details.hidden = false;
      for (const action of details?.querySelectorAll('[data-ek-sku]') || []) action.dataset.ekSku = sku;

      if (!frame.variants?.some(variant => variant.name === this.activeVariant)) {
        this.activeVariant = frame.variants?.[0]?.name || '';
      }
      const variants = document.querySelector('[data-vto-finishes]');
      if (variants) {
        variants.replaceChildren(...(frame.variants || []).map(variant => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'finish-swatch';
          button.dataset.finish = variant.name;
          button.title = variant.name;
          button.setAttribute('aria-label', variant.name);
          button.setAttribute('aria-pressed', String(variant.name === this.activeVariant));
          button.style.setProperty('--vto-finish', variant.colorHex || '#222');
          return button;
        }));
        const label = document.getElementById('currentFinishLabel');
        if (label) label.textContent = this.activeVariant;
        this._bindFinishSwatches({});
      }
      document.querySelectorAll('[data-vto-selected-product]').forEach(link => {
        link.dataset.sku = sku;
        link.dataset.variant = this.activeVariant;
      });

      // Update Frame Title
      const titleEl = document.querySelector('h2.font-headline-md');
      if (titleEl) {
        titleEl.textContent = `${frame.name} ${frame.sku}`;
      }

      // Update Silhouette Subtitle
      const subtitleEl = document.querySelector('h2.font-headline-md + span');
      if (subtitleEl) {
        subtitleEl.textContent = `${frame.material} • ${frame.shape.toUpperCase()}`;
      }

      // Update Price
      const priceContainer = document.querySelector('.font-display-lg');
      if (priceContainer) {
        priceContainer.textContent = `KSh ${Number(frame.price).toLocaleString()}`;
      }
      const comparePriceEl = document.querySelector('.font-display-lg + span.line-through');
      if (comparePriceEl) {
        if (frame.compareAtPrice) {
          comparePriceEl.textContent = `KSh ${Number(frame.compareAtPrice).toLocaleString()}`;
          comparePriceEl.style.display = 'inline';
        } else {
          comparePriceEl.style.display = 'none';
        }
      }

      // Update Dimension Strip
      const specStrip = document.querySelector('.p-3.bg-surface-cream .font-data-metric');
      if (specStrip) {
        specStrip.innerHTML = `<span>Lens ${frame.lensWidth}mm</span><span class="text-outline">•</span><span>Bridge ${frame.bridge}mm</span><span class="text-outline">•</span><span>Temple ${frame.temple}mm</span>`;
      }
    }

    _bindSnapshot(dom) {
      const snapBtn = document.querySelector(dom.btnCaptureSnapshot || '#btnCaptureSnapshot');
      if (!snapBtn || snapBtn.__eyekart_bound) return;
      snapBtn.__eyekart_bound = true;

      snapBtn.addEventListener('click', () => {
        this._captureSnapshot();
      });
    }

    _captureSnapshot() {
      const toast = document.getElementById('snapshotSuccessToast');

      // Trigger realistic camera shutter flash animation
      const flash = document.getElementById('vto-snapshot-flash');
      if (flash) {
        flash.classList.add('active');
        setTimeout(() => flash.classList.remove('active'), 250);
      }

      const source = this.isCameraActive ? this.videoEl : this.mediaMode === 'photo' ? this.portrait : null;
      const sourceWidth = source?.videoWidth || source?.naturalWidth;
      const sourceHeight = source?.videoHeight || source?.naturalHeight;
      const bounds = this.viewport?.getBoundingClientRect();
      if (!sourceWidth || !sourceHeight || !bounds?.width || !bounds.height) {
        global.EyeKartStore?.showToast('Start the camera or choose a photo before saving a snapshot.', 'info');
        return;
      }
      const scale = Math.min(2, 1280 / Math.max(bounds.width, bounds.height));
      const offscreen = document.createElement('canvas');
      const w = offscreen.width = Math.round(bounds.width * scale);
      const h = offscreen.height = Math.round(bounds.height * scale);
      const ctx = offscreen.getContext('2d');
      const cover = Math.max(w / sourceWidth, h / sourceHeight);
      const sw = sourceWidth * cover;
      const sh = sourceHeight * cover;
      ctx.save();
      if (this.isMirrored) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, (w - sw) / 2, (h - sh) / 2, sw, sh);
      ctx.restore();
      this.renderer?.drawSnapshot(ctx, 0, 0, w, h);

      // 3. Brand Watermark Seal
      ctx.fillStyle = 'rgba(17, 20, 24, 0.75)';
      const sealX = Math.max(0, w - 380);
      ctx.fillRect(sealX, h - 55, Math.min(w, 360), 40);
      ctx.fillStyle = '#06B6D4';
      ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Spexlens Nairobi Atelier • AR Try-On', sealX + 12, h - 35);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '11px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${this.activeSku} (${this.activeVariant})`, sealX + 12, h - 22);

      // 4. Trigger Real Download
      let downloaded = false;
      try {
        const dataUrl = offscreen.toDataURL('image/jpeg', 0.92);
        const link = document.createElement('a');
        link.download = `Spexlens_${this.activeSku}_${this.activeVariant.replace(/\s+/g, '_')}_TryOn.jpg`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        link.remove();
        downloaded = true;
      } catch (e) {
        console.warn('[EyeKart VTO] Snapshot download restricted by browser context:', e);
      }

      // 5. Toast Feedback — success ONLY when a file was actually saved.
      // QA9: before this, the success toast showed even when toDataURL
      // threw (a cross-origin portrait taints the canvas and makes
      // toDataURL throw SecurityError), so the shopper was told the
      // snapshot was captured when no file was saved. A failed download
      // now shows an honest error instead — never the success toast.
      if (downloaded) {
        if (toast) {
          toast.classList.remove('translate-y-24', 'opacity-0');
          toast.classList.add('translate-y-0', 'opacity-100');
          setTimeout(() => {
            toast.classList.remove('translate-y-0', 'opacity-100');
            toast.classList.add('translate-y-24', 'opacity-0');
          }, 3200);
        }
        if (global.EyeKartStore) {
          global.EyeKartStore.showToast(`AR Snapshot captured for ${this.activeSku}`, 'photo_camera');
        }
      } else if (global.EyeKartStore) {
        global.EyeKartStore.showToast('Snapshot could not be saved — this image cannot be captured as a file. Try the live camera instead.', 'info');
      }
    }

    _bindFullscreenToggle(dom) {
      const btn = document.querySelector(dom.toggleFullscreenVTO || '#toggleFullscreenVTO');
      const stage = document.querySelector(dom.viewportStage || '#vtoViewportStage');
      if (!btn || !stage || btn.__eyekart_fs_bound) return;
      btn.__eyekart_fs_bound = true;

      btn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          stage.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      });
    }

    _bindBiometricCalibrator(dom) {
      // Deliberately a no-op since 2026-12-01 (click audit §3, VTO-LIVE
      // L146): the old binding toasted a PD value (~63.5 mm) that was
      // never measured. The Measurement Protocol Info button now navigates
      // to the real PD measurement page via data-path="vto-calibration"
      // (router), and this engine must never state a PD that was not
      // measured. Kept as an empty method so init() stays unchanged.
    }

    /* ---------------- PD measurement (PD calibration page) ----------------
     * Real camera-based pupillary-distance measurement.
     * How it works: the MediaPipe Face Landmarker (478 points) finds the
     * centre of each iris (landmarks 468 = right iris centre, 473 = left
     * iris centre). The distance between the two iris centres, in video
     * pixels, is the PD in pixels. Pixels are converted to millimetres
     * using the wearer's own iris diameter in the SAME frame as the scale
     * reference: the average human iris is ~11.7 mm across, so
     *   mm per pixel = 11.7 / measured iris diameter in pixels
     *   PD (mm)     = iris-centre distance in pixels x mm per pixel
     * Monocular PDs (OD/OS) are the horizontal distances from each iris
     * centre to the nasion (landmark 168, the bridge of the nose).
     * Several frames are sampled over up to ~5 seconds and the median
     * sample is used, so one bad frame cannot skew the result. This is
     * a non-clinical estimate, not a clinical measurement.
     * ------------------------------------------------------------------ */

    /**
     * Pure measurement math, kept separate from camera handling so it can
     * be unit-tested with stubbed landmarks. `landmarks` are MediaPipe
     * normalized coordinates (0..1 of the video frame); `videoWidth` /
     * `videoHeight` are the frame size in pixels. Returns
     * { pdMm, odMm, osMm, irisDiameterPx } (all rounded to 0.5 mm / 0.1 px)
     * or null when the landmarks are unusable (no face, iris too small to
     * trust as a scale, or a result outside the plausible human range).
     */
    computePdFromLandmarks(landmarks, videoWidth, videoHeight) {
      if (!landmarks || landmarks.length < 478 || !videoWidth || !videoHeight) return null;
      const px = (i) => {
        const p = landmarks[i];
        if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return null;
        return { x: p.x * videoWidth, y: p.y * videoHeight };
      };
      const dist = (a, b) => (a && b) ? Math.hypot(a.x - b.x, a.y - b.y) : NaN;
      const rightCentre = px(468); // right iris centre
      const leftCentre = px(473); // left iris centre
      const nasion = px(168); // bridge of the nose (monocular-PD midline)
      if (!rightCentre || !leftCentre || !nasion) return null;
      // Iris diameters: right iris boundary 469-472, left iris 474-477.
      // Each diameter is the mean of its horizontal and vertical spans,
      // so the scale does not depend on which pair is horizontal.
      const rightIris = (dist(px(469), px(471)) + dist(px(470), px(472))) / 2;
      const leftIris = (dist(px(474), px(476)) + dist(px(475), px(477))) / 2;
      const irisPx = (rightIris + leftIris) / 2;
      if (!irisPx || !(irisPx >= 4) || Number.isNaN(irisPx)) return null;
      const mmPerPx = 11.7 / irisPx; // average human iris diameter = 11.7 mm
      const pdMm = dist(rightCentre, leftCentre) * mmPerPx;
      const odMm = Math.abs(rightCentre.x - nasion.x) * mmPerPx;
      const osMm = Math.abs(leftCentre.x - nasion.x) * mmPerPx;
      // Plausibility guard: reject frames where the face is too far, too
      // close, turned away, or the landmarks are garbage.
      if (!(pdMm >= 45 && pdMm <= 85)) return null;
      if (!(odMm >= 20 && odMm <= 45 && osMm >= 20 && osMm <= 45)) return null;
      const roundHalf = (v) => Math.round(v * 2) / 2;
      return {
        pdMm: roundHalf(pdMm),
        odMm: roundHalf(odMm),
        osMm: roundHalf(osMm),
        irisDiameterPx: Math.round(irisPx * 10) / 10
      };
    }

    _waitForPdVideo(video, timeoutMs) {
      return new Promise((resolve, reject) => {
        const deadline = Date.now() + (timeoutMs || 8000);
        const check = () => {
          if (video.readyState >= 2 && video.videoWidth > 0) return resolve();
          if (Date.now() > deadline) return reject(new Error('Camera video did not start'));
          setTimeout(check, 100);
        };
        check();
      });
    }

    _stopPdStream() {
      if (this._pdStream) {
        this._pdStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        this._pdStream = null;
      }
    }

    /**
     * Run a real PD measurement on the PD calibration page. Called from
     * the page's "Dual AI Iris Calibrator" tab and its "Start iris scan"
     * button. Shows a live "measuring…" state, then writes the measured
     * PD into the page and the store. On ANY failure — camera denied,
     * no camera, MediaPipe failed to load, or no clear view of both eyes
     * — it stops the camera, restores the portrait, and falls back to the
     * manual-entry form, leaving the 63.5 mm labelled as an estimate
     * ("Estimate — not measured"). It never reports a made-up PD.
     */
    async startPdMeasurement() {
      if (this._pdMeasuring) return;
      if (typeof document === 'undefined') return;
      const video = document.getElementById('pdCameraFeed');
      const portrait = document.getElementById('pdPortraitImg');
      if (!video) {
        // Not on the PD page (or the page has no camera view): do nothing.
        return;
      }
      this._pdMeasuring = true;
      const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
      };
      try {
        setText('pdScanStatusTitle', 'Measuring your PD…');
        setText('pdScanStatusText', 'Starting the camera — look straight at the camera and hold still.');
        await this._initMediaPipe();
        // QA11: _initMediaPipe() now returns the shared load promise, so
        // the await above already waited for the model; keep the poll as
        // a safety net for a load started by another gesture.
        let waitedMs = 0;
        while (!this.faceLandmarker && this.modelLoading && waitedMs < 20000) {
          await new Promise(r => setTimeout(r, 250));
          waitedMs += 250;
        }
        if (!this.faceLandmarker) throw new Error('Face landmark model did not load');
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera is not available in this browser');
        }
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
          });
        } catch (constraintErr) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        this._pdStream = stream;
        video.srcObject = stream;
        if (portrait) portrait.classList.add('hidden');
        video.classList.remove('hidden');
        try { await video.play(); } catch (playErr) { /* autoplay policy: stream still runs muted */ }
        await this._waitForPdVideo(video);

        setText('pdScanStatusText', 'Hold still and look straight at the camera — measuring both eyes…');
        const samples = [];
        const startedAt = performance.now();
        while (performance.now() - startedAt < 5000 && samples.length < 12) {
          await new Promise(r => setTimeout(r, 120));
          if (!video.videoWidth) continue;
          try {
            const results = this.faceLandmarker.detectForVideo(video, performance.now());
            const m = (results && results.faceLandmarks && results.faceLandmarks[0])
              ? this.computePdFromLandmarks(results.faceLandmarks[0], video.videoWidth, video.videoHeight)
              : null;
            if (m) samples.push(m);
          } catch (inferErr) { /* transient frame drop — keep sampling */ }
        }
        this._stopPdStream();
        video.classList.add('hidden');
        video.srcObject = null;
        if (portrait) portrait.classList.remove('hidden');
        if (samples.length < 5) {
          throw new Error('Could not get a clear view of both eyes. Try again in brighter light, facing the camera, with glasses off.');
        }
        samples.sort((a, b) => a.pdMm - b.pdMm);
        const median = samples[Math.floor(samples.length / 2)];
        this._applyMeasuredPd(median);
        setText('pdScanStatusTitle', 'PD measured');
        setText('pdScanStatusText', 'Measured ' + median.pdMm.toFixed(1) + ' mm from your camera, using your iris size as the scale. This is a non-clinical estimate — confirm it with an optometrist before ordering prescription lenses.');
      } catch (err) {
        this._stopPdStream();
        video.classList.add('hidden');
        try { video.srcObject = null; } catch (e) {}
        if (portrait) portrait.classList.remove('hidden');
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        setText('pdScanStatusTitle', 'Camera measurement unavailable');
        setText('pdScanStatusText', (denied
          ? 'Camera access was denied, so no measurement ran. '
          : 'Camera measurement could not run (' + (err && err.message ? err.message : 'unknown error') + '). ')
          + 'Enter your PD by hand below — the 63.5 mm shown is an estimate, not a measurement.');
        this._showManualPdFallback();
        console.info('[EyeKart VTO] PD measurement unavailable:', err && (err.name || err.message));
      } finally {
        this._pdMeasuring = false;
      }
    }

    // Write a measured PD into the page readouts and the store, and flip
    // every "Estimate — not measured" label to "Measured".
    _applyMeasuredPd(m) {
      this.calibratedPd = m.pdMm;
      const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
      };
      const setVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = String(v);
      };
      setText('displayPdTotal', m.pdMm.toFixed(1));
      setText('pdOdReadout', m.odMm.toFixed(1) + ' mm');
      setText('pdOsReadout', m.osMm.toFixed(1) + ' mm');
      setText('pdSvgOdText', 'OD: ' + m.odMm.toFixed(1) + 'mm');
      setText('pdSvgOsText', 'OS: ' + m.osMm.toFixed(1) + 'mm');
      setText('pdSvgPdText', 'PD ' + m.pdMm.toFixed(1) + ' mm');
      setText('pdFloorText', 'Total PD: ' + m.pdMm.toFixed(1) + ' mm — measured');
      setText('pdFloorBadge', 'Measured');
      setText('pdConfidenceBadge', 'Measured');
      setText('pdMeasureState', 'Measured from camera');
      setVal('binocularPdInput', m.pdMm.toFixed(1));
      setVal('odInput', m.odMm.toFixed(1));
      setVal('osInput', m.osMm.toFixed(1));
      if (global.EyeKartStore && typeof global.EyeKartStore.saveMeasuredPD === 'function') {
        global.EyeKartStore.saveMeasuredPD(m.pdMm, m.odMm, m.osMm);
      }
      if (global.EyeKartStore) {
        global.EyeKartStore.showToast('PD measured: ' + m.pdMm.toFixed(1) + ' mm (OD ' + m.odMm.toFixed(1) + ' / OS ' + m.osMm.toFixed(1) + ')', 'straighten');
      }
    }

    // Camera/measurement unavailable: show the manual-entry form (which
    // already works) and keep the 63.5 mm labelled as an estimate.
    _showManualPdFallback() {
      if (typeof window !== 'undefined' && typeof window.switchMode === 'function') {
        try { window.switchMode('manual'); } catch (e) {}
      } else {
        const manualBox = document.getElementById('manualPdBox');
        if (manualBox) manualBox.classList.remove('hidden');
      }
    }

    _bindActionButtons(dom) {
      const chooseLensesBtn = document.querySelector('a[data-path="lens-customizer"]');
      if (chooseLensesBtn && !chooseLensesBtn.__eyekart_vto_cta_bound) {
        chooseLensesBtn.__eyekart_vto_cta_bound = true;
        chooseLensesBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          const sku = this.activeSku || 'EK-902';
          const variant = this.activeVariant || '';
          let query = `sku=${encodeURIComponent(sku)}`;
          if (variant) query += `&variant=${encodeURIComponent(variant)}`;
          if (global.EyeKartRouter) {
            global.EyeKartRouter.navigate('lens-customizer', query);
          }
        }, true);
      }
    }

    cleanup() {
      this._stopPdStream();
      this.stopCamera();
    }

  }

  global.EyeKartVTO = new VTOEngine();

})(typeof window !== 'undefined' ? window : this);
