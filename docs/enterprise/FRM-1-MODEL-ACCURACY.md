# FRM-1 — 3D model-accuracy limits (H04, honest note)

Ledger: FRM-1 (§C) / H04 (§B). Directive §9. Written 2026-12-06 with PR
`enterprise/storefront-frm1` (FRM-1: materials, lighting, framing, depth).
This note documents what FRM-1 did **not** change, so nobody mistakes a
rendering improvement for a model improvement.

## What the models actually are

- All 13 catalog GLBs (`assets/models/ek*.glb`) are **parametric demo
  models** generated from the same template: 11–15 meshes, 5 materials
  (`FrameMaterial`, `LensMaterial`, `AccentMaterial`, `PadMaterial`,
  `TempleTipMaterial`). They are not scans or CAD exports of the real
  physical frames, and they are not per-SKU accurate geometry.
- **EK-902 "Hexagonal" is not hexagonal.** The EK-902 GLB rim is a soft
  oval (measured 2026-12-03: rim radius ratio 1.11), not a sharp hexagon.
  The product name, copy and "Hexagonal" claims describe the real frame
  the uncle stocks; the GLB does not reproduce that shape. Do not claim
  the 3D view shows the true hexagonal geometry.
- **All rims are thin parametric tubes.** The wireframe-thin look FRM-1
  addresses is partly geometry: the rims are thin tubes with no bevel,
  no varying cross-section, no hinge detail and no true temple
  thickness. FRM-1 improves how that geometry is *lit and shaded*
  (materials, environment reflections, tone mapping, contact shadow,
  tighter framing); it cannot thicken the rims or sharpen the shapes.
  A frame that still reads thin at some angles is showing the real
  model limit, not a rendering bug.

## What FRM-1 did change (rendering only)

- `EyeKartThree.enhanceFrameMaterials` (+ studio twin): metal frames get
  envMapIntensity 1.15 / roughness ≤ 0.3, acetate 0.75, lenses genuinely
  glassy (opacity ~0.32, roughness 0.05, envMapIntensity 1.6, no depth
  write), accents 1.2. Pale frames are exempt (same 0.45 luminance cut
  as the RC2 pale-tint rule) so they do not become white mirrors.
- sRGB output + ACES filmic tone mapping on all three engines; top light
  + warm bounce added to the existing theme-gated recipe (dark values
  unchanged); soft ShadowMaterial contact shadow under each frame.
- Framing tightened: section stages 1.12 → 1.06, shelf 1.12 → 1.08
  (tiles stay 1.0); studio camera now fits each model's bounding sphere
  instead of a fixed 4.5 for every SKU.
- Ghosting fix untouched: `clearRect` before every `drawImage` in both
  copy engines; rotation still smooth, still zero trails (ghosting
  suite re-run — see PR body).

## What is still needed for true shape accuracy (not this PR)

- Real per-SKU models (scan/CAD export from the uncle's stock) for at
  least the hero SKUs, starting with EK-902 (true hexagonal rim).
- A decision from Oram (ledger §E) on the "3D frames solid/true-to-shape"
  question: whether to commission/buy real models or keep the parametric
  demo models labelled as previews.
- The procedural fallback model (`eyekart-cinematic-3d.js`) is a generic
  demo shape, not a representation of any catalog SKU; the studio says
  so in its status text ("Procedural 3D Model • Real GLB Pipeline
  Ready") and must keep saying so.

## What was deliberately not done

- No new model invented, no GLB edited, no model replaced with a static
  image, no shape claim added to product copy.
- No prices, catalog data, demo content or business facts changed.
- No backend, API, DB, auth or admin code touched.
