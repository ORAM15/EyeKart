# GO 02 — Frame-by-Frame Visual & Functional Acceptance Matrix

Verified live against isolated worktree `go02-spexlens-cinematic-opening` served at `http://127.0.0.1:3015`.

## Scene-by-Scene Fidelity (Dark & Light Themes, Desktop & Mobile)

| Scene | Target Time | Camera / Optics Verified | Desktop (`1440×900`) | Mobile (`390×844` / `360×800`) | Defects Fixed During Visual QA |
|---|---|---|---|---|---|
| **1. Equatorial Aberration** | `0.0s–1.3s` (`0.65s`) | Oblique 3/4 macro framing (`ek902.glb` temples folded behind hinges), `+2.53 D` blurred bokeh + warm louver rays, cyan reticle visible. | Pass | Pass | Adjusted `frameRot.y` (`-0.22 rad`) for clearer oblique silhouette and suppressed bottom storefront FAB/offline pills. |
| **2. Sabae Instrument Emergence** | `1.3s–2.7s` (`2.00s`) | Smooth hinge unfold (`82° → 0°`) around `Hinge_L/R` `Box3` centroids; brushed champagne titanium (`0xD4B572`) highlights sweep across rims. | Pass | Pass | Lowered over-bright specular exposure (`1.85 → 1.40`) and enriched metallic hue. |
| **3. Calibration & Clarity** | `2.7s–4.3s` (`3.50s`) | Real depth-tested `Lens_L/R` apertures resolve crisp portrait inside rims (`+1.02 D → 0.00 D`) while ambient world stays defocused; eyes centered in lenses. | Pass | Pass | Adjusted portrait UV crop (`scaleY=0.85, offY=0.14`) on mobile portrait viewports so eyes align behind `Lens_L/R`. |
| **4. Focus Lock & Spatial Bloom** | `4.3s–5.2s` (`4.75s`) | `0.00 D · CALIBRATION VERIFIED`; radial clarity blooms cleanly outward from projected `Lens_L/R` centers; reticle clears. | Pass | Pass | Verified radial clarity expands accurately from live lens screen-space coords. |
| **5. Storefront Handover** | `5.2s–6.0s` (`5.60s`) | Camera glides smoothly past lenses (`modelRoot.visible` clears inside `0.35` units) before 450 ms cross-dissolve onto `#hero-carousel`; `ekFilm = 'done'`, all WebGL targets disposed, shelf GLBs wake cleanly. | Pass | Pass | Eliminated lingering giant rims during dissolve (`z <= 0.40` pass-through before `5.2s`) and fixed `finish()` to await `ui.runHandover()` before DOM teardown. |

## Cross-Viewport, Accessibility & Fallback Matrix

| Check | Outcome | Notes |
|---|---|---|
| Responsive Viewports (`1920×1080`, `1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `360×800`) | Pass | `overflow: false` everywhere; `Skip Intro` (`44px` height) & calibration dock in bounds across all 7 sizes. |
| Light Mode (`localStorage['eyekart-theme'] = 'light'`) | Pass | Optical ivory (`#FDFBF6`) periphery & seamless light hero handover verified. |
| Interactive Focus / Keyboard (`ArrowLeft`, `ArrowRight`, `Escape`, `Skip Intro`) | Pass | Focus calibration updates live diopter state; `Skip Intro` sets `spexlens_go02_seen=1` and hands over cleanly. |
| Returning Session & Deep-Link (`?cat=optical`, `#hash`) | Pass | Immediately bypasses overlay (`phase: SKIPPED`, `ekFilm: 'done'`). |
| `prefers-reduced-motion: reduce` | Pass | Immediately enters storefront with zero WebGL initialization (`phase: SKIPPED`). |
| No-WebGL Graceful Fallback | Pass | Renders CSS portrait optical blur-to-sharp curtain (`is-fallback`) and transitions to homepage (`COMPLETED`) without exceptions. |
| Frame Pacing (`rtSharp`/`rtBlur` cached static pass + `MAX_DT=0.16`) | Pass | Measured `21.9 FPS` average even under headless SwiftShader CPU emulation (`13.8–21.9 FPS` across live capture runs, `2.3×` improvement over uncached initial run). |

## Known Limitations / Unverified Environments

1. **Software Rasterizer vs Native Hardware GPUs**: Local automated Chromium verification ran headless with ANGLE SwiftShader software WebGL (`--use-angle=swiftshader`). Live hardware GPU timing (60 FPS target verification on real iOS Safari / Android Chromium phones, macOS/Safari WebKit, and Firefox) has not been executed on physical devices in this session and should be verified via the localhost preview URL.
2. **Backend API Probes**: The local static Python dev server does not run Postgres/Fastify, producing expected `404` responses on background `/api/ready` and `/api/site-content` fetches (unrelated to GO 02, zero JS `pageerror` exceptions and zero GO 02 asset failures).
