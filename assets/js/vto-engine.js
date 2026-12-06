/**
 * EyeKart Virtual Try-On (VTO) & Real Camera Viewport Controller
 * Real WebCam + Real MediaPipe Face Landmark Tracking + Real Parametric Eyewear Alignment
 * Conforms to Protocol v1.1, Visual Freeze Protocol & Absolute Honesty Rule.
 */
(function (global) {
  'use strict';

  class VTOEngine {
    constructor() {
      this.stream = null;
      this.videoEl = null;
      this.overlayCanvas = null;
      this.overlayCtx = null;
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
        fps: 60,
        latencyMs: 11,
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
      console.info('[EyeKart VTO] Initializing Real Virtual Try-On Engine (MediaPipe Face Landmarker)...');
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
          activeVariant = decodeURIComponent(urlVariant).trim();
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

      // 4. QA8: NEVER start the camera here. The camera starts ONLY after
      // an explicit user tap on "Start camera" (#vtoStartCamera /
      // #vtoStartCameraDock, bound in _bindCameraControls below) — never
      // on page load, even when this page has a camera viewport stage.
      // Before that tap the page shows the honest camera-off state
      // ("Camera off — start the camera or upload a photo") via
      // _updateStatusUI() above. The mobile, split-A/B and PD pages have
      // no viewport and never start the camera from init() either.
      // (EyeKart click audit 2026-12-01, §3 engine finding 1, as amended
      // by QA8 2026-12-03: the viewport guard alone was not enough — the
      // VTO studio page HAS a viewport, so init() used to prompt for
      // camera permission on every load.)
      const hasViewport = !!document.querySelector(DOM.viewportStage || '#vtoViewportStage');
      this._hasViewport = hasViewport;
      this.cameraStatus = 'IDLE';

      // 5. QA11: do NOT load MediaPipe here. init() used to kick off
      // _initMediaPipe() in the background on page entry, which pulled
      // ~15.6 MB (vision_bundle.js + vision_wasm_internal.js/.wasm +
      // face_landmarker.task) on every VTO-family page load whether or
      // not the shopper ever started the try-on (measured 17.65 MB
      // total VTO transfer, 88% of it MediaPipe). QA8 gates the CAMERA
      // behind the Start tap; the MODEL follows the same gate — it loads
      // on the first gesture that needs it (the Start-camera tap, the
      // PD scan tap, photo upload, collection try-on), via the shared
      // _initMediaPipe() promise. The SW (QA3) still precaches the four
      // MediaPipe files at install, so offline VTO is unaffected — only
      // the online fetch timing changes.
      this.modelLoading = false;

      // Cleanup listener on page unload
      if (typeof window !== 'undefined') {
        window.addEventListener('beforeunload', () => this.cleanup());
      }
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

      // Real Overlay Canvas for Eyewear & Dynamic Fitting
      let canvasEl = document.getElementById('vto-overlay-canvas');
      if (!canvasEl) {
        canvasEl = document.createElement('canvas');
        canvasEl.id = 'vto-overlay-canvas';
        canvasEl.className = 'w-full h-full absolute inset-0 pointer-events-none';
        canvasEl.style.position = 'absolute';
        canvasEl.style.inset = '0';
        canvasEl.style.zIndex = '5';
        container.appendChild(canvasEl);
      }
      this.overlayCanvas = canvasEl;
      this.overlayCtx = canvasEl.getContext('2d', { alpha: true });

      // Mount snapshot flash overlay
      let flashEl = document.getElementById('vto-snapshot-flash');
      if (!flashEl) {
        flashEl = document.createElement('div');
        flashEl.id = 'vto-snapshot-flash';
        flashEl.className = 'vto-snapshot-flash';
        container.appendChild(flashEl);
      }

      // Synchronize canvas buffer resolution with container display size
      this._resizeCanvas();
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', () => this._resizeCanvas());
      }
    }

    _resizeCanvas() {
      if (!this.overlayCanvas) return;
      const rect = this.overlayCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round((rect.width || 800) * dpr);
      const height = Math.round((rect.height || 600) * dpr);
      if (this.overlayCanvas.width !== width || this.overlayCanvas.height !== height) {
        this.overlayCanvas.width = width;
        this.overlayCanvas.height = height;
      }
    }

    // QA11: gesture-gated MediaPipe load. Returns ONE shared promise for
    // the in-flight load, so concurrent gestures (Start camera + iris
    // scan + photo upload + collection try-on) all await the same fetch
    // instead of each racing its own. A failed load clears the promise
    // and the flag, so a later gesture can retry; callers that cannot
    // wait (startCamera) catch and proceed without tracking rather than
    // blocking the camera. The PD scanner's poll loop still works: it
    // waits on this.faceLandmarker / this.modelLoading as before.
    // QA9: the shared load has a timeout guard. Before this, a stalled
    // fetch (slow network, hung worker fetch) left the shared promise
    // pending forever: the PD scanner's await never returned, so the
    // page sat on "Measuring your PD…" with no recovery, and no later
    // gesture could retry because the promise was never cleared. The
    // load now rejects after the timeout below, the promise clears (the
    // existing catch), and a later gesture retries. A load that finishes
    // after the timeout still counts — the render loop reads the
    // landmarker directly, so tracking starts the moment the model is
    // ready even if the caller already gave up and showed the retry
    // state. The timeout is overridable (this._mpLoadTimeoutMs, ms) so
    // tests can prove the hang path without waiting 30 real seconds.
    _initMediaPipe() {
      if (this.isModelLoaded) return Promise.resolve();
      if (this._mediaPipePromise) return this._mediaPipePromise;
      this.modelLoading = true;
      this.mediaPipeError = null;
      const load = this._loadMediaPipe();
      load.then(() => {
        this.isModelLoaded = true;
        this.modelLoading = false;
        this.mediaPipeError = null;
        this.classification = 'REAL VTO — MEDIAPIPE FACE TRACKING READY';
        console.info('[EyeKart VTO] MediaPipe Face Landmarker initialized successfully (478-point 3D mesh).');
        this._updateStatusUI();
      }, () => { /* the raced promise below reports the failure; never unhandled */ });
      const timeoutMs = this._mpLoadTimeoutMs || 30000;
      const timeout = new Promise((_, reject) => {
        this._mpLoadTimer = setTimeout(() => {
          this._mpLoadTimer = null;
          reject(new Error('Face tracking model took too long to load (' + Math.round(timeoutMs / 1000) + 's) — check your connection and try again.'));
        }, timeoutMs);
      });
      this._mediaPipePromise = Promise.race([load, timeout]).then(() => {
        // Success is marked on the load handler above; this keeps the
        // raced promise resolved for callers that awaited it.
      }).catch((err) => {
        if (this._mpLoadTimer) { clearTimeout(this._mpLoadTimer); this._mpLoadTimer = null; }
        this._mediaPipePromise = null;
        this.modelLoading = false;
        this.mediaPipeError = err;
        throw err;
      });
      return this._mediaPipePromise;
    }

    async _loadMediaPipe() {
      // Lazy-load MediaPipe Vision bundle script
      if (!global.Vision) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = '/assets/vendor/mediapipe/vision_bundle.js';
          script.async = true;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error('Failed to load /assets/vendor/mediapipe/vision_bundle.js'));
          document.head.appendChild(script);
        });
      }

      const { FilesetResolver, FaceLandmarker } = global.Vision;
      const vision = await FilesetResolver.forVisionTasks('/assets/vendor/mediapipe');

      // Attempt WebGL/GPU delegate; fallback to CPU if unavailable
      try {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/assets/vendor/mediapipe/face_landmarker.task',
            delegate: 'GPU'
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: false,
          // Pose matrix ON (was: false). _updatePoseFromMatrix() consumes it for
          // yaw/pitch-aware rendering; landmark proxies remain as fallback.
          outputFacialTransformationMatrixes: true
        });
      } catch (gpuErr) {
        console.info('[EyeKart VTO] WebGL GPU delegate unavailable for MediaPipe, using CPU delegate.');
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/assets/vendor/mediapipe/face_landmarker.task',
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: true
        });
      }
    }

    async startCamera() {
      // If already active with live tracks, do not restart
      if (this.stream && this.stream.getVideoTracks().some(t => t.readyState === 'live')) {
        this.isCameraActive = true;
        this.cameraStatus = 'ACTIVE';
        return;
      }
      // GAL-1: a second tap while the first request is still pending
      // must not open a second camera stream (the first stream would
      // be overwritten and leaked). The status line below now says
      // "starting" while the browser permission prompt is pending, so
      // the shopper is not left staring at "Camera: off".
      if (this.cameraStatus === 'STARTING') return;
      const arModelFace = document.getElementById('arModelFace');
      this.cameraStatus = 'STARTING';
      this._updateStatusUI();

      // QA11: the model loads on this tap, not on page entry (see init()
      // step 5) — but it loads IN PARALLEL with the camera, never ahead
      // of it. Awaiting the ~16 MB model download before showing the
      // camera would delay camera feedback by seconds on a slow
      // connection (and would hang startCamera() outright in the QA8
      // jsdom harness, where the injected vision_bundle.js script never
      // loads). The render loop is null-landmarker-safe and picks up
      // face tracking the moment the model is ready — exactly as it did
      // before, when init()'s background load was slow or failed.
      this._initMediaPipe().catch((mpErr) => {
        console.warn('[EyeKart VTO] MediaPipe did not load; camera runs without face tracking.', mpErr);
        // QA9: a failed model load is visible state, not a console-only
        // warning. The camera still goes live, but the fit line must say
        // tracking is unavailable instead of inviting the shopper to move
        // their face into frame as if tracking will engage, and the Start
        // control stays available so stopping + starting again retries
        // the load (the shared promise clears on failure — see above).
        this.mediaPipeError = mpErr;
        this._updateStatusUI();
        // If the camera is already live, the "frame follows your face"
        // toast has already shown — correct it now. If the camera is not
        // live yet, the success branch below reads the recorded error
        // and toasts honestly instead, so this path stays silent.
        if (this.isCameraActive && global.EyeKartStore) {
          global.EyeKartStore.showToast('Face tracking unavailable — the camera is live but no frame is placed. Tap Stop, then Start again to retry.', 'info');
        }
      });

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera API (getUserMedia) not supported in this browser');
        }

        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 1280 },
              height: { ideal: 720 }
            }
          });
        } catch (constraintErr) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        this.stream = stream;

        if (this.videoEl) {
          this.videoEl.srcObject = this.stream;
          try {
            await this.videoEl.play();
          } catch (playErr) {
            // Autoplay policy: video will stream muted
          }
          this.videoEl.classList.remove('hidden');
          if (arModelFace) arModelFace.classList.add('hidden');
          this.isCameraActive = true;
          this.cameraStatus = 'ACTIVE';
          this.cameraUnavailable = false;
          this.classification = 'PASS — PHASE 4.2 REAL VTO COMPLETE';
          this._updateStatusUI();
        }

        if (global.EyeKartStore) {
          // QA9: when the model failed to load, the "frame follows your
          // face" claim would be false — no landmarks means no frame is
          // drawn at all. Toast the honest state instead; the fit line
          // (see the status UI) carries the retry path.
          global.EyeKartStore.showToast(
            this.mediaPipeError
              ? 'Live camera on — face tracking did not load, so no frame is placed yet. Tap Stop, then Start again to retry.'
              : 'Live camera on — the frame follows your face.',
            'videocam');
        }

        // Start real-time tracking animation loop
        this._startRenderLoop();

      } catch (err) {
        console.info('[EyeKart VTO] Camera access denied or unavailable; showing the sample portrait fallback.', err.name || err.message);
        this.cameraStatus = 'DENIED';
        this.cameraUnavailable = true;
        this.useFallbackPortrait();
      }
    }

    async detectImage(source) {
      if (!this.faceLandmarker) return null;
      try {
        await this.faceLandmarker.setOptions({ runningMode: 'IMAGE' });
        const results = this.faceLandmarker.detect(source);
        await this.faceLandmarker.setOptions({ runningMode: 'VIDEO' });
        return results;
      } catch (err) {
        console.warn('[EyeKart VTO] detectImage error:', err);
        try { await this.faceLandmarker.setOptions({ runningMode: 'VIDEO' }); } catch (e) {}
        return null;
      }
    }

    useFallbackPortrait() {
      this.isCameraActive = false;
      if (this.videoEl) {
        this.videoEl.classList.add('hidden');
        if (this.stream) {
          this.stream.getTracks().forEach(t => t.stop());
          this.stream = null;
        }
      }

      const arModelFace = document.getElementById('arModelFace');
      if (arModelFace) {
        arModelFace.classList.remove('hidden');
      }

      if (global.EyeKartStore) {
        global.EyeKartStore.showToast('Camera unavailable — sample portrait shown. Upload your own photo to try on.', 'portrait');
      }

      // Start render loop on fallback portrait image
      this._startRenderLoop();
      this._updateStatusUI();
    }

    // Stop the live camera and return to the portrait (sample or uploaded
    // photo). The stream tracks are released so the camera light goes out.
    stopCamera() {
      if (this.stream) {
        try { this.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
        this.stream = null;
      }
      this.isCameraActive = false;
      this.cameraStatus = 'IDLE';
      this.latestLandmarks = null;
      this.smoothed.initialized = false;
      this.trackingState = 'IDLE';
      if (this.videoEl) this.videoEl.classList.add('hidden');
      const arModelFace = document.getElementById('arModelFace');
      if (arModelFace) arModelFace.classList.remove('hidden');
      this._updateStatusUI();
      this._startRenderLoop();
    }

    // Load a user-uploaded photo as the try-on portrait. The photo is read
    // locally (FileReader data URL) — nothing is uploaded anywhere. The
    // frame overlay is re-detected on the new photo by the render loop.
    loadPhotoFile(file) {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        if (global.EyeKartStore) global.EyeKartStore.showToast('Please choose an image file.', 'info');
        return;
      }
      // QA11: a photo upload is a try-on gesture, so it starts the model
      // load (see init() step 5 — nothing loads on page entry any more).
      // Fire-and-forget: the render loop detects the photo with the
      // landmarker once it is ready, and draws untracked until then.
      this._initMediaPipe().catch((err) => {
        console.warn('[EyeKart VTO] MediaPipe did not load; photo try-on runs without face tracking.', err);
        // QA9: same honest-state rule as the camera path — record the
        // failure so the fit line says tracking is unavailable instead
        // of "no face detected", which would imply a better photo is
        // the fix when the real fault is the model load.
        this.mediaPipeError = err;
        this._updateStatusUI();
      });
      const self = this;
      const reader = new FileReader();
      reader.onload = function (ev) {
        if (self.stream) {
          try { self.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
          self.stream = null;
        }
        self.isCameraActive = false;
        self.cameraStatus = 'IDLE';
        self.photoMode = true;
        self.latestLandmarks = null;
        self.smoothed.initialized = false;
        self.trackingState = 'IDLE';
        if (self.videoEl) self.videoEl.classList.add('hidden');
        const arModelFace = document.getElementById('arModelFace');
        if (arModelFace) {
          arModelFace.style.display = '';
          arModelFace.classList.remove('hidden');
          arModelFace.src = ev.target.result;
        }
        self._updateStatusUI();
        self._startRenderLoop();
      };
      reader.onerror = function () {
        if (global.EyeKartStore) global.EyeKartStore.showToast('That photo could not be read. Try another image.', 'info');
      };
      reader.readAsDataURL(file);
    }

    // A face counts as detected when the camera is tracking, or when the
    // portrait/photo fallback has real landmarks. (In portrait mode the
    // trackingState is never set, so latestLandmarks is the signal there.)
    _faceDetected() {
      if (this.isCameraActive) return this.trackingState === 'TRACKING';
      return !!(this.latestLandmarks && this.latestLandmarks.length >= 468);
    }

    // Honest status UI: every live/calibrated claim on the page is driven
    // from real state — "Camera: live" only while the camera is actually
    // live, "Photo preview" only for an uploaded photo, "Camera: off"
    // otherwise. The PD is labelled "(sample)" unless it was really
    // measured on the PD calibration page (see init() / pdSource).
    // Every element is guarded: the engine also runs on pages without
    // these status elements, where this is a no-op.
    _updateStatusUI() {
      const live = !!this.isCameraActive;
      const photo = !live && !!this.photoMode;
      const starting = this.cameraStatus === 'STARTING';
      const face = this._faceDetected();
      const pdText = 'PD: ' + Number(this.calibratedPd || 63.5).toFixed(1) + ' mm (' + (this.pdSource || 'sample') + ')';

      const camStatus = document.getElementById('vtoCameraStatus');
      if (camStatus) camStatus.textContent = live ? 'Camera: live' : (starting ? 'Camera: starting…' : (photo ? 'Photo preview' : 'Camera: off'));
      const camDot = document.getElementById('vtoCameraStatusDot');
      if (camDot) camDot.style.background = live ? '#00A859' : (photo ? '#A3E635' : 'rgba(11, 28, 48, 0.3)');
      const trkStatus = document.getElementById('vtoTrackingStatus');
      if (trkStatus) trkStatus.textContent = face ? 'Face tracking: live' : 'Face tracking: off';
      const liveStatus = document.getElementById('vtoLiveStatus');
      if (liveStatus) {
        liveStatus.textContent = live ? 'Camera: live'
          : (photo ? 'Photo preview'
          : (starting ? 'Camera: starting — allow camera access when your browser asks.'
          : (this.cameraUnavailable ? 'Camera unavailable — upload a photo to try on' : 'Camera off — start the camera or upload a photo')));
      }
      const liveDot = document.getElementById('vtoLiveDot');
      if (liveDot) liveDot.style.background = live ? '#00A859' : (photo ? '#A3E635' : 'rgba(255,255,255,0.4)');
      const pdHeader = document.getElementById('vtoPdStatus');
      if (pdHeader) pdHeader.textContent = pdText;
      const pdDock = document.getElementById('vtoPdStatusDock');
      if (pdDock) pdDock.textContent = pdText;
      const hudPd = document.getElementById('hudPdText');
      if (hudPd) hudPd.textContent = pdText;

      const fit = document.getElementById('vtoFitStatus');
      if (fit) {
        fit.textContent = live
          ? (face ? 'Face detected — the frame is placed on your live camera feed.' : (this.mediaPipeError ? 'Face tracking unavailable — the frame cannot follow your face yet. Tap Stop, then Start again to retry.' : 'Camera is live — move your face into the frame.'))
          : (photo
            ? (face ? 'Face detected — the frame is placed on your photo.' : (this.mediaPipeError ? 'Face tracking unavailable — the frame cannot be placed on this photo.' : 'Photo loaded — no face detected in this photo.'))
            : 'Start the camera or upload a photo — the frame will be placed on your face so you can check the fit.');
      }
      const faceCell = document.getElementById('vtoFaceCell');
      if (faceCell) faceCell.textContent = face ? 'Detected' : 'Not detected';

      const vpStatus = document.getElementById('vtoViewportStatus');
      if (vpStatus) {
        vpStatus.textContent = this.cameraUnavailable
          ? 'Camera unavailable — upload a photo to try on.'
          : 'Camera off — start the camera or upload a photo to try on.';
      }
      const overlay = document.getElementById('vtoCameraOffOverlay');
      if (overlay) overlay.classList.toggle('hidden', live || photo);
      const startDock = document.getElementById('vtoStartCameraDock');
      if (startDock) startDock.classList.toggle('hidden', live);
      const stopDock = document.getElementById('vtoStopCameraDock');
      if (stopDock) stopDock.classList.toggle('hidden', !live);
      // GAL-1: while the camera request is pending, the Start controls
      // are disabled — a second tap cannot open a second stream.
      const startBtn = document.getElementById('vtoStartCamera');
      if (startBtn) startBtn.disabled = starting;
      if (startDock) startDock.disabled = starting;
    }

    _startRenderLoop() {
      if (this.animFrameId) {
        cancelAnimationFrame(this.animFrameId);
        this.animFrameId = null;
      }

      const loop = (timestamp) => {
        this._processFrame(timestamp);
        this.animFrameId = requestAnimationFrame(loop);
      };

      this.animFrameId = requestAnimationFrame(loop);
    }

    /**
     * Extract yaw/pitch/roll from MediaPipe's 4x4 facial transformation
     * matrix (column-major). Euler YXZ convention. This is a rendering
     * aid for perspective-aware overlay, not a clinical measurement.
     */
    _updatePoseFromMatrix(m) {
      if (!m || m.length < 16) return;
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      this.pose.yawRad = clamp(Math.atan2(m[2], m[10]), -1.2, 1.2);
      this.pose.pitchRad = clamp(Math.asin(Math.max(-1, Math.min(1, -m[6]))), -1.0, 1.0);
      this.pose.rollRad = clamp(Math.atan2(m[4], m[5]), -1.2, 1.2);
      this.pose.source = 'matrix';
    }

    /**
     * Map a normalized landmark from camera-sensor space into the displayed
     * (object-cover) video space of the overlay canvas. The video element
     * uses object-cover, so the sensor image is scaled to fill and cropped;
     * mapping landmarks naively (x * canvasWidth) produced a systematic
     * offset on any aspect mismatch — the bigger the mismatch, the bigger
     * the error (measured per-device by the EyeKart Baseline Kit).
     * Photo / sample-portrait mode uses the same mapping against the
     * portrait image's natural size: the portrait is also object-cover
     * cropped into the viewport, so the old "legacy" pass-through placed
     * the frame wrong whenever the portrait's aspect differed from the
     * viewport (e.g. the square sample photo in a 16:10 viewport).
     */
    _coverMap(pt) {
      if (!pt || !this.overlayCanvas) return pt;
      const cw = this.overlayCanvas.width, ch = this.overlayCanvas.height;
      if (!cw || !ch) return pt;
      // Live camera: map the video's cover-cropped coordinates to the canvas.
      if (this.isCameraActive && this.videoEl && this.videoEl.videoWidth) {
        const vw = this.videoEl.videoWidth, vh = this.videoEl.videoHeight;
        if (!vw || !vh) return pt;
        const scale = Math.max(cw / vw, ch / vh);
        const offX = (vw * scale - cw) / 2;
        const offY = (vh * scale - ch) / 2;
        return { x: (pt.x * vw * scale - offX) / cw, y: (pt.y * vh * scale - offY) / ch, z: pt.z };
      }
      // Photo / sample portrait: map the portrait image's natural
      // coordinates through the same object-cover crop.
      const arModelFace = document.getElementById('arModelFace');
      if (arModelFace && arModelFace.naturalWidth > 0 && arModelFace.naturalHeight > 0) {
        const iw = arModelFace.naturalWidth, ih = arModelFace.naturalHeight;
        const scale = Math.max(cw / iw, ch / ih);
        const offX = (iw * scale - cw) / 2;
        const offY = (ih * scale - ch) / 2;
        return { x: (pt.x * iw * scale - offX) / cw, y: (pt.y * ih * scale - offY) / ch, z: pt.z };
      }
      return pt;
    }

    _processFrame(timestamp) {
      this.telemetry.frameCount++;
      if (timestamp - this.telemetry.lastFpsUpdate >= 1000) {
        this.telemetry.fps = Math.round((this.telemetry.frameCount * 1000) / (timestamp - this.telemetry.lastFpsUpdate));
        this.telemetry.frameCount = 0;
        this.telemetry.lastFpsUpdate = timestamp;
      }

      const canvas = this.overlayCanvas;
      const ctx = this.overlayCtx;
      if (!canvas || !ctx) return;

      const width = canvas.width;
      const height = canvas.height;

      // 1. Live Camera Mode Inference
      if (this.isCameraActive && this.videoEl && this.videoEl.readyState >= 2) {
        // Run inference throttled to ~30 FPS to preserve main thread performance
        if (this.faceLandmarker && (timestamp - this.lastInferenceTime >= 32)) {
          this.lastInferenceTime = timestamp;
          const startTime = performance.now();
          try {
            const results = this.faceLandmarker.detectForVideo(this.videoEl, timestamp);
            this.telemetry.latencyMs = Math.round(performance.now() - startTime);

            if (results && results.faceLandmarks && results.faceLandmarks.length > 0) {
              this.telemetry.faceCount = results.faceLandmarks.length;
              this.latestLandmarks = results.faceLandmarks[0];
              this.framesWithoutFace = 0;
              if (this.trackingState === 'LOST') {
                this.classification = 'REAL VTO — TRACKING RECOVERED';
              }
              this.trackingState = 'TRACKING';
              if (results.facialTransformationMatrixes && results.facialTransformationMatrixes.length > 0) {
                this.latestPoseMatrix = results.facialTransformationMatrixes[0].data;
                this._updatePoseFromMatrix(this.latestPoseMatrix);
              }
            } else {
              this.telemetry.faceCount = 0;
              this.framesWithoutFace++;
              // Tracking-loss recovery: after ~10 missed inferences, clear the
              // stale frame instead of freezing the last glasses on screen
              // (previous behaviour), and reset smoothing so re-acquisition
              // starts from the real face position, not the stale one.
              if (this.framesWithoutFace >= 10 && this.latestLandmarks) {
                this.latestLandmarks = null;
                this.latestPoseMatrix = null;
                this.smoothed.initialized = false;
                this.trackingState = 'LOST';
                this.classification = 'TRACKING LOST — FACE NOT VISIBLE';
              }
            }
          } catch (inferErr) {
            // Silently handle transient video frame drops
          }
        }
      }

      // 2. Fallback Portrait Mode Inference (Run once or on demand).
      // Throttled to at most once a second: a photo with no face would
      // otherwise be re-scanned every animation frame.
      if (!this.isCameraActive && !this.latestLandmarks && this.faceLandmarker && ((timestamp || 0) - (this.lastFallbackDetectAt || -1000) >= 1000)) {
        this.lastFallbackDetectAt = timestamp || 0;
        const arModelFace = document.getElementById('arModelFace');
        if (arModelFace && arModelFace.complete && arModelFace.naturalWidth > 0) {
          try {
            // Use offscreen canvas for same-origin buffer
            const off = document.createElement('canvas');
            off.width = arModelFace.naturalWidth;
            off.height = arModelFace.naturalHeight;
            const offCtx = off.getContext('2d');
            offCtx.drawImage(arModelFace, 0, 0);
            const results = this.faceLandmarker.detect(off);
            if (results && results.faceLandmarks && results.faceLandmarks.length > 0) {
              this.latestLandmarks = results.faceLandmarks[0];
              this.telemetry.faceCount = 1;
            }
          } catch (e) {
            // Portrait CORS or fallback
          }
        }
      }

      // Clear overlay canvas
      ctx.clearRect(0, 0, width, height);

      // If landmarks are available, compute geometry and render eyewear
      if (this.latestLandmarks && this.latestLandmarks.length >= 468) {
        const l = this.latestLandmarks;

        // Optical landmarks: Right pupil (468 or midpoint 33, 133), Left pupil (473 or midpoint 362, 263)
        // Mapped through _coverMap so they live in displayed-video space.
        const rightEye = this._coverMap(l[468] || { x: (l[33].x + l[133].x) / 2, y: (l[33].y + l[133].y) / 2 });
        const leftEye = this._coverMap(l[473] || { x: (l[362].x + l[263].x) / 2, y: (l[362].y + l[263].y) / 2 });
        const nasion = this._coverMap(l[168] || { x: (rightEye.x + leftEye.x) / 2, y: (rightEye.y + leftEye.y) / 2 });

        // Real Measured Geometry
        const eyeMidX = (rightEye.x + leftEye.x) / 2;
        const eyeMidY = (rightEye.y + leftEye.y) / 2;
        const dx = (leftEye.x - rightEye.x) * width;
        const dy = (leftEye.y - rightEye.y) * height;
        const interEyeDist = Math.hypot(dx, dy);
        const rollRad = Math.atan2(dy, dx);

        // Landmark yaw proxy (fallback when no pose matrix): nose-tip offset
        // from the eye midpoint, normalised by inter-eye distance. A proxy
        // for rendering compensation — not a measured head angle.
        const noseTip = this._coverMap(l[1] || nasion);
        const eyeSpan = Math.max(1e-6, leftEye.x - rightEye.x);
        this.pose.yawProxy = Math.max(-0.6, Math.min(0.6, (noseTip.x - eyeMidX) / eyeSpan));
        if (this.pose.source !== 'matrix') {
          this.pose.yawRad = this.pose.yawProxy * 1.15;
          this.pose.rollRad = rollRad;
        }

        // Temporal Smoothing (Exponential Moving Average)
        if (!this.smoothed.initialized) {
          this.smoothed.midX = eyeMidX;
          this.smoothed.midY = eyeMidY;
          this.smoothed.interEyeDist = interEyeDist;
          this.smoothed.rollRad = rollRad;
          this.smoothed.initialized = true;
        } else {
          const a = this.smoothingAlpha;
          this.smoothed.midX = a * eyeMidX + (1 - a) * this.smoothed.midX;
          this.smoothed.midY = a * eyeMidY + (1 - a) * this.smoothed.midY;
          this.smoothed.interEyeDist = a * interEyeDist + (1 - a) * this.smoothed.interEyeDist;
          this.smoothed.rollRad = a * rollRad + (1 - a) * this.smoothed.rollRad;
        }

        // Dynamically update SVG HUD Reticles to follow pupils
        this._updateSvgHud(rightEye, leftEye, interEyeDist, width, height);

        // Render Eyewear overlay on canvas
        if (!this.isBareFaceActive) {
          this._drawEyewear(ctx, width, height);
        }
      }

      // Honest status UI: refresh only when the face-detected state flips,
      // so the DOM is not rewritten every frame.
      const faceNow = this._faceDetected();
      if (faceNow !== this._lastFaceDetected) {
        this._lastFaceDetected = faceNow;
        this._updateStatusUI();
      }
      // Honest yaw readout (real pose only; "—" when no face is tracked).
      const yawDeg = Math.round(this.pose.yawRad * 180 / Math.PI);
      const yawText = faceNow ? ('Yaw: ' + (yawDeg >= 0 ? '+' : '') + yawDeg + '°') : 'Yaw: —';
      if (yawText !== this._lastYawText) {
        this._lastYawText = yawText;
        const yawEl = document.getElementById('vtoYawIndicator');
        if (yawEl) yawEl.textContent = yawText;
      }
    }

    _updateSvgHud(rightEye, leftEye, interEyeDist, width, height) {
      const hudPupilRight = document.getElementById('hudPupilRight');
      const hudPupilLeft = document.getElementById('hudPupilLeft');
      if (!hudPupilRight || !hudPupilLeft) return;

      // Map normalized coordinates [0, 1] to SVG viewBox space [800 x 600]
      const targetRightX = (this.isMirrored ? (1 - rightEye.x) : rightEye.x) * 800;
      const targetRightY = rightEye.y * 600;
      const targetLeftX = (this.isMirrored ? (1 - leftEye.x) : leftEye.x) * 800;
      const targetLeftY = leftEye.y * 600;

      // SVG base coords in Stitch HTML: OD=(330, 275), OS=(470, 275)
      const transRightX = Math.round(targetRightX - 330);
      const transRightY = Math.round(targetRightY - 275 + this.verticalOffsetMm * 3);
      const transLeftX = Math.round(targetLeftX - 470);
      const transLeftY = Math.round(targetLeftY - 275 + this.verticalOffsetMm * 3);

      hudPupilRight.style.transform = `translate(${transRightX}px, ${transRightY}px)`;
      hudPupilLeft.style.transform = `translate(${transLeftX}px, ${transLeftY}px)`;
    }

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

      const activateBare = () => {
        this.isBareFaceActive = true;
        // Real behaviour (audit 2026-12-01 §3.5): hide the eyewear overlay
        // canvas itself while held, so the frames genuinely disappear —
        // not just a dimming scrim over the top of them. _processFrame
        // also skips drawing while this flag is set; hiding the canvas
        // covers the case where the render loop is stalled.
        if (this.overlayCanvas) this.overlayCanvas.style.visibility = 'hidden';
        if (bareFaceNotice) {
          bareFaceNotice.classList.remove('hidden');
          bareFaceNotice.classList.add('flex');
        }
      };
      const deactivateBare = () => {
        this.isBareFaceActive = false;
        if (this.overlayCanvas) this.overlayCanvas.style.visibility = '';
        if (bareFaceNotice) {
          bareFaceNotice.classList.add('hidden');
          bareFaceNotice.classList.remove('flex');
        }
      };

      toggleBare.addEventListener('mousedown', activateBare);
      toggleBare.addEventListener('mouseup', deactivateBare);
      toggleBare.addEventListener('mouseleave', deactivateBare);
      toggleBare.addEventListener('touchstart', (e) => { e.preventDefault(); activateBare(); });
      toggleBare.addEventListener('touchend', deactivateBare);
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
          readout.textContent = (val > 0 ? '+' : '') + val.toFixed(1) + ' mm';
        }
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
          if (global.EyeKartStore) {
            global.EyeKartStore.setActiveVariant(finish);
          }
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

          // Update right-hand precision panel
          this._updateProductPanel(sku);
        });
      });
    }

    _updateProductPanel(sku) {
      const frame = global.CatalogService?.getBySku(sku);
      if (!frame) return;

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

      // Create offscreen canvas for real composite
      const offscreen = document.createElement('canvas');
      const w = 1280;
      const h = 720;
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');

      // 1. Draw live video feed or fallback portrait
      if (this.isCameraActive && this.videoEl && this.videoEl.readyState >= 2) {
        if (this.isMirrored) {
          ctx.save();
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(this.videoEl, 0, 0, w, h);
          ctx.restore();
        } else {
          ctx.drawImage(this.videoEl, 0, 0, w, h);
        }
      } else {
        const arModelFace = document.getElementById('arModelFace');
        if (arModelFace && arModelFace.complete && arModelFace.naturalWidth > 0) {
          try {
            ctx.drawImage(arModelFace, 0, 0, w, h);
          } catch (imgErr) {
            ctx.fillStyle = '#2A2E35';
            ctx.fillRect(0, 0, w, h);
          }
        } else {
          ctx.fillStyle = '#2A2E35';
          ctx.fillRect(0, 0, w, h);
        }
      }

      // 2. Draw eyewear overlay canvas
      if (this.overlayCanvas) {
        ctx.drawImage(this.overlayCanvas, 0, 0, w, h);
      }

      // 3. Brand Watermark Seal
      ctx.fillStyle = 'rgba(17, 20, 24, 0.75)';
      ctx.fillRect(w - 380, h - 55, 360, 40);
      ctx.fillStyle = '#06B6D4';
      ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('EYEKART NAIROBI ATELIER • AR TRY-ON', w - 365, h - 35);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '11px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${this.activeSku} (${this.activeVariant})`, w - 365, h - 22);

      // 4. Trigger Real Download
      let downloaded = false;
      try {
        const dataUrl = offscreen.toDataURL('image/jpeg', 0.92);
        const link = document.createElement('a');
        link.download = `EyeKart_${this.activeSku}_${this.activeVariant.replace(/\s+/g, '_')}_TryOn.jpg`;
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
      console.info('[EyeKart VTO] Teardown & Privacy Cleanup: releasing camera tracks and inference resources...');
      if (this.animFrameId) {
        cancelAnimationFrame(this.animFrameId);
        this.animFrameId = null;
      }
      if (this.stream) {
        this.stream.getTracks().forEach(track => {
          track.stop();
        });
        this.stream = null;
      }
      if (this.videoEl) {
        this.videoEl.srcObject = null;
      }
      if (this.faceLandmarker) {
        try {
          this.faceLandmarker.close();
        } catch (e) {}
        this.faceLandmarker = null;
      }
      this.isCameraActive = false;
      this.cameraStatus = 'IDLE';
    }
  }

  global.EyeKartVTO = new VTOEngine();

})(typeof window !== 'undefined' ? window : this);
