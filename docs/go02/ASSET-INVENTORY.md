# Spexlens Aurora Cinematic Asset Inventory (`go02`)

**Worktree:** `go02-spexlens-aurora-experience` (`feature/go02-spexlens-aurora-experience`)  
**Source Archive:** `media_1797065708750_de9e68e3.zip`  
**Owner:** Cinematic Asset Engineer (`@asset-engineer`)

---

## 1. Master Assets (`assets/aurora/originals/` — 100% Untouched)

| File | Type | Dimensions | Aspect | Duration | FPS | Frames | Codec / Profile | Pix Fmt | Bitrate | Audio | Size (bytes) | Keyframes |
|---|---|---:|---:|---:|---:|---:|---|---|---:|---|---:|---:|
| `01-daylight-coast.webp` | Still | `1672x941` | `1.7768` (~16:9) | — | — | 1 | WebP (VP8 + ICCP) | `yuv420p` | — | None | `227,766` | — |
| `02-eyewear-discovery.webp` | Still | `1672x941` | `1.7768` (~16:9) | — | — | 1 | WebP (VP8 + ICCP) | `yuv420p` | — | None | `223,548` | — |
| `03-aurora-coast.webp` | Still | `1672x941` | `1.7768` (~16:9) | — | — | 1 | WebP (VP8 + ICCP) | `yuv420p` | — | None | `232,476` | — |
| `01-daylight-loop.mp4` | Video | `1280x720` | `1.7778` (16:9) | `8.000s` video / `8.043s` container | `24/1` | `192` | H.264 High@L3.1 (`avc1.64001f`) | `yuv420p` (bt709/smpte170m) | `5,145,133` total (`4,003,408` video) | AAC LC 48kHz stereo (`128,331` bps, non-silent: mean `-31.3 dB`, max `-12.4 dB`) | `5,172,574` | `1` (`0.000s` only; GOP=192) |
| `02-optical-transition.mp4` | Video | `1280x720` | `1.7778` (16:9) | `8.000s` video / `8.043s` container | `24/1` | `192` | H.264 High@L3.1 (`avc1.64001f`) | `yuv420p` (bt709/smpte170m) | `4,694,883` total (`3,518,558` video) | AAC LC 48kHz stereo (`128,452` bps, non-silent: mean `-25.8 dB`, max `-5.9 dB`) | `4,719,923` | `1` (`0.000s` only; GOP=192) |
| `03-aurora-loop.mp4` | Video | `1280x720` | `1.7778` (16:9) | `8.000s` video / `8.043s` container | `24/1` | `192` | H.264 High@L3.1 (`avc1.64001f`) | `yuv420p` (bt709/smpte170m) | `4,909,434` total (`3,768,086` video) | AAC LC 48kHz stereo (`128,331` bps, non-silent: mean `-33.2 dB`, max `-15.8 dB`) | `4,935,618` | `1` (`0.000s` only; GOP=192) |

### Master Observations & Issues Resolved for Web
1. **Single-Keyframe GOP (GOP=192):** All 3 master MP4s contain only **1 keyframe** at `t = 0.000s`, making seeking and seamless looping sluggish.
2. **Non-Silent AAC Audio + Container Duration Skew:** All 3 master MP4s carry 48kHz AAC audio (`8.043s`) extending `42.7 ms` past the `8.000s` video stream, creating browser autoplay risk and a potential end-of-clip stall if not stripped (`-an`).
3. **MP4 Atom Layout:** Master MP4s have `[ftyp, uuid, moov, free (~995 KB), free, mdat]`; web derivatives reorder atoms cleanly to `[ftyp, moov, free, mdat]` (`-movflags +faststart`).

---

## 2. Provenance & Watermark Metadata (Preserved Intact)

- **WebP Chunks:** All 3 master WebPs contain `VP8X`, `ICCP` (456 bytes), and `VP8 ` chunks.
- **MP4 Provenance (`uuid` C2PA JUMBF Manifests + Handler Tags):**
  - Handler tag on all 3 master MP4s: `ISO Media file produced by Google Inc.`
  - All 3 master MP4s embed a top-level C2PA JUMBF `uuid` box (`d8fec3d6-1b0e-483c-9297-5828877ec481`):
    - `01-daylight-loop.mp4`: `40,102` bytes (`urn:c2pa:f9c1ccb7-82d1-4687-...`)
    - `02-optical-transition.mp4`: `72,179` bytes (`urn:c2pa:f9c1ccb7-82d1-4687-...`)
    - `03-aurora-loop.mp4`: `38,468` bytes (`urn:c2pa:02aa419a-ee9f-4f9a-...`)
  - Masters in `assets/aurora/originals/` remain 100% untouched, preserving all embedded C2PA provenance manifests.
