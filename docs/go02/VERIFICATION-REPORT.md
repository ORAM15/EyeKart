# Spexlens Aurora Opening Experience (`GO 02`) — Verification Report

**Branch:** `feature/go02-spexlens-aurora-experience`  
**Worktree:** `C:\Users\oram9\.gemini\antigravity\worktrees\EyeKart\go02-spexlens-aurora-experience`  
**Preview Server:** `python serve.py 3020` (`http://127.0.0.1:3020/`)  
**Verification Date:** `2026-12-12`  
**Evidence Directory:** `C:\Users\oram9\.gemini\antigravity\brain\472ab099-c5fa-4af5-b196-8b75157877d4\go02_aurora_evidence\`

---

## 1. Frame-by-Frame & Visual Evidence

All stages were visually inspected in live headless Chromium (`chromium-1248`, SwiftShader ANGLE) across desktop (`1440x900`) and mobile (`390x844` touch), plus all 7 target viewports:

| Scene / Check | Evidence Artifact | Verified Visual & Functional Behavior |
|---|---|---|
| **Scene 01/02 — Daylight Arrival (`1440x900`)** | `01-desktop-daylight.png` | Poster (`02-eyewear-discovery.webp`) displays immediately before `01-daylight-loop.mp4` decoded frame (`readyState: 4`) cross-fades cleanly; subtle `Spexlens / Nairobi Atelier` wordmark top-left, `Skip Intro` pill (`121x44px`) top-right, concentric eyewear halo centered on the lenses/bridge (`hotspot: [640, 342, 800x320]`), `Try Spexlens Eyewear` CTA legible over bottom scrim. |
| **Scene 03 — Optical Transition (`1440x900`)** | `02-desktop-transition.png` | Triggering either the eyewear hotspot or `Try Spexlens Eyewear` hides daylight controls, transitions into `02-optical-transition.mp4` passing through the right eyewear lens toward the nocturnal coastline while keeping `Skip Intro` accessible. |
| **Scene 04 — Aurora Discovery (`1440x900`)** | `03-desktop-aurora.png` | `03-aurora-loop.mp4` swaps in only after decoded frames are ready (`auroraPaused: false`); `01-daylight-loop.mp4` and `02-optical-transition.mp4` are paused and `src`-stripped (`daylightReleased: true`, `transitionReleased: true`). Bottom-right attribution mark preserved untouched; `Explore Spexlens` CTA revealed cleanly. |
| **Scene 05 — Storefront Reveal (`1440x900`)** | `04-desktop-storefront-reveal.png` | `780ms` dissolve reveals homepage hero intact at `scrollY = 0` with PR #127 top alignment and PR #128 `#hero-carousel` preserved. Floating pills/theme toggle/starfield restore cleanly; `#atelier-shelf` GLBs begin loading only after `eyekart:opening-finished`. |
| **Mobile Full Journey (`390x844` touch)** | `05-mobile-daylight.png`, `06-mobile-transition.png`, `07-mobile-aurora.png`, `08-mobile-storefront-reveal.png` | Portrait `object-position: 64% 56%` keeps both lenses and bridge centered inside `390x844`; eyewear hotspot `[0, 321, 390x300]` and halo `[226, 450, 54x54]` remain 100% inside the viewport; zero horizontal overflow (`scrollWidth = 390`). |
| **Blocked `.mp4` Network Fallback** | `11-blocked-mp4-fallback.png` | Aborting `**/*.mp4` enters `FALLBACK` (`poster-daylight`) and auto-hands over cleanly to the storefront without trapping the user. |
| **Light & Dark Themes Post-Handover** | `09-desktop-light-theme.png`, `10-desktop-dark-theme.png` | Both `eyekart-theme = light` and `eyekart-theme = dark` render accurately post-handover with zero white/black flash. |
| **Full Browser Recordings** | `desktop-1440x900-full-journey.webm` (`2,965,505 B`), `mobile-390x844-full-journey.webm` (`1,989,407 B`) | Continuous end-to-end live Chromium video captures from initial load through transition, aurora discovery, and storefront reveal. |

---

## 2. Loop & Transition Continuity

