# Coastal entrance — clean-room renderer (Worker B)

Our own WebGPU coastal scene for the Spexlens storefront entrance.
Built only from `~/workspace/eyekart-tests/go02-erosion/cleanroom/DESIGN.md`
and general knowledge / the published methods it cites. No reference-repo
code, shaders, or assets were copied, fetched, or inspected.

## Files

| File | What it is |
| --- | --- |
| `coastal.js` | Bootstrap: detection, lifecycle, adaptive resolution, teardown |
| `camera.js` | Tiny camera math (no three.js): drift + pointer drag |
| `data-loader.js` | `dunes.bin(.gz)` parsing + GPU upload + synthetic fixture |
| `sim.wgsl` | Shallow-water sim (depth + 2 flows/cell, Rusanov/HLL, minmod) |
| `render.wgsl` | Sky / terrain / water / walker + shadow-height doubling compute |
| `air.wgsl` | Mist + blown sand + spray (half resolution) |
| `post.wgsl` | Glow, ACES-like curve, vignette, grain |
| `fallback.js` | Poster fallback (never a blank screen) |
| `prototype.html` | Standalone interactive prototype (served under `/assets/`) |

## Run the prototype

```sh
# from the repo root
PORT=3101 node server/src/server.js
# then open http://localhost:3101/assets/js/coastal-entrance/prototype.html
```

Test hooks: `?fallback=1` forces the poster path; `?reduced-motion=1`
emulates the reduced-motion media query.

## Data

Real data (Worker A) lives in `assets/coastal/data/dunes.bin.gz` when it
lands; until then the renderer uses the synthetic fixture from
`generateSyntheticDunes()` in `data-loader.js`, which is clearly marked
and reported as `dataSource: 'synthetic'`. `assets/coastal/data/poster.png`
is a procedural placeholder until a frame captured from our own renderer
replaces it.

## Known deviations from DESIGN.md (prototype)

- DecompressionStream runs on the main thread, not in workers.
- Mist integrates 16 steps, not 30 (half resolution + dither).
- The water mesh is 352 wide (same as terrain) and samples the 240-wide
  sim with clamped x outside the sim band.
- The sim bed is the coast-frame terrain (no loop scroll inside the sim);
  the scroll is applied when placing vertices in world space, which keeps
  the 40 s loop seamless (see `render.wgsl` notes).
- The water mesh ends ~150 m out; the horizon blend relies on fog plus
  the sky's below-horizon colour match.

## Verification status

WebGPU could NOT be exercised in this VM (see
`~/workspace/eyekart-tests/go02-erosion/cleanroom/renderer/TEST-REPORT.md`):
the installed Chromium 131 build exposes no `navigator.gpu`, and a newer
browser download needs approval that timed out. The WGSL was validated
with a parser (`wgsl_reflect`) and the JS syntax-checked, but no live
WebGPU frame has been produced or screenshotted yet. The fallback,
reduced-motion and teardown paths ARE verified in the VM browser.
