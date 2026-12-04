# QA9 — MediaPipe initialization + CORS: what the frontend needs from Codex

Date: 2026-12-04. Branch: `enterprise/storefront-wave2-qa9` (base `34036a0`,
QA7). Owner: storefront lane (Muse). Status: storefront side VERIFIED
(local + mock); LIVE verification awaits the integration branch
(`enterprise/integration`, DRAFT PR #40) landing + deployment.

This note closes the storefront half of independent-QA item QA-15
(`docs/enterprise/QA_REGISTER.md`, origin/enterprise/qa): "Open VTO
without pressing Start. Camera stays off and assets resolve. … Default
local CORS also broke the model loader." The camera half was already
closed by QA8 (VERIFIED — camera starts only on an explicit tap). This
note covers the remaining half: the model loader + CORS.

## 1. What was found (storefront audit, verified in code + browser)

### 1.1 MediaPipe init failure modes — all ten, and what the user sees

All paths live in `assets/js/vto-engine.js` (`_initMediaPipe` /
`_loadMediaPipe`, `startCamera`, `startPdMeasurement`, `loadPhotoFile`).
The model files are vendored same-origin
(`/assets/vendor/mediapipe/`: `vision_bundle.js`, `vision_wasm_internal.js`,
`vision_wasm_internal.wasm`, `face_landmarker.task`, ~15.6 MB total) — no
CDN, no cross-origin fetch. The SW precaches all four (QA3), so offline
VTO works once the SW has installed.

| # | Failure mode | Before QA9 (what the user saw) | After QA9 |
|---|---|---|---|
| F1 | `vision_bundle.js` fetch fails (404 / offline / SW miss) | Camera live, fit line "move your face into the frame", toast "the frame follows your face" — all false; no frame drawn; console-only warning | `mediaPipeError` recorded; fit line "Face tracking unavailable — the frame cannot follow your face yet. Tap Stop, then Start again to retry."; toast corrected |
| F2 | wasm fetch / compile fails (`FilesetResolver`) | Same as F1 | Same as F1 |
| F3 | `face_landmarker.task` fetch fails | GPU attempt throws, CPU retry re-fetches the same missing file, rejects; same false UI as F1 | Same as F1 |
| F4 | GPU delegate unavailable (no WebGL) | CPU fallback — already handled, no user impact | Unchanged |
| F5 | Init HANGS (stalled fetch, never settles) | **No timeout existed.** The shared promise stayed pending forever; the PD scanner's `await` never returned, so the page sat on "Measuring your PD…" with no recovery; no later gesture could retry (promise never cleared) | **30 s timeout race** in the shared load; the promise clears and a later gesture retries; a load that finishes after the timeout still marks the model ready (render loop reads the landmarker directly). PD now falls back to manual entry with the timeout named as the cause |
| F6 | Camera denied mid-init | DENIED + fallback portrait + honest toast | Unchanged (already honest) |
| F7 | No `getUserMedia` (unsupported browser) | DENIED + fallback portrait + toast; PD → manual entry | Unchanged (already honest) |
| F8 | Vision global corrupt (script loads, `Vision` undefined) | Destructure throws → same false UI as F1 | Same as F1 |
| F9 | Camera denied AFTER the model loaded | Model stays loaded; fallback portrait; retry via Start | Unchanged |
| F10 | Offline init before the SW installs | Fetch fails → same as F1; after install the precache serves | Same as F1; SW dependency documented |

Rules now enforced in code (see `test-enterprise-qa9.js`):
- A failed model load is **visible state, not a console-only warning**
  (`mediaPipeError` on the engine, read by `_updateStatusUI`).
- The camera is **never blocked by the model** (QA11 parallel-load rule
  kept: the model loads in parallel with the camera, never awaited ahead
  of it). A failed load never stops the camera going live.
- **Retry wiring:** Stop + Start retries the load (the shared promise
  clears on failure); the PD scanner and the collection try-on both
  reject on the same timeout instead of hanging, because they await the
  same shared promise.
- Timeout is 30 s, overridable per instance (`engine._mpLoadTimeoutMs`,
  ms) so tests can prove the hang path without waiting 30 real seconds.

### 1.2 Composite-download CORS audit — the download cannot taint today

The VTO snapshot (`_captureSnapshot`) composites, in order:
1. live camera video — a camera stream **never taints** a canvas;
2. `#arModelFace` — `/assets/img/hero-model.jpg`, **same-origin local
   file, exists on disk** — never taints;
3. the overlay canvas — parametric shapes only (`_drawEyewear` contains
   **no** `drawImage`) — never taints;
4. watermark text.

**Verdict: the current composite cannot be tainted, and no CORS headers
are needed for it today.** Two neighbouring facts, recorded so nobody
reintroduces the risk:
- The PD page portrait (`#pdPortraitImg`) **is** an lh3 URL
  (`lh3.googleusercontent.com/aida-public/…`) — but it is **display-only**:
  the PD flow never draws it into any canvas (verified: no `drawImage`
  in `startPdMeasurement`, no `drawImage` of it anywhere in the engine).
  If any future change composites that portrait, the download breaks
  unless §2 below is satisfied first.
- The collection try-on (`assets/js/eyekart-collection-tryon.js`) loads
  the studio portrait with `crossOrigin = 'anonymous'` on the same-origin
  URL and reads uploads as data URLs; `detectImage` failures already
  surface honestly ("Could not run try-on: …"). No download there.
- The actions-layer snapshot case (`assets/js/eyekart-actions.js`) was
  already honest (catch toasts "This view cannot be captured as an
  image."; the img fallback fetches → blob with an honest fallback).
  Untouched.

**Real defect found + fixed (fake success):** before QA9 the success
toast showed even when `toDataURL` threw (a tainted canvas throws
`SecurityError` there), AND the studio page's inline script showed the
same toast on **every** snapshot click regardless of outcome. A shopper
whose download failed was told it was captured. Fixed: the engine owns
the toast, shows it only when a file was actually saved, and shows an
honest error toast ("Snapshot could not be saved — this image cannot be
captured as a file. Try the live camera instead.") on failure; the
inline handler was removed from the studio page.

## 2. What the frontend needs from Codex / the owner (contract gaps)

### 2.1 CONTRACTS.md needs a MediaPipe / CORS section (GAP)

`docs/enterprise/CONTRACTS.md` (origin/enterprise/core, DRAFT PR #39)
has **no MediaPipe init / CORS section**. Its only CORS line is the
general "Browser writes must come from the same origin or configured
CORS allowlist" (§25). The storefront needs the following written into
the contract (Codex lane — the storefront cannot promise it):

1. **Model files stay same-origin.** The four vendored files under
   `/assets/vendor/mediapipe/` must keep being served from the same
   origin as the VTO pages. If they ever move to another origin (CDN,
   object storage), that origin MUST send
   `Access-Control-Allow-Origin: <storefront origin>` (not `*` with
   credentials) AND the loader must fetch with CORS mode — otherwise
   `FilesetResolver` / wasm instantiation fails and every VTO surface
   degrades to camera-without-tracking (F1/F2 above).
2. **Any image ever drawn into the VTO composite must be same-origin or
   CORS-enabled.** Today that is only `/assets/img/hero-model.jpg`. If
   product/portrait images move to a public bucket (e.g. R2) on another
   origin, the bucket MUST return `Access-Control-Allow-Origin` for the
   storefront origin AND the `<img>` MUST carry
   `crossorigin="anonymous"` — otherwise `toDataURL` throws
   `SecurityError` and the snapshot download fails. The PD portrait is
   already an lh3 URL: it is safe only while it stays display-only.
3. **`/api` CORS allowlist (already in the contract, restated for the
   loader):** the Fastify default allowlist is only
   `http://127.0.0.1:3000,http://localhost:3000`
   (`server/src/config/env.js`, `CORS_ORIGIN`). The register's "Default
   local CORS also broke the model loader" traces to this: a storefront
   served from any other local origin gets no CORS headers. Any
   non-`:3000` local/staging origin used for VTO testing must be added
   to `CORS_ORIGIN` (Codex-owned env config, not a storefront change).
4. **Init-error contract (frontend ↔ backend boundary):** there is no
   backend call in the MediaPipe load — it is purely static assets.
   What the frontend guarantees (already implemented + tested here):
   load failure / timeout → honest visible state + retry, never a
   stuck spinner; camera never blocked by the model. What the frontend
   needs the backend to guarantee: the four model files are served
   with correct MIME (`application/wasm` for `.wasm`,
   `application/javascript` for the bundles) and cache headers that
   let the SW precache + HTTP cache serve them — a wrong MIME breaks
   `instantiateStreaming` on some browsers.

### 2.2 No backend endpoint is needed for QA9

No proxy, no new endpoint, no new route was invented on the storefront
side (server/ is Codex's lane). If a future cross-origin asset cannot
carry CORS headers, the correct fix is to serve it same-origin or add
the headers at the source — not a storefront proxy.

## 3. Evidence (storefront side)

- jsdom `test-enterprise-qa9.js`: **52/0** (failure-mode enumeration,
  CORS audit, timeout/retry/snapshot behaviour). Negative control vs
  the QA7 base: 13 static failures + the behavioural run stalls at the
  hung-load check — the hang defect itself, reproduced on the base.
- Playwright `pw-enterprise-qa9.js`: **96/0** (VTO studio model-failure
  + retry × 360/390/768/1440; PD hung-load × 390/1440; snapshot control
  + tainted × 390/1440; 0 console errors with the QA7 apiProbe
  tolerance; 0px overflow). Screenshots
  `enterprise-w2-qa9-*` (5 files).
- `node --check` clean; local full-verify recorded in the PR body.
- Shared-suite update: `test-enterprise-qa8.js` A3 line numbers
  339/347/1473/1477 → 390/398/1549/1553 (QA9 shifted lines; same 4
  calls, same 2 methods — QA11 precedent).

## 4. What is still NOT verified (needs PR #40 + deployment)

- The model loader against the **deployed** origin (Render) — local
  serve.py + mock only. In particular the register's "Default-origin
  loader retest pending" (QA-15) can only be closed by loading the VTO
  studio on the deployed origin and tapping Start with a real camera.
- Real-device camera + real MediaPipe inference (fake camera + stubbed
  Vision in tests; the fake video has no face, so tracking-liveness is
  asserted via state, not via a detected face).
- The §2.1 contract additions — awaiting Codex.

## 5. Files changed (this slice)

- `assets/js/vto-engine.js` — timeout guard + failure state
  (`mediaPipeError`), honest camera/photo failure surfacing, honest
  snapshot download feedback. No gating, lazy-load, price, phone,
  address, brand or copy changes.
- `Stitch/…/eyekart_live_camera_virtual_try_on_vto_studio/code.html`
  — inline snapshot toast handler removed (engine is the single owner).
- `docs/enterprise/QA9-MEDIAPIPE-CORS.md` — this note.
- `docs/enterprise/TASKS.md`, `docs/enterprise/STATUS.md` — QA9 row →
  VERIFIED.
- Tests (outside the repo, `~/workspace/eyekart-tests/`):
  `test-enterprise-qa9.js`, `playwright-audit/pw-enterprise-qa9.js`,
  shared update to `test-enterprise-qa8.js` (A3 line numbers).
