# HERO-1 — Homepage hero + large eyewear presentation (audit + change note)

Ledger: HERO-1 (§C). Directive §9. Written 2026-12-06 with PR
`enterprise/storefront-hero-1`. This note records what the hero looked
like before, what changed, and what deliberately did not change — so
the next worker can tell a HERO-1 regression from a pre-existing limit.

## Before (main 691a320, measured 2026-12-06, Playwright + Chromium)

- The hero's 3D presentation was a **200×150 px overlay** pinned to
  the bottom-right corner of the portrait (180×140 on phones). Inside
  it the EK-902 frame projected small — the bounding-sphere fit
  includes the temples, so the front rim rendered as thin grey lines
  — and the "DRAG TO ROTATE" label plus two 24 px turn buttons crowded
  the tiny stage.
- On a 360 px phone the first viewport showed **only text** (ribbon,
  headline, subhead, paragraph, spec grid, CTAs): the portrait's top
  edge sat at ~1133 px, the 360° widget at ~1320 px. The product was
  entirely below the fold.
- The static fallback was a frosted empty box with 12 px grey text
  ("3D preview unavailable") — and the "DRAG TO ROTATE" hint stayed
  visible over it, describing an interaction that did not exist.
- The Atelier Shelf stages were **h-44 (176 px)** with framing margin
  1.08; frames projected small with empty space around them, and the
  dark EK-902 titanium read weakly on dark cards. In this environment
  the visibility suite measured light shelf ink at 0.95–1.78% against
  a 2.0% floor (8 light-theme failures overall, all pose-noisy ink
  thresholds — see the PR body for the before/after comparison).
