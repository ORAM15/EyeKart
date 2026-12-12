# GO 02 — Spexlens Immersive Cinematic Opening Experience

## Consolidated Creative Direction: **"LIGHT CALIBRATED — The Spexlens Optical Threshold"**

Selected by the Lead Orchestrator by synthesizing the highest-scoring elements from the Phase A Creative Exploration swarm (`explorer-optics` #6, `explorer-craft` #7, `explorer-perception` #5):

1. **Core Thesis**: Rather than showing eyewear as static jewelry turning in darkness, Spexlens dramatizes *what precision optics actually do for human perception*—transforming aberrated equatorial glare (`+2.75 D`) through an articulated Sabae beta-titanium optical instrument (`ek902.glb`) into razor-sharp, color-true clarity inside real 3D lenses (`Lens_L` / `Lens_R`) before expanding outward into the Nairobi editorial storefront.
2. **Design & Theme Integrity**: Uses vendored Three.js r128 (`GLTFLoader.js`, `EyeKartEnvMap`) with custom GLSL ES 1.00 offscreen render-target optics (`rtSharp` + downsampled bokeh `rtBlur`), matching the active theme immediately (`#05070d` Saltmere obsidian dark mode or `#FDFBF6` optical white light mode) to guarantee zero handover flash.
3. **Articulated Eyewear Craft**: Runtime reparenting of `Temple_L + TempleTip_L` and `Temple_R + TempleTip_R` around computed `Hinge_L` and `Hinge_R` `Box3` centroids (`ek902.glb`), enhanced with procedural anisotropic brushed champagne titanium (`#E5D7B7`) roughness/bump maps and Schlick Fresnel AR cyan-gold lens sheen (`#06B6D4`).

---

## 5-Scene Frame Specification & Timeline (`0.0s – 6.0s`)

| Scene | Window | Narrative & Camera | Eyewear & Optical State | Typography |
|---|---|---|---|---|
| **1. Equatorial Aberration** | `0.0s – 1.3s` | Optical darkroom (`#05070d` / `#FDFBF6`) illuminated by raking warm equatorial louver rays (`#E5D7B7`). Telephoto subtle push-in (`FOV 34°` / `46°` mobile) across softly aberrated portrait bokeh (`+2.75 D`). | `ek902.glb` emerges softly with folded temples (`±82°`). Cyan vernier axis reticle (`0.05mm`) pulses gently. | `SPEXLENS · NAIROBI ATELIER` (`+2.75 D · UNCORRECTED`) |
| **2. Sabae Instrument Emergence** | `1.3s – 2.7s` | Smooth three-quarter orbital arc across titanium bridge & bevels (`FrameMaterial` catching `EyeKartEnvMap`). | Temples smoothly articulate open (`82° → 0°`) around real `Hinge_L/R` pivots with damped lock. `uFocus: 0.08 → 0.35`. | *"Japanese Titanium. Equatorial Light."* |
| **3. Calibration & Through-Lens Clarity** | `2.7s – 4.3s` | Camera settles into calibrated frontal-diagonal framing (aspect-scaled on `390×844` so full width fits `86vw`). | Inside depth-tested `Lens_L` & `Lens_R` silhouettes, custom optical `ShaderMaterial` blends `rtBlur → rtSharp` (`uFocus: 0.35 → 0.94`), resolves chromatic dispersion, and displays crisp Nairobi editorial portraiture while outer field remains defocused. | Live diopter readout converges (`+1.25 D → +0.05 D`); interactive dial active. |
| **4. Focus Lock & Spatial Bloom** | `4.3s – 5.2s` | Slight steady push forward as calibration snaps to `0.00 D`. | Radial clarity (`uAmbientClarity: 0.0 → 1.0`) blooms outward from the projected `Lens_L/R` screen centers until peripheral aberration completely resolves; reticle fades clean. | *"Precision Vision, Calibrated."* (`0.00 D · 0.05mm LOCK`) |
| **5. Storefront Match-Cut Handover** | `5.2s – 6.0s` | Cross-dissolve aligned smoothly with `#hero-carousel`'s exact viewport rectangle (`aspect-ratio: 4/5`) on both desktop split-right and mobile `order-first`. | Overlay fades (`450ms`), sets `document.documentElement.dataset.ekFilm = 'done'`, dispatches `eyekart:opening-finished`, and disposes all WebGL render targets, textures, geometries, materials, and rAF loop. | Storefront reveals cleanly (`The Nairobi Precision Collection.`). |

---

## Interactive Mechanics, Visitor Policy & Fallbacks

- **Interactive Calibration**: Pointer/touch horizontal drag, pointer parallax (`±6°` yaw, `±4°` pitch), tactile **Optical Focus Slider** (`+2.75 D ↔ 0.00 D`), and keyboard (`ArrowLeft`/`ArrowRight` + `Enter` + `Escape`). User interaction pauses auto-advance without ever trapping passive visitors.
- **Skip & Session Rules**: Accessible `Skip Intro` button (`≥44×44px`, `Esc` key) active from `t = 0`. Plays automatically once per browser session on homepage landing (`sessionStorage: spexlens_go02_seen`); deep links/subpages never enter the opening; `?intro=1` replays; `?go02Scene=1..5&go02Paused=1` enables deterministic scene inspection without exposing dev clutter in production UI.
- **Reduced Motion (`prefers-reduced-motion: reduce`)**: Immediate static/bypass reveal with zero WebGL animation loop.
- **No-WebGL / Slow Load Fallback (`>2.8s` timeout or `webglcontextlost`)**: Graceful CSS-only editorial entrance (`backdrop-filter` clarity resolve over `/assets/img/hero-carousel-01-gold-titanium-woman.webp`) cleanly handing over to the homepage.