- **Visible Attribution Mark:**
  - `03-aurora-loop.mp4` carries a translucent 4-pointed diamond star mark in the bottom-right corner (`px=(1091,563)-(1279,719)` on `1280x720`, normalized `[0.8523, 0.7819, 0.9992, 0.9986]`). Per policy, this mark is **preserved untouched** (no cropping, blurring, or inpainting).
  - `01-daylight-loop.mp4`, `02-optical-transition.mp4`, and all 3 WebP stills have no visible corner mark.

---

## 3. Continuity & Seam Analysis

### Cross-Asset Continuity (Measured on Decoded Frames)
| Comparison | MSE | PSNR (dB) | Assessment |
|---|---:|---:|---|
| `01-daylight-coast.webp` vs `02-eyewear-discovery.webp` | `441.07` | `21.69` | Identical coastline; `02` adds floating eyewear (`01` has no eyewear) |
| `01-daylight-coast.webp` vs `01-daylight-loop.mp4[0]` | `460.31` | `21.50` | Same base scene; `01-daylight-loop.mp4[0]` includes eyewear |
| **`02-eyewear-discovery.webp` vs `01-daylight-loop.mp4[0]`** | **`86.45`** | **`28.76`** | **Exact match — use `02-eyewear-discovery.webp` as Scene 01/02 poster** |
| **`01-daylight-loop.mp4[0]` vs `02-optical-transition.mp4[0]`** | **`73.35`** | **`29.48`** | **Seamless handoff from `v1[0]` into `v2[0]`** |
| `01-daylight-loop.mp4[191]` vs `02-optical-transition.mp4[0]` | `2069.07` | `14.97` | Waves & eyewear drifted over 8s (best match in `v1` is frame `0`) |
| **`02-optical-transition.mp4[191]` vs `03-aurora-loop.mp4[0]`** | **`68.49`** | **`29.77`** | **Seamless handoff from `v2` end into `v3[0]`** |
| `03-aurora-coast.webp` vs `03-aurora-loop.mp4[0]` | `103.29` | `27.99` | Strong match (diff mainly bottom-right attribution mark) |

### Transition Timeline (`02-optical-transition.mp4`, 8.00s)
- `0.0s – 3.0s` (frames `0–72`): Camera pushes toward the right eyewear lens (`MSE_to_daylight`: `0 -> 1910`).
- `3.0s – 5.0s` (frames `72–120`): Camera passes through the optical lens revealing the nocturnal aurora coast inside the frame (`MSE_to_aurora`: `6156 -> 1072`).
- `5.0s – 8.0s` (frames `120–191`): Full aurora coastline emerges (`MSE_to_aurora` drops to `80.2` at frame `191`). Preloading `03-aurora-loop.mp4` should complete before `t = 6.0s` (ideally started during `Daylight` or at `Transition` start).

### Loop Seam Strategy Evaluation (`01-daylight-loop` & `03-aurora-loop`)
1. **Raw Forward Loop (Original):**
   - `01-daylight-loop`: frame `0` vs `191` has **`MSE = 2087.31` (`PSNR = 14.93 dB`)** vs normal frame-to-frame motion `MSE = 69.17` (30x jump).
   - `03-aurora-loop`: frame `0` vs `191` has **`MSE = 1362.70` (`PSNR = 16.79 dB`)** vs normal frame-to-frame motion `MSE = 16.83` (81x jump).
2. **Short Crossfaded Loop (Tested `k = 18, 24, 36` frames):**
   - Rejected after visual inspection: although wrap MSE dropped (`43.87` / `18.80`), subtle camera drift and the walking silhouette on the beach produced **visible double-eyewear and double-person ghosting** during the blend window.
3. **Selected Strategy — Ping-Pong Seamless Loop (`[0..191, 190..1]`, 382 frames, `15.917s` @ 24fps):**
   - **Zero ghosting**, **works natively with HTML `<video loop>`** (no dual-layer decoder overhead or JS swap jitter), and preserves frame `0` as exact entry point for `02-eyewear-discovery.webp` (`28.76 dB`) and `02-optical-transition.mp4` (`29.48 dB` / `29.77 dB`).
   - **Measured Web Derivative Seam (Frame `0` vs Frame `381`):**
     - `web/01-daylight-loop.mp4`: **`MSE = 52.52` (`PSNR = 30.93 dB`)** — smoother than normal frame-to-frame motion (`69.17`).
     - `web/03-aurora-loop.mp4`: **`MSE = 29.93` (`PSNR = 33.37 dB`)** — smooth aurora shimmer turnaround.

---

## 4. Eyewear Bounding Box & Responsive Framing (`object-position`)

Measured on `02-eyewear-discovery.webp` (`1672x941`) and across all `192` frames of `01-daylight-loop.mp4` (`1280x720`):

- **Static Frame `0` / Poster (`02-eyewear-discovery.webp`):**
  - Pixel bbox (`1672x941`): `(780, 416) -> (1625, 690)` (`845 x 274 px`)
  - Normalized `[x1, y1, x2, y2]`: **`[0.4665, 0.4421, 0.9719, 0.7333]`**
  - Normalized `[x, y, w, h]`: **`[0.4665, 0.4421, 0.5054, 0.2912]`**
  - Full-silhouette center: `[0.7192, 0.5877]`
