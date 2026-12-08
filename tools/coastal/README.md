# tools/coastal — offline dune / terrain generation (clean-room)

Everything in this directory is our own code and data, written for the
GO 02 REVISED clean-room coastal entrance (design:
`~/workspace/eyekart-tests/go02-erosion/cleanroom/DESIGN.md`).

## Provenance

The only reference material used was the public technical description at
https://akella.github.io/codevember-2026/19/coast-notes.html plus general
knowledge and the published methods it cites (Kroy / Sauermann /
Herrmann minimal dune model 2001/2002). No code, shader, packed data or
asset from the reference repository was copied, fetched, read or
inspected, and the rejected Through-the-Lens implementation (branch
`feature/go02-through-the-lens`, PR #120) was not consulted or reused.

## What it builds

| File | What |
| --- | --- |
| `dune_model.py` | Simplified continuum dune model (Kroy/Sauermann/Herrmann minimal model), our own implementation. Grid 352 x 400 cells at 0.75 m; 4 laps of 2240 steps; the five moves (wind shelter envelope, Fourier wind stress, saturating sand flux, slides at the 0.62 angle of repose, sea erosion); sand entering far inland in 11 pulses per lap; ridge shaping for dunes above ~4 m. Four laps, not the design's six — see "Known deviations". |
| `pack.py` | Samples 32 moments across the final lap, computes per-block (8x8 cells) movement maps, quantizes heights to 16-bit millimetres, writes `assets/coastal/data/dunes.bin` (+ `.gz`) and `meta.json` per the design's section 5 contract. |
| `bake_textures.py` | `hills.png` (2048x128 RGBA far-hills strip, four ridges from our own periodic noise) and `clouds.png` (512x512 greyscale tileable cloud-shadow tile). |
| `validate.py` | Checks the packed data (loop symmetry, heights, movement maps, sizes) and renders top-down heightmaps for eyeballing. |
| `README.md` | This file. |

## How to regenerate

```sh
cd <worktree root>              # branch feature/go02-erosion-coastal-entrance
python3 tools/coastal/dune_model.py --laps 4 --out tools/coastal/.cache
python3 tools/coastal/pack.py   --cache tools/coastal/.cache --data assets/coastal/data
python3 tools/coastal/bake_textures.py --data assets/coastal/data
python3 tools/coastal/validate.py --cache tools/coastal/.cache --data assets/coastal/data
```

`tools/coastal/.cache/` holds the intermediate sampled keys
(`keys_lap3.npy`, `keys_lap4.npy`, `final_state.npy`, `run_stats.json`)
and is git-ignored; the committed outputs are the four files under
`assets/coastal/data/`.

## Measured cost (this machine, 4 CPUs)

- Model: 4 laps x 2240 steps, ~74 s per lap, 296.5 s total.
- Ridge pass + movement maps + packing: ~6 s.
- Textures: ~1 s.
- Packed sizes: `dunes.bin` 9,081,664 bytes, `dunes.bin.gz`
  6,713,800 bytes (gzip ratio 0.739). **Note:** the gzipped pack is
  above the design's ~3 MB flag threshold; see "Known deviations"
  below.

## Tuning (the picture-tuned knobs)

The notes are explicit that wind strength and sand supply were tuned
for the picture, so these three numbers are ours, chosen by measurement:

- `STEP_SCALE = 0.20` — height change per step per unit flux gradient.
  Sets how fast dunes grow and migrate. Larger values move dunes faster
  than the 8-bit movement maps can follow (max 16.5 cells per key).
- `EAT = 0.0035` — per-step sea-erosion rate at reach 1. Sets how hard
  the sea cuts the shore. Too large and the shoreline retreats inland
  and eats the field (measured: at 0.008 the field was gone by lap 2,
  at 0.004 by lap 5); too small and dunes push into the sea.
- `PULSE_AMP = 1.40` — metres of sand at the peak of each of the 11
  pulses per lap. Sets the sand supply. The mass balance that holds the
  field steady is roughly: pulse supply ~= sea erosion + sea-edge
  outflow. At 0.35 the supply (~9 m3/step) was a third of the sea loss
  (~28 m3/step) and the field was mined to the waterline; at 1.00 the
  supply (~39 m3/step) roughly balances the loss but the inland field
  is still mined (mean dune height falls to 0.36 m by lap 4 — a single
  ridge plus a flat plain); at 1.40 the supply (~55 m3/step) matches
  the wind's transport capacity (~53 m3/step) and the dune field stays
  broad (mean dune height ~2.1 m). The trade-off is taller dunes (raw
  19.7 m) and a larger gzipped pack (6.7 MB).

Two implementation readings worth knowing (both documented in
`dune_model.py`):

- The stress formula's wavenumber is the *discrete* wavenumber in
  cycles per cell. With kx in radians per metre the perturbation is ~6x
  too large and the model destroys the field (measured: tau to 6.8,
  flux to 33). With cycles per cell it scales with the dune slope
  H/lambda, as in Jackson-Hunt, and tau stays in 0.5..2.5.
- The notes' kx is measured along the wind (downwind positive); our u
  axis points upwind, so the odd (B) term changes sign. That puts the
  stress maximum slightly upwind of each crest, which is what makes a
  dune grow (verified: tau peaks 8 cells upwind of a test crest).
- Sea erosion uses distance from the shoreline, not a height-only
  Gaussian: a height-only reach erodes the whole low plain at once
  (measured: it removed ~200,000 m3/lap against 30,000 m3 of supply).
- Two fixes that were tried and reverted: (1) a 12 m erosion reach
  (REACH_DIST 4 -> 12, EAT 0.0035 -> 0.005) let the sea eat the whole
  low field — the shoreline retreated 200 m inland and the volume
  crashed in one lap; (2) a 6 m surf zone at the sea edge (u < 8 always
  wet) moved the first-land cell to u = 0, which broke the erosion
  geometry and let the field accumulate sand until a dune ran away
  to 66 m (tau to 4.2, flux to 11). Both were reverted; the tuned
  values above are what survives.

## Data contract (design section 5)

`dunes.bin`: 64-byte header (`SPXDUN1`, version 1, W=352, H=400,
keys=32, cell=0.75, loop=40, bay=60, height offset -4.0 m, movement
map 50x44), then 32 keys of 400x352 uint16 heights in millimetres
above the offset, then 32 movement maps of 50x44 int8 (half-cells
along the across-coast axis, positive toward the sea, -33..+33).
Gzipped at rest as `dunes.bin.gz`. `meta.json` carries the grid, the
provenance note, heights, checksums and the validation numbers.

The 1.25x draw-time dune exaggeration is NOT baked into the keys; the
renderer applies it and `meta.json` records it.

## Validation (see also the validation report)

- Loop symmetry (lap 4 vs lap 3 at the same phase): mean |dh| 1.8436 m
  (the reference reports 2 cm).
- Loop seam (end of lap 4 vs start of lap 4): mean |dh| 1.597 m.
- Heights: −1.664..23.588 m (tallest raw dune 19.688 m, tallest after
  the ridge pass 23.588 m), no NaN, nothing below the −2.0 m sea floor.
- Movement maps: mean |d| 11.66 half-cells, max 33, 7.15% at the ±33
  limit, 26.65% zero.
- Heightmap renderings: `~/workspace/eyekart-tests/go02-erosion/
  cleanroom/terrain/heightmap_key{00,10,21}.png`, plus
  `movement_key10.png` and `profile.png`.

## Known deviations from the design / reference

- Four laps instead of six (design section 2): the field is healthy
  through lap 4 (dunes ~18 m, volume growing slowly, shoreline
  oscillating around u ~ 80-150) but destabilises in laps 5-6 — the
  beach progrades to the sea edge and the wind then blows sand off
  the domain, draining the field (measured: volume 92,000 -> 2,700
  m3 by lap 6 at PULSE_AMP 1.00). The 32 keys are sampled from lap 4,
  the last healthy lap, and the lap-3-vs-lap-4 convergence is
  reported in the validation report. A future fix would be a flux
  cap or a sand-availability limit so the transport cannot exceed
  the supply.
- The design's ~3 MB flag threshold: the gzipped pack is 6.7 MB, over
  the threshold. It is committed and flagged here and in the report
  for the coordinator to decide (generate at preview-build time vs.
  commit). The reference used a CDF 9/7 wavelet pack (~85 KB per key);
  ours is plain 16-bit + gzip per the section 5 contract, which is why
  it is larger.
- Along-coast period: our grid is 264 m along the coast (352 x 0.75 m),
  so the coast repeats every 264 m in our data, not every 480 m
  (8 bays) as in the reference. The 60 m bay in the header is the
  camera-retreat distance per loop, unchanged.
- Movement search: the notes search half-cell offsets 0..16.5 downwind
  only; we search -16.5..+16.5 so a block whose best match is a small
  upwind shift is not forced to zero.
- Renderer: mesh-based, not raymarched (design section 4); Worker B's
  scope, not this directory.