- The two console 404s on every homepage load are the known
  `/api/ready` + `/api/site-content` probes (apiProbe tolerance, owned
  by the backend lane until PR #40 lands) — not a hero defect.
- The opening film works (Esc/Skip ends it, `data-ek-film` reaches
  `skipped-user`; with GLBs blocked it fails honestly as
  `failed:hero-glb-failed` and the site still shows).

## What changed

- **Hero 360° stage (the headline change):** the stage moved out of
  the photo overlay into a full-width stage of its own below the
  portrait (`h-[220px] sm:h-[260px]`, same card). Same drag engine,
  same EK-902 GLB, same finish re-tint via `data-ek-3d-hero`. The
  portrait is now clean — no 3D widget covering the model's shoulder —
  and the frame projects roughly 3× larger than in the old overlay.
- **Tighter framing:** new `data-ek-3d-fit` attribute on
  `eyekart-section-3d.js` (parsed, clamped 0.9–1.12); the hero stage
  uses 0.9 instead of the 1.06 default. The fit is a bounding-sphere
  fit, and the glasses' widest projected extent is ~0.95× the sphere
  and tallest ~0.5×, so 0.9 keeps headroom at every yaw and pitch the
  drag allows — verified visually at ±1.8 rad yaw (no clipping, no
  trails). Tiles keep 1.0, other stages keep 1.06.
- **Shelf:** stages h-44 → h-56 (224 px) and framing margin
  1.08 → 1.02, so shelf frames project ~6% larger on a ~27% taller
  stage.
- **Spotlight cores (visibility work, see below):** a deeper warm
  core layered over the light disc on shelf + tile stages, and a soft
  warm-white lightbox core behind the hero frame in dark theme only.
  Both are layered `background-image` additions — the original disc
  rules are untouched, so the suite's disc-presence guards still see
  them. The hero stage keeps the plain light disc.
- **Designed static fallback:** when WebGL or a GLB fails, the hero
  stage now shows the real EK-902 product photograph (the same image
  already used in the featured frame card — no new asset), the frame
  name, and an honest "3D preview unavailable on this device" note in
  theme-aware type. `showFallback` in `eyekart-section-3d.js` also
  hides the stage's hint label (`[data-ek-3d-hint]`), so "Drag to
  rotate" / "Hover to turn" no longer lingers over a dead stage. The
  footer ek915 turntable gets the same hint-hiding for free.
- **Mobile hierarchy:** below `lg` the product column (photo + 360°
  stage) now comes first (`order-first lg:order-none`); desktop order
  is unchanged. The headline is also slightly smaller on phones
  (`max-sm:text-[2.6rem]`) and hero spacing tightened a touch
  (ribbon `mb-8` → `mb-6`, left column `space-y-6` → `space-y-5`,
  section `pt-6` → `pt-4`), so the portrait's top edge now lands
  inside the first viewport at 360/390 px. The "Worn in Nairobi"
  header row no longer wraps at 360 px (chip `whitespace-nowrap`;
  the redundant "EK-902 • Kibera Titanium" label hides below `sm` —
  the same text already appears on the photo chip and the featured
  card).
- **Hero turn buttons** grew 24 px → 36 px (the stage is bigger now;
  the shelf/footer steppers are unchanged).

## Visibility-suite investigation (the 7 light failures on main)

On main 691a320 the visibility suite reads 132/8 in this VM (the
parent independently measured 133/7) — not the 140/0 the ledger
expected. All failures are light-theme local-ink checks; all static
checks, dark checks, light contrast checks and canvas-ink checks
pass. Measured on main (light, DSF=1, this VM), local ink vs floor:

| surface | main | floor | canvas ink (floor) |
|---|---|---|---|
| shelf EK-804 | 0.954% | 2.0% | 10.5% (7.0%) |
| shelf EK-102 | 1.783% | 2.0% | 9.3% (7.0%) |
| shelf EK-915 | 1.546% | 2.0% | 10.7% (7.0%) |
| shape Rimless | 0.342% | 0.5% | 10.1% (3.0%) |
| material Acetate | 1.760% | 1.8% | 10.8% (4.0%) |
| material Atelier Blends | 1.142% | 1.8% | 11.8% (4.0%) |
| material Horn | 0.671% | 1.8% | 11.5% (4.0%) |
| material Memory Polymer | 1.395% | 1.8% | 12.1% (4.0%) |

Diagnosis (evidence, not guesswork): the frames ARE rendering —
canvas ink (raw 2D-canvas alpha coverage) is 9–13% everywhere, far
above its floors. The local metric counts screenshot pixels that
differ from a radius-7 blurred copy by RGB distance > 40, so it
measures local contrast, not coverage. The failing frames are the
pale/warm ones (gold, brown acetate, horn, crystal): their metal
reflects the warm environment map, so the rendered rim colour lands
close to the mid-tone warm disc (#A89B7E) and most rim pixels sit
just below the 40 threshold (mean contrast on the failing surfaces
is 34–51, i.e. threshold-marginal), while dark frames (EK-902,
Titanium) pass easily. The lenses are large but glassy (opacity
0.32), so they contribute almost no local ink — the metric is
effectively a rim-contrast metric, and rims are 2–4 px thin.

What HERO-1 did about it (all presentation, no suite/floor changes):
the taller shelf stages + tighter framing lifted shelf EK-102
(1.783% → 3.116%) and EK-915 (1.546% → 3.049%) over the floor and
EK-804 to 1.595%; the deeper warm spotlight core behind shelf +
tile frames (effective centre ~(130, 117, 94) instead of
~(181, 169, 144)) opened the gap for bright rims and lifted the
rest over: EK-804 1.595% → 2.290%, Rimless 0.342% → 0.733%,
Acetate 1.760% → 2.604%, Atelier Blends 1.142% → 3.301%, Horn
0.671% → 2.279%, Memory Polymer 1.395% → 3.404%. Dark-framed
surfaces gave back some ink to the deeper core (shelf EK-902
6.297% → 4.318%, Titanium 2.724% → 2.119%) but stay above their
floors. Full suite on this branch: **140/0**.

Two regressions HERO-1 itself introduced, both fixed in this PR:
the bigger hero stage diluted the hero area-fraction metrics (light
canvas ink 10.408% → 7.892% vs the 8% floor; dark local ink
7.38% → 2.787% vs the 5% floor). The dark drop had a second cause:
the old overlay borrowed lightness from the portrait behind it, so
dark lenses read against a light backdrop; the new standalone stage
is dark navy, so the semi-transparent dark lenses vanish into it.
Fixes: hero fit 1.0 → 0.9 (canvas ink back to 10.2–11.0%), and a
soft warm-white lightbox core behind the hero frame in dark theme
only (dark local ink 2.787% → 5.101%, just above the 5% floor —
thin margin, see below — and the watch fired: the coordinator's
independent re-run read 4.98% (139/1, the only failure), so the core
alpha was bumped 0.88 → 0.92 and the suite re-read 140/0).

Environmental evidence (part (b) of the investigation): the same
main code, same VM, same browser, only `deviceScaleFactor` 1 → 2,
flips 3 of the 8 light failures to pass (EK-102 2.162%, EK-915
2.535%, Acetate 2.117%) and moves others by ±40–90% (Blends
1.142% → 0.731%, Memory Polymer 1.395% → 0.899%, Cat Eye
1.071% → 0.739%). The metric is highly renderer-dependent
(antialiasing coverage of 2–4 px rims at different raster scales),
so the Dec-3 floors — calibrated in the environment where 140/0
was measured — read lower in this VM's SwiftShader at DSF=1. The
shortfall was therefore partly environmental AND partly real
(pale-rim contrast vs the disc), and HERO-1's presentation changes
close it in this environment with margin on every surface except
dark hero (5.101% vs 5.0% — the thinnest margin in the suite;
pose noise flipped it on the coordinator's re-run (4.98%, 139/1) —
fixed by the core alpha 0.88 → 0.92, re-run 140/0 — and it remains
the one number to watch. No visibility-suite file or floor was
touched (the HERO-1 suite's spotlight guard was updated to the new
0.92 alpha, since it asserts the exact value).

## What was deliberately NOT changed

- Opening film: untouched (no removal, no reorder, no timing change).
- FRM-1 materials/lighting/framing recipe and the MOT-1 reveal system:
  no second reveal/animation system, no tilt/wobble/jiggling,
  no cursor-following; reduced-motion behaviour unchanged (the engines
  already gate on it; the stage is static there and the turn buttons
  do the turning).
- No prices, copy, phone, address, business facts or demo content.
  The "120+" inventory claim, the spec micro-grid (11.4 g / 85,000
  cycles / 1.74 HD), the "Worn in Nairobi" chip and the finish dots
  are exactly as they were.
- No backend lane (server API, DB, auth, admin, PRs #39/#40/#41).
- The footer ek915 turntable stays 170×130 (it is a footer ornament,
  not the hero presentation); only its fallback hint-hiding improved
  as a side effect of the engine fix.
- The shape/material tile stages (Find-your-shape / Material-stories)
  keep their framing and their plain-text fallback — they are not the
  hero presentation. Their light-theme ink floors are pose-noisy and
  remain the visibility suite's known flaky area.

## Known limits that remain (not defects introduced here)

- **H04 model limits still apply** (see FRM-1-MODEL-ACCURACY.md): the
  EK-902 GLB rim is a soft oval, not hexagonal, and rims are thin
  parametric tubes. HERO-1 makes the frame bigger and better lit; it
  cannot thicken rims or sharpen shapes. At some yaw angles the frame
  still reads thin — that is the model, not the rendering.
- **Matte Obsidian Black** still reads as bright reflective metal
  under the studio env, not flat black (ledger §E open item).
- The theme-toggle FAB can still briefly overlap the spec grid on
  phones before the first scroll (NAV-FAB hides it on scroll down;
  transient, by design).
- Real-phone 360 px check still owed (as for every storefront slice).