- **Full Motion Envelope Across `01-daylight-loop.mp4` (`1280x720`):**
  - The eyewear gently bobs upward around `t = 4.0s` (frame `96`) and drifts slightly left by `~19px`.
  - Pixel envelope (`1280x720`): `(575, 270) -> (1259, 524)`
  - Normalized `[x1, y1, x2, y2]`: **`[0.4492, 0.3750, 0.9836, 0.7278]`**
  - Normalized `[x, y, w, h]`: **`[0.4492, 0.3750, 0.5344, 0.3528]`**
  - Recommended interactive hit-test box `[x, y, w, h]`: **`[0.450, 0.380, 0.534, 0.355]`** (covers the full eyewear rim + temple across the entire loop).
- **Front Frame (Left Lens + Bridge + Right Lens, excluding extended right temple):**
  - Normalized x-span: `[0.4665, 0.8180]`, focal center: **`[0.642, 0.565]`**
  - **Recommended CSS `object-position`:**
    - **Desktop / Landscape (`>= 1024px`):** `center center` (`50% 50%`) — full 16:9 composition visible.
    - **Portrait Mobile (`390x844`, `360x800`, `768x1024`):** **`64% 56%`** (or clamp horizontally between `62%` and `66%`). On a `390x844` viewport (`vis_frac = 0.260`), `object-position: 64% 56%` displays normalized `x ∈ [0.474, 0.734]`, keeping **both lenses and the nose bridge centered** in frame without cropping the eyewear off-screen.
  - **Hit-Test Projection Formula (`object-fit: cover`):**
    Given container rect `(W_c, H_c)`, video aspect `16/9`, and CSS `object-position: (p_x, p_y)` in `[0..1]`:
    - `scale = Math.max(W_c / 1280, H_c / 720)`
    - `W_r = 1280 * scale`, `H_r = 720 * scale`
    - `offsetX = (W_c - W_r) * p_x`, `offsetY = (H_c - H_r) * p_y`
    - Screen box: `left = offsetX + bbox.x * W_r`, `top = offsetY + bbox.y * H_r`, `width = bbox.w * W_r`, `height = bbox.h * H_r` (clamp to `[0, W_c]` / `[0, H_c]` for visible interactive area).

---

## 5. Web-Optimized Derivatives (`assets/aurora/web/`)

All MP4s encoded with `libx264` (`-preset slow -profile:v high -level 3.1 -pix_fmt yuv420p -g 30 -keyint_min 30 -sc_threshold 0 -an -movflags +faststart`), bt709 metadata, `24 fps`, `1280x720` (no upscaling). All WebPs scaled to `1280x720` (Lanczos, `libwebp -quality 86`) for 1:1 pixel alignment with video layers.

| File | Dimensions | Duration | Frames | Keyframes | Bitrate | Size (bytes) | Seam PSNR | Encode `f0` PSNR vs Orig | Notes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `01-daylight-loop.mp4` | `1280x720` | `15.917s` | `382` | `13` (`1.25s` GOP) | `2,593,694` bps | `5,160,372` (`4.92 MB`) | `30.93 dB` | `37.66 dB` | Seamless ping-pong `[0..191, 190..1]`, CRF 22, no audio |
| `02-optical-transition.mp4` | `1280x720` | `8.000s` | `192` | `7` (`1.25s` GOP) | `2,929,802` bps | `2,929,802` (`2.79 MB`) | — | `38.40 dB` | Linear forward transition, CRF 21, no audio |
| `03-aurora-loop.mp4` | `1280x720` | `15.917s` | `382` | `13` (`1.25s` GOP) | `2,706,688` bps | `5,385,182` (`5.14 MB`) | `33.37 dB` | `35.58 dB` | Seamless ping-pong `[0..191, 190..1]`, CRF 22, no audio |
| `01-daylight-coast.webp` | `1280x720` | — | 1 | — | — | `106,710` (`104.2 KB`) | — | — | Optional Scene 01 clean coast still (no eyewear) |
| `02-eyewear-discovery.webp` | `1280x720` | — | 1 | — | — | `112,648` (`110.0 KB`) | — | — | Primary Scene 01/02 pre-decode poster (matches `v1[0]`) |
| `03-aurora-coast.webp` | `1280x720` | — | 1 | — | — | `114,328` (`111.6 KB`) | — | — | Scene 04 fallback / aurora poster |

**Total `assets/aurora/web/` payload:** `13,809,042` bytes (`13.17 MB` total across all 3 MP4s + 3 WebP posters; `12.85 MB` for the 3 MP4s vs `14.14 MB` for the 3 original MP4s, while doubling loop lengths for seamless ping-pong playback).