Verified in `docs/go02/ASSET-INVENTORY.md` and live browser runs:
- **Poster-to-Daylight Match:** `02-eyewear-discovery.webp` (`1280x720`) matches `01-daylight-loop.mp4[0]` at `MSE = 86.45`, `PSNR = 28.76 dB`.
- **Daylight Loop Seam:** Ping-pong `[0..191, 190..1]` (`382` frames, `15.917s` @ `24fps`) reduces wrap discontinuity from raw `PSNR = 14.93 dB` (`MSE = 2087.31`) to **`PSNR = 30.93 dB` (`MSE = 52.52`)** with zero crossfade ghosting.
- **Daylight-to-Transition Handoff:** `01-daylight-loop.mp4[0]` vs `02-optical-transition.mp4[0]` measures `PSNR = 29.48 dB` (`MSE = 73.35`).
- **Transition-to-Aurora Handoff:** `02-optical-transition.mp4[191]` vs `03-aurora-loop.mp4[0]` measures `PSNR = 29.77 dB` (`MSE = 68.49`). Controller keeps outgoing video layer at `data-hold="true"` (`320ms`) until incoming `requestVideoFrameCallback` / `readyState >= 3` confirms decoded frames.
- **Aurora Loop Seam:** Ping-pong `[0..191, 190..1]` (`382` frames, `15.917s`) improves wrap continuity from raw `PSNR = 16.79 dB` (`MSE = 1362.70`) to **`PSNR = 33.37 dB` (`MSE = 29.93`)**.

---

## 3. Performance Metrics & Resource Disposal

Measured on live `1440x900` desktop Chromium run (`http://127.0.0.1:3020/`):

| Metric | Measured Value |
|---|---:|
| Time to `DAYLIGHT` (decoded frame ready) | `3,517 ms` |
| Time to `TRANSITION` start (after user hotspot click) | `8,301 ms` |
| Time to `AURORA` start | `16,191 ms` |
| Time to `HANDOVER` complete | `20,481 ms` |
| Shelf `.glb` requests while Aurora active | `0` (deferred cleanly until `eyekart:opening-finished`) |
| Console / `pageerror` exceptions | `0` JS `pageerror`s, `0` non-`/api/` HTTP >= 400 responses |

### Asset Transfer Sizes (`performance.getEntriesByType('resource')`)
- `/assets/aurora/web/02-eyewear-discovery.webp`: `112,948 B` transferred (`35 ms`)
- `/assets/aurora/web/01-daylight-loop.mp4`: `5,160,672 B` transferred (`161 ms`)
- `/assets/aurora/web/02-optical-transition.mp4`: `2,930,102 B` transferred (`17 ms`)
- `/assets/aurora/web/03-aurora-loop.mp4`: `5,385,482 B` transferred (`7,790 ms`, preloaded during Transition)
- `/assets/aurora/web/03-aurora-coast.webp`: `114,628 B` transferred (`118 ms`)
- **Service Worker (`sw.js` `v6`):** Precaches `spexlens-aurora.css`, `aurora-controller.js`, and `aurora-ui.js`; large `.mp4` files are excluded from `PRECACHE_STATIC`.

### Post-Handover Resource Disposal
After `HANDOVER`, `SKIPPED`, or `FALLBACK`:
- All 3 `<video>` elements report `paused === true` and `!video.hasAttribute('src')` (`.load()` called to release hardware decoders).
- `document.documentElement.dataset.ekFilm` is deleted (`null`).
- `spexlens-aurora-active` and `spexlens-aurora-lock` classes are removed; `overflow` is unlocked.
- `#spexlens-aurora-root` is `hidden = true` with `aria-hidden="true"`.

---

## 4. Responsive Verification (All 7 Viewports)

| Viewport | `object-position` | Eyewear Hotspot `[left, top, w x h]` | Halo `[left, top, w x h]` | Skip Button | Overflow |
|---|---|---|---|---|---|
| `1920x1080` | `50% 50%` | `[864, 410, 1025x383]` | `[1196, 573, 76x76]` | `121x44` | `1920 <= 1920` |
| `1440x900` | `50% 50%` | `[640, 342, 800x320]` | `[910, 471, 76x76]` | `121x44` | `1440 <= 1440` |
| `1366x768` | `50% 50%` | `[615, 292, 729x273]` | `[840, 396, 76x76]` | `121x44` | `1366 <= 1366` |
| `1024x768` | `50% 50%` | `[444, 292, 580x273]` | `[671, 398, 72x72]` | `121x44` | `1024 <= 1024` |
| `768x1024` (touch) | `64% 56%` | `[146, 389, 622x364]` | `[469, 552, 54x54]` | `121x44` | `768 <= 768` |
| `390x844` (mobile touch) | `64% 56%` | `[0, 321, 390x300]` | `[226, 450, 54x54]` | `121x44` | `390 <= 390` |
| `360x800` (mobile touch) | `64% 56%` | `[0, 304, 360x284]` | `[207, 425, 54x54]` | `121x44` | `360 <= 360` |

