# GO 02 — Graphics & System Architecture

## Modular Namespace (`window.SpexlensOpening`)

All GO 02 code is strictly isolated under `assets/js/spexlens-opening/` and `assets/css/spexlens-opening.css`, leaving the existing storefront (`catalog-data.js`, `eyekart-vto-*`, `eyekart-hero-carousel.js`, `eyekart-section-3d.js`, `server/src/*`, and all `.glb` models) untouched.

| Module | Size (Raw) | Responsibility |
|---|---|---|
| [opening-shaders.js](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/js/spexlens-opening/opening-shaders.js) | 13,461 B | WebGL1 / GLSL ES 1.00 shaders (`PORTRAIT_*`, 6-tap Vogel bokeh `BLUR_*`, `BACKDROP_*` radial clarity bloom + equatorial louvers, depth-tested refractive `LENS_*`) and procedural 256×256 brushed titanium bump/roughness `CanvasTexture` generator. |
| [opening-scene.js](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/js/spexlens-opening/opening-scene.js) | 34,526 B | Vendored Three.js r128 WebGL pipeline via `EyeKartThree.loadCore()`, `GLTFLoader`, `EyeKartEnvMap`. Loads `ek902.glb` (reused 96,380 B), synthesizes in-memory UVs, rigs `Temple_L/R + TempleTip_L/R` around `Box3` centroids of `Hinge_L/R`, caches static `rtSharp`/`rtBlur` FBOs cleanly across frames (`fieldDirty`), computes aspect-safe mobile framing, and disposes all GPU resources cleanly. |
| [opening-timeline.js](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/js/spexlens-opening/opening-timeline.js) | 13,763 B | Deterministic 6.0-second 5-scene keyframe & cubic-bezier/damped-spring sampler (`sample(t, userState, isMobile)`). |
| [opening-ui.js](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/js/spexlens-opening/opening-ui.js) | 22,991 B | Minimal atelier HUD (`Skip Intro`, live diopter readout, interactive diopter slider, `Enter Atelier`, `aria-live="polite"`), non-WebGL CSS fallback curtain, pointer drag/parallax capture, and `#hero-carousel` match-cut handover. |
| [opening-controller.js](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/js/spexlens-opening/opening-controller.js) | 26,802 B | Finite state machine (`IDLE`, `LOADING`, `PLAYING`, `INTERACTING`, `HANDOVER`, `COMPLETED`, `SKIPPED`, `FALLBACK`), URL/session/reduced-motion/deep-link gating, keyboard controls, tab visibility pause, `webglcontextlost` recovery, and idempotent `eyekart:opening-finished` dispatch. |
| [spexlens-opening.css](file:///C:/Users/oram9/.gemini/antigravity/worktrees/EyeKart/go02-spexlens-cinematic-opening/assets/css/spexlens-opening.css) | 17,432 B | Scoped overlay layout (`#spexlens-opening-root`, `html.spexlens-opening-active`), dark/light tokens, storefront floating chrome suppression during intro, `:focus-visible`, safe-area padding, and reduced-motion/fallback CSS states. |

**Total Net-New Uncompressed Asset Footprint**: ~128.9 KB (`~35 KB` gzipped estimate), reusing existing `/assets/vendor/three.min.js`, `/assets/models/ek902.glb`, and `/assets/img/hero-carousel-01-gold-titanium-woman.jpg` (`156,339` B JPEG / `.webp` shared with hero). Zero new runtime npm packages or external CDN scripts.

---

## Handover & Removal Instructions

- **Storefront Contract (`EyeKartThree`)**: The synchronous `<head>` gate sets `document.documentElement.dataset.ekFilm = 'playing'` and `class="spexlens-opening-active"` only on initial landing visits when reduced motion is disabled and no deep-link parameters (`cat`, `sku`, `tab`, hash, etc.) are present. `eyekart-three-shared.js` naturally defers Atelier Shelf GLB initialization until `Controller.finish()` sets `dataset.ekFilm = 'done'`, frees scroll, dispatches `eyekart:opening-finished`, and awaits the 450 ms UI cross-dissolve before calling `scene.dispose()` and `ui.destroy()`.
- **Removal / Replacement**: Removing the `<head>` gate snippet, `#spexlens-opening-root`, `spexlens-opening.css`, and the 5 `spexlens-opening/*.js` `<script>` tags from `Stitch/stitch_eyekart_optical_commerce_platform/eyekart_grand_optical_homepage/code.html` removes GO 02 cleanly without touching any other route or module.