---

## 5. Compatibility, Gating & Accessibility

- **Gating Policy Verified:**
  - First visit plays intro and sets `sessionStorage['spexlens_aurora_seen'] = '1'`.
  - Returning visit in same session skips immediately (`reason: 'session-seen'`).
  - Deep-links (`?cat=eyeglasses`, `?sku=EK-102`, `?vto=1`, `#atelier-shelf`) skip immediately (`reason: 'deep-link'`).
  - `prefers-reduced-motion: reduce` skips immediately (`reason: 'reduced-motion'`).
  - `navigator.connection.saveData === true`, `?intro=0`, `?skip-intro=1`, and unsupported HTML5 `<video>` skip immediately.
- **Skip & Edge Cases Verified:**
  - `Skip Intro` works at load (`?scene=1`), during Daylight, during Transition (`?scene=3`), and during Aurora (`?scene=4`).
  - `Escape` key skips cleanly from any active scene.
  - Rapid repeated triggers (`onTriggerEyewear()` / `onExploreStorefront()` x5) lock cleanly after the first trigger (`[true, false, false, false, false]`).
- **Accessibility & Focus Management:**
  - While active, `<header>`, `<main>`, and `<footer>` receive `inert` and `aria-hidden="true"`; `Tab` cycles strictly within `#spexlens-aurora-root` (`skip -> hotspot -> daylight -> ...`).
  - `#spexlens-aurora-status` (`aria-live="polite"`) announces scene transitions cleanly.
  - On handover/skip/fallback, `inert` and `aria-hidden="true"` are removed from all storefront landmarks and focus transfers safely out of `#spexlens-aurora-root` to `<main>`.

---

## 6. Automated Regression & CI Results

- `node --check` on all JS files under `server/src`, `assets/js`, `threeui-island/src`, and `sw.js`: **0 errors**.
- `node --test tests/qa/vto-fit.test.cjs tests/qa/vto-renderer.test.cjs tests/qa/vto-worker.test.cjs tests/qa/hero-alignment.test.cjs tests/qa/hero-carousel.test.cjs tests/qa/optical-homepage.test.cjs tests/qa/go02-aurora.test.cjs` (with `QA_ORIGIN=http://127.0.0.1:3020`): **All tests passing** (see CI gate in `.github/workflows/ci.yml`).
- `.github/workflows/ci.yml` updated to run `hero-alignment.test.cjs`, `hero-carousel.test.cjs`, and `go02-aurora.test.cjs` alongside existing VTO unit tests (`go02-aurora.test.cjs` runs all non-browser contract/controller unit tests in CI and runs Playwright E2E checks when `QA_ORIGIN` is provided).

---

## 7. Known Limitations

1. **Root `index.html` static redirect drops query string/hash:** In static hosting without Express rewrites, `index.html` (`window.location.replace("Stitch/.../code.html")`) and `serve.py`'s `self.path == '/'` rewrite do not forward `location.search` or `location.hash` to `code.html`. Deep-links and query flags (`?cat=`, `?sku=`, `?intro=1`, `?scene=1..5`) work cleanly when targeting `code.html?...` directly or behind Express routing, and are verified directly on `/Stitch/.../code.html?...`.
2. **External font/Tailwind CDN in offline/proxied test environments:** Storefront fonts (`fonts.googleapis.com`) and `cdn.tailwindcss.com` depend on external network access; in offline environments, system fallbacks apply without blocking Aurora or storefront interaction.
3. **Attribution mark on Aurora footage:** `03-aurora-loop.mp4` contains the source generator's translucent 4-pointed mark in the bottom-right corner, preserved untouched per asset provenance policy.
