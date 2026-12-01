# EyeKart click audit — every button, link and clickable item (2026-12-01)

- Repo: `~/workspace/projects/EyeKart`, main `5da92fd`, zero open PRs.
- Scope: all 25 directories under `Stitch/stitch_eyekart_optical_commerce_platform/`; 22 real pages
  (3 directories are not pages: `eyekart_brand_logo` is a bare SVG, the close-up portrait directory
  holds only a photo, and `optical_editorial_precision_clinic` holds only a DESIGN.md).
- Method: four parallel auditors, one per slice (front / catalog / VTO / transact). Each extracted every
  `<a>` / `<button>` / interactive form control / clickable element outside `<script>` blocks, then
  traced each one by hand through `assets/js/eyekart-router.js` (RouteMap), `assets/js/eyekart-actions.js`
  (dispatcher, capture phase), the engine files (`eyekart-store.js`, `eyekart-runtime.js`,
  `booking-engine.js`, `mpesa-service.js`, `account-engine.js`, `lens-configurator-engine.js`,
  `vto-engine.js`, `three-studio.js`, `eyekart-collection-tryon.js`) and each page's inline `<script>`.
  The 2026-10-25 audit (`~/workspace/eyekart-dead-buttons-audit.md`, 1,411 items = 1,168 WIRED + 228 DEAD
  + 15 FAKE-FEEDBACK) was used only as a cross-check; everything below was verified fresh.
- Classification: WORKS = real handler with a real effect (state change, navigation to an existing page,
  real modal/content, list re-render, step advance, VTO/3D movement, real file download). DEAD = no handler,
  or toast-only with no state change. JUMPS-TOP = `href="#"` / `href="#top"` that only scrolls to the top.
  FAKE-FEEDBACK = success/confirmation wording without doing the thing. MISSING-PAGE = the target
  content does not exist. A demo-only flow counts as WORKS when the front-end flow really runs and its
  wording does not claim a real-world outcome that did not happen.

## Grand totals

| | Count |
|---|---:|
| Clickables audited (static markup) | 1,507 |
| Plus JS-injected clickables (all WORKS) | 27 |
| **Grand total** | **1,534** |
| WORKS | 1,430 static + 27 injected = 1,457 |
| DEAD | 43 |
| FAKE-FEEDBACK | 16 |
| MISSING-PAGE | 18 |
| JUMPS-TOP | **0** |
| `href="#"` occurrences (whole files) | 1,008 — every one carries a `data-path` the router intercepts, or is rescued by the router's text-match fallback; none jumps to the top |
| `href="#top"` occurrences | **0** |

Headline: **no clickable on the site jumps to the top of the homepage.** The router intercepts every
`href="#"` and navigates to a real page. What is broken is narrower and specific: 43 dead controls,
16 fake-feedback items, 18 missing-content targets, and one large cross-cutting cluster — the footer
legal links (see §5). The stale October audit's 228 dead items have mostly been fixed by the
`eyekart-actions.js` dispatcher and the engines added in PRs #24–#32; the items below are the
remainder, plus new failure modes those mechanisms introduced.

## Per-page count table

| Page | Total | WORKS | DEAD | JUMPS-TOP | FAKE | MISSING |
|---|---:|---:|---:|---:|---:|---:|
| eyekart_grand_optical_homepage | 149 static + 25 injected | 171 | 3 | 0 | 0 | 0 |
| eyekart_integrated_spatial_optical_master_experience | 107 static + 1 injected | 101 | 7 | 0 | 0 | 0 |
| eyekart_optical_catalog_faceted_filters | 163 | 156 | 7 | 0 | 0 | 0 |
| eyekart_catalog_collection_live_try_on_studio_active_mode | 92 | 90 | 2 | 0 | 0 | 0 |
| eyekart_3d_product_detail_studio | 98 | 96 | 1 | 0 | 1 | 0 |
| eyekart_optical_catalog_quick_view_dimension_blueprint | 85 | 83 | 1 | 0 | 1 | 0 |
| eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | 87 | 79 | 8 | 0 | 0 | 0 |
| eyekart_precision_lens_configurator | 99 | 92 | 7 | 0 | 0 | 0 |
| eyekart_live_camera_virtual_try_on_vto_studio | 85 | 84 | 0 | 0 | 1 | 0 |
| eyekart_mobile_split_screen_vto_comparison | 23 | 19 | 1 | 0 | 3 | 0 |
| eyekart_split_screen_comparison_vto_frame_a_vs_frame_b | 86 | 83 | 2 | 0 | 1 | 0 |
| eyekart_vto_calibration_pd_biometric_scanner | 71 | 70 | 0 | 0 | 1 | 0 |
| eyekart_clinic_appointment_28_point_eye_exam_booking | 61 | 58 | 1 | 0 | 0 | 2 |
| eyekart_desktop_m_pesa_express_checkout | 34 | 32 | 0 | 0 | 0 | 2 |
| eyekart_mobile_m_pesa_stk_push_checkout | 8 | 8 | 0 | 0 | 0 | 0 |
| eyekart_m_pesa_payment_verified_live_courier_dispatch | 36 | 33 | 0 | 0 | 1 | 2 |
| eyekart_order_confirmation_live_nairobi_courier_tracking | 32 | 29 | 0 | 0 | 1 | 2 |
| eyekart_customer_account_orders_prescriptions_management | 48 static + 1 injected | 41 | 3 | 0 | 3 | 2 |
| eyekart_clinical_examination_report_precision_diopter_summary | 37 | 34 | 0 | 0 | 1 | 2 |
| eyekart_corporate_optical_insurance_claim_pre_authorization | 37 | 35 | 0 | 0 | 0 | 2 |
| eyekart_claim_approved_electronic_pre_auth_letter_modal | 34 | 31 | 0 | 0 | 1 | 2 |
| eyekart_kra_etr_tax_invoice_clinical_ophthalmic_certificate | 35 | 32 | 0 | 0 | 1 | 2 |
| **TOTAL (static)** | **1,507** | **1,430** | **43** | **0** | **16** | **18** |

## 1. Front pages — full problem list

Format: page | label | line | current behaviour | fix.

### Homepage (3 DEAD)
- eyekart_grand_optical_homepage | Privacy Policy | L1590 | `data-path="nairobi-clinics"` — lands on the eye-test booking page, not privacy content. | Repoint to `privacy-policy` (see §5).
- eyekart_grand_optical_homepage | Clinical Disclaimers | L1590 | Same misroute as above. | Repoint to `terms-conditions` (see §5).
- eyekart_grand_optical_homepage | Warranty Protocol | L1590 | Same misroute as above. | Repoint to `warranty-protocol` (see §5).

### Spatial master experience (7 DEAD)
- eyekart_integrated_spatial_optical_master_experience | Finish dot — Champagne Gold & Obsidian Acetate (KSh 18,500) | L312 | `<button class="swatch-btn">` with no handler on this page (the homepage-only engines are not loaded here). Click does nothing. | Add `data-ek-action="swatch"` (the `swatch` case already sets the variant + tints viewer images).
- eyekart_integrated_spatial_optical_master_experience | Finish dot — Raw Satin Japanese Titanium (KSh 21,500) | L313 | Same — no handler. (Also a stale price: the catalog has no such finish price.) | Same fix; the swatch case rebuilds the price from the catalog.
- eyekart_integrated_spatial_optical_master_experience | Finish dot — Milled Obsidian Midnight Black (KSh 17,900) | L314 | Same — no handler; stale price. | Same fix.
- eyekart_integrated_spatial_optical_master_experience | Finish dot — Amber Rift Havana Tortoise (KSh 19,800) | L315 | Same — no handler; stale price. | Same fix.
- eyekart_integrated_spatial_optical_master_experience | Clinic card — Westlands Square Atelier | L1088 | `<div class="clinic-radio-card">` with no click handler on this page; only the tiny radio dot toggles natively, with no highlight update. | Copy the homepage inline-script card binding into this page: click → highlight card + check its radio.
- eyekart_integrated_spatial_optical_master_experience | Clinic card — Sarit Centre Eye Lab | L1099 | Same — card-body click does nothing. | Same fix.
- eyekart_integrated_spatial_optical_master_experience | Clinic card — Junction Mall Studio | L1110 | Same — card-body click does nothing. | Same fix.

### Front pages — works-but-broken notes (fix with the above)
- Spatial `dim-hud` (L261, `#btn-dimension-hud`) hides itself: the `dim-hud` case selects `[id*="dimension" i], [id*="hud" i], [id*="caliper" i]`, which matches the button's own id, so the first click hides the button and the toggle can never be switched back without a reload. Fix: exclude the button from the selector.
- Confirm button label (homepage L1255 / spatial L1185): "Confirm Appointment via SMS" — no SMS is ever sent. The confirmation copy is honest, so this is a label fix, not fake feedback. Relabel to "Request Appointment — Clinic Confirms by Phone".
- Clinic radio-card selection does not feed the booking: `gatherBooking` uses the saved clinic from localStorage (or defaults to Sarit Centre) and never reads the checked `clinic_location` radio, so picking a card changes the highlight but not the clinic named in the confirmation. Fix: read the checked radio in `gatherBooking`.
- Spatial face-shape tiles (L407–427): Oval/Heart/Diamond navigate to the catalog with no filter (`face-pill` only maps round/square). Fix: give the buttons `data-ek-shape` values the case already handles, or extend `face-pill` to map all five shapes.
- Homepage footer "Pupillary Distance (PD) Scanner" (L1590) links to `virtual-try-on`, not to the dedicated `vto-calibration` page (route exists). Change `data-path` to `vto-calibration`.
- The spatial page has no footer at all (page ends at the booking section). Add a footer matching the homepage's.

## 2. Catalog & product pages — full problem list

### Catalog faceted filters (7 DEAD)
- eyekart_optical_catalog_faceted_filters | Grid view (grid_view) | L421 | `data-ek-action="view-mode"` + `data-ek-view="grid"`, but the dispatcher reads `data-ek-mode` (absent), so mode is `""` and the grid never changes layout. | Change the button to `data-ek-mode="grid"` and implement the grid/editorial class switch in the `view-mode` case.
- eyekart_optical_catalog_faceted_filters | Editorial view (view_agenda) | L424 | Same attribute mismatch; silent no-op. | Same fix, `data-ek-mode="editorial"`.
- eyekart_optical_catalog_faceted_filters | VTO Face Wall (view_in_ar) | L427 | Same mismatch; the `mode === "vto"` branch that should navigate to the try-on studio is never reached. | Same fix, `data-ek-mode="vto"`.
- eyekart_optical_catalog_faceted_filters | Pagination "3" | L1180 | Only 12 cards exist, `PAGE_SIZE = 6` → 2 pages; clicking 3 only toasts "This catalog has 2 pages — page 3 doesn't exist". | Remove the hard-coded page-3 button and re-render pagination from the real page count (13 cards once EK-902 is added → 3 pages).
- eyekart_optical_catalog_faceted_filters | Pagination "11" | L1182 | Same: toast-only; page 11 can never exist. | Remove the page-11 button; generate pagination from `Math.ceil(visible / 6)`.
- eyekart_optical_catalog_faceted_filters | Pagination prev (chevron_left) | L1175 | Carries the `disabled` attribute, so it can never be clicked. | Enable/disable it from `applyPage()` (disabled only on page 1).
- eyekart_optical_catalog_faceted_filters | Footer email input ("Your email address...") | L1233 | Text field with no submit path: "Join Inner Circle" opens WhatsApp and ignores whatever was typed; Enter does nothing. | Wire the input to the join flow (include the address in the WhatsApp message) or remove the field. Same issue on all pages with this footer (see §5 note).

### Collection try-on studio (2 DEAD)
- eyekart_catalog_collection_live_try_on_studio_active_mode | "Currently Wearing" (EK-804 card button) | L388 | Plain `<button>` with no handler; clicking it only re-selects the already-active card — no visible change. | Give it the same `data-ek-action="tryon-face"` as the other cards.
- eyekart_catalog_collection_live_try_on_studio_active_mode | Footer email input | L578 | Same as catalog L1233: no submit path. | Same fix.

### 3D product detail studio (1 DEAD, 1 FAKE)
- eyekart_3d_product_detail_studio | "Buy Frame Only" (shopping_bag) | L375 | FAKE-FEEDBACK — `onclick="buyFrameOnly()"` only toasts "Frame only (KSh 11,500) added to Optical Bag" and never touches `EyeKartStore`, so the bag count does not change. | Replace the toast-only body with `EyeKartStore.addCartItem({ sku: <selected SKU> })` and only then toast.
- eyekart_3d_product_detail_studio | Footer email input | L766 | Same as catalog L1233. | Same fix.

### Quick view (1 DEAD, 1 FAKE)
- eyekart_optical_catalog_quick_view_dimension_blueprint | "Buy Frame Only" (buy-frame-only-btn) | L444 | FAKE-FEEDBACK — inline handler only swaps the label to "In Optical Bag (KSh 10,500)" after an 800 ms fake delay; never calls the store. | Call `EyeKartStore.addCartItem({ sku: "EK-804" })` in the handler and keep the label change as the confirmation of a real add.
- eyekart_optical_catalog_quick_view_dimension_blueprint | Footer email input | L601 | Same as catalog L1233. | Same fix.

### Comparison matrix (8 DEAD)
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | "Add 4th Frame +" (add_circle) | L219 | Plain `<button>` with no handler, id or `data-path`; click does nothing. | Give it a real handler — navigate to the catalog (compare-pick) — or remove it.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | "Configure Lenses" (column 1) | L268 | Plain `<button>` with no handler. | Add `data-path="lens-customizer"` with the column's SKU (as the runtime-generated version does).
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | "Configure Lenses" (column 2) | L300 | Same — no handler. | Same fix.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | "Configure Lenses" (column 3) | L332 | Same — no handler. | Same fix.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | VTO icon button (column 1, title "Launch 3D WebGL Camera VTO") | L269 | Plain `<button>` with only a title; no handler. | Add `data-path="virtual-try-on"` with the column's SKU.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | VTO icon button (column 2) | L301 | Same — no handler. | Same fix.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | VTO icon button (column 3) | L333 | Same — no handler. | Same fix.
- eyekart_optical_comparison_matrix_multi_sku_technical_spec_studio | Footer email input | L909 | Same as catalog L1233. | Same fix.
- (Uncounted, runtime-created) "Select Frame +" inside the Empty Slot injected by `removeSku()` — injected with no handler. Bind it (same destination as "Add 4th Frame +") when the empty-slot HTML is injected.

### Lens configurator (7 DEAD)
- eyekart_precision_lens_configurator | Prescription tab "Upload Photo/PDF" | L417 | Click only switches the tab highlight and stores `prescriptionMode="upload"`; no upload control exists anywhere on the page (zero `<input type="file">`). | Add a real file-picker + upload panel for this tab.
- eyekart_precision_lens_configurator | Prescription tab "Saved Rx / folder_shared" | L422 | Highlight + stored mode only; no saved prescription is ever loaded or listed. | Load the saved Rx from `EyeKartStore` into the OD/OS fields when this tab is picked.
- eyekart_precision_lens_configurator | Prescription tab "WhatsApp / Email" | L427 | Highlight + stored mode (`PENDING_SUBMISSION`) only; nothing is sent anywhere. | Open the WhatsApp handoff with the prescription summary, as the `join` action does.
- eyekart_precision_lens_configurator | "Reset Form" | L439 | `data-ek-action="form-reset"` looks for `btn.closest("form")`, but the page contains no `<form>` element, so nothing resets — only a "Form cleared." toast. | Wrap the configurator controls in a `<form>` so `form.reset()` works, or implement a manual reset that clears engine/store state and re-renders.
- eyekart_precision_lens_configurator | Right Pupil (OD PD) slider | L552 | `<input type="range">` with no listener; the thumb moves but the "31.5 mm" readout never updates and the value is never stored. | Bind an `input` listener that updates the readout and saves the PD to the store/engine (as the UV slider does).
- eyekart_precision_lens_configurator | Left Pupil (OS PD) slider | L559 | Same: no listener, readout stuck at "32.0 mm", value never stored. | Same fix.
- eyekart_precision_lens_configurator | Footer email input | L820 | Same as catalog L1233. | Same fix.

### Catalog slice — works-but-misleading notes
- The catalog grid renders 12 cards (EK-804 … EK-001). Hero frame EK-902 (KSh 18,500) has no card in the grid — add one, which also makes pagination page 3 real.
- Catalog "Reset (4)" has two click handlers that fight: the page inline script unchecks all aside checkboxes while the runtime reset handler checks them all again — the list re-renders correctly but checkbox visuals end up inconsistent with the applied filters.
- Quick-view thumbnails carry `data-img="placeholder"` and only change the angle label and CAD HUD; the main frame image never swaps between angles.
- 3D studio M-PESA button (L384) is labelled "Express M-PESA 1-Tap Checkout (KSh 14,800)" but the `pay-pending` handler honestly records the order as pending and states no STK push was sent. The outcome is honest; only the label overpromises.

## 3. Virtual try-on pages — full problem list

### VTO live camera studio (1 FAKE)
- eyekart_live_camera_virtual_try_on_vto_studio | Measurement Protocol Info (help_outline, `#toggleCalibrationHelp`) | L146 | FAKE-FEEDBACK — only shows a toast: "Calibrated Fitting PD: ~63.5 mm (Non-clinical optical estimate)" — no measurement runs; 63.5 is the engine's hardcoded default, never updated by any measurement. | Wire it to the real PD flow (navigate to `vto-calibration` / run a MediaPipe iris measurement) or relabel it as an info tooltip that opens an explanatory modal instead of stating a PD value.

### VTO mobile split-screen (1 DEAD, 3 FAKE)
- eyekart_mobile_split_screen_vto_comparison | Snapshot (photo_camera icon, `data-ek-action="snapshot"`) | L32 | DEAD — the `snapshot` case finds no card canvas/img in the toolbar scope, so it falls through to `nav('virtual-try-on')`: it navigates away to the live VTO page and captures/downloads nothing. | Give the mobile page its own capture handler (composite the two portrait panels to canvas and trigger a real download, as `vto-engine._captureSnapshot()` does on VTO-LIVE), or remove the camera button.
- eyekart_mobile_split_screen_vto_comparison | "92% Fit — The Karen Round, Italian Acetate, KSh 11,200, Swap" (`data-ek-action="tray-swap"`, no `data-ek-sku`) | L297 | FAKE-FEEDBACK — `swapFrameB()` uses `closestCard()` = the button's parent (the whole ribbon div), so `querySelector('img')` always returns the first tray image (EK-804); tapping Karen Round swaps in EK-804's product photo and toasts "Frame B is now this frame." | Make `swapFrameB()` use the clicked button's own `<img>` (or add `data-ek-sku` + a per-card wrapper class) so each tray card swaps in its own frame.
- eyekart_mobile_split_screen_vto_comparison | "97% Fit — The Gigiri Hybrid, Browline Duo, KSh 14,500, Swap" | L310 | Same wrong-frame bug — swaps in EK-804, not the Gigiri Hybrid. | Same fix.
- eyekart_mobile_split_screen_vto_comparison | "94% Fit — Kilimani Square, Heavy Matte, KSh 13,200, Swap" | L323 | Same wrong-frame bug — swaps in EK-804, not Kilimani Square. | Same fix.

### VTO split-screen A vs B (2 DEAD, 1 FAKE)
- eyekart_split_screen_comparison_vto_frame_a_vs_frame_b | Scroll Previous (chevron_left, `data-ek-action="scroll-tray" data-ek-dir="prev"`) | L523 | DEAD — the tray is a CSS grid, not a scroll container; the case finds nothing scrollable and only toasts "Nothing more to scroll here." | Make the tray a horizontal scroll ribbon (`overflow-x-auto`) so `scrollBy()` has something to scroll, or remove both chevrons.
- eyekart_split_screen_comparison_vto_frame_a_vs_frame_b | Scroll Next (chevron_right, `data-ek-action="scroll-tray" data-ek-dir="next"`) | L526 | Same — grid tray, toast only. | Same fix.
- eyekart_split_screen_comparison_vto_frame_a_vs_frame_b | "Add Both to Home Box (2/4)" (`data-ek-action="homebox"`, no `data-ek-sku`) | L635 | FAKE-FEEDBACK — the `homebox` case falls back to the single store-selected SKU, so only 1 frame is added (toast honestly reports "Home try-on box: 1/4" and the label rewrites to "(1/4)"); the label promises both frames. | Pass both SKUs explicitly (`data-ek-sku="EK-902,<Frame B sku>"`, as the mobile page does) or relabel the button "Add Frame A to Home Box".

### VTO PD calibration scanner (1 FAKE, plus 2 dead inputs)
- eyekart_vto_calibration_pd_biometric_scanner | "Dual AI Iris Calibrator" mode tab (`#modeBtnB`, `onclick="switchMode('ai')"`) | L180 | FAKE-FEEDBACK — `switchMode('ai')` only hides the card guide/instruction box; no iris measurement, no AI and no camera analysis runs anywhere on this page, and the displayed PD stays at the hardcoded 63.5 mm. | Implement a real iris-based measurement (MediaPipe iris landmarks + a scale reference) or rename the mode to what it does and remove the "AI Calibrator" claim.
- eyekart_vto_calibration_pd_biometric_scanner | OD (Right) input (`#odInput`, default 31.5) | L321 | DEAD — no listener anywhere; typing changes nothing (display total ignores it; OD/OS readout spans are static text). | On input, update the OD readout and recompute the total as OD+OS.
- eyekart_vto_calibration_pd_biometric_scanner | OS (Left) input (`#osInput`, default 32.0) | L328 | DEAD — same as OD above. | Same fix.

### VTO — engine-level findings (affect whole pages)
1. **Camera is requested on pages with no camera viewport.** `eyekart-runtime.js` runs `EyeKartVTO.init()` for all 4 pages and `init()` calls `startCamera()` unconditionally. Only VTO-LIVE has `#vtoViewportStage`, so on mobile, split-AB and PD the stream is never displayed — yet `startCamera()` still prompts for camera permission, holds the stream open until unload, and fires the toast "Live camera feed mounted with real-time AR tracking". Fix: only call `startCamera()` when a viewport stage/video element actually exists on the page.
2. **The PD "scan" does not exist.** VTO-PD has no `<video>`, no start-scan button and no measurement code: the viewport is a static portrait `<img>`, the result "63.5 mm" is hardcoded in the HTML and in the input defaults, and the page still claims "Confidence: 99.4%", "Measurement calculated using calibrated perspective matrix. Certified acceptable for high-index progressive and single-vision lens glazing in Kenya." and "Precision Verified: 63.5 mm Total PD — CALIBRATED", with Step 1 "Camera Init" shown as completed. The only PD value that is ever real is one the user types by hand (manual mode). Fix: implement a real camera-based measurement, or label the 63.5 mm as a default/estimate and remove the "CALIBRATED" / "99.4%" claims until a real measurement runs.
3. **"3D" is claimed where only 2D exists.** Header nav "3D Try-On Studio", the PD step rail "3D Atelier Try-On", and "Capture AR Lookbook" describe the VTO as 3D. The engine is real MediaPipe 478-point face-landmark tracking, but the eyewear overlay is a parametric 2D canvas drawing; no GLB/3D frame model is rendered on these pages.
4. **Frame swaps replace a portrait with a product photo.** Both `swap-b` and `tray-swap` set `imgB.src` to a catalog gallery image / tray product shot, so the Frame B panel stops being a photo of a model wearing the frame and becomes a product shot on a plain background.
5. **"Bare face" does not remove the frames.** `#toggleBareFace` (VTO-LIVE L249) only shows a dimming scrim + a pill reading "Bare Face Reference Active • Frames Suppressed"; the 2D frame overlay is never hidden, just blurred/dimmed underneath. Fix: hide the overlay canvas while held, or reword the pill.
6. **Mobile home-box stores a non-catalog SKU.** `data-ek-sku="EK-902,MR-104"` (mobile L357) — `MR-104` does not exist in `catalog-data.js`, and `addToBox()` stores raw strings without validation, so the box can hold a SKU no page can resolve. Fix: use a real second SKU or validate against the catalog.
7. **VTO-LIVE "Order 4-Frame Home Try-On" goes to booking, not an order.** `#btnOrderHomeTryOn` (L463, `vto-homebox`) adds the selected SKU to the local try-on box and navigates to `book-eye-test`. Real state change + navigation, but no order is placed. Fix: relabel to "Arrange Home Try-On".
8. **Split-AB tray cards look clickable but only the button is.** Each tray card div carries `group cursor-pointer` but has no click handler — only its "Swap In" button works. Fix by adding the swap to the card click or dropping `cursor-pointer`.
9. **Mobile Split/Swipe/Fade pill highlight stays stuck.** The actions capture-phase listener `stopPropagation()`s every `[data-ek-action]` click, so the inline active-pill class swap never runs; the view mode itself changes correctly but the highlight stays on "Split A/B". Fix: update the pill classes inside the actions `view-mode` case.

## 4. Booking / checkout / account pages — full problem list

### Booking (1 DEAD)
- eyekart_clinic_appointment_28_point_eye_exam_booking | "Calendar" date-picker button (`data-ek-action="cal-focus"`) | L596 | DEAD — no `input[type="date"]` and no `<select>` exists anywhere on the booking page (0 matches), so the `cal-focus` case always falls through to `toast('No date field on this page.')`. | Point it at the date-chip row (`#stage-datetime`): scroll to and focus the first date chip, or remove the button.
- Booking validation gap (not counted as DEAD — the confirm works, but): there is no `<form>` and no `data-ek-action="booking-form"` on the page, so no validation runs — no `required` attributes on any input, and empty name/phone still "saves" (store fills date/time/clinic defaults). Fix: add `required` + a name/phone check in the `booking-confirm` case before saving.

### Account (3 DEAD, 3 FAKE)
- eyekart_customer_account_orders_prescriptions_management | "Biometric 3D Scans & PD Profile" tab | L133 | DEAD — `_bindTabs` binds it and toasts "Switched to: Biometric 3D Scans", but `_renderTabContent` has no view for it; the `else` branch just re-shows the default Orders content. Tab highlight changes, content does not. | Render a real scans/PD view (or hide/disable the tab until one exists).
- eyekart_customer_account_orders_prescriptions_management | "Home Try-On Trial Box" tab | L137 | DEAD — same as above: toast + highlight, `_renderTabContent` else-branch re-shows Orders content; no try-on-box content is ever rendered. | Render the saved try-on box (`eyekart-tryon-box` in localStorage) as a tab view, or hide the tab.
- eyekart_customer_account_orders_prescriptions_management | "WhatsApp Dr. Farida Directly" | L564 | DEAD — no handler. `account-engine.js` binds WhatsApp with `.find()` (first match only), which returns "Concierge WhatsApp" (L110), so this second button is never bound. | Bind by id/text ("Dr. Farida") or bind all WhatsApp buttons.
- eyekart_customer_account_orders_prescriptions_management | "Full Dossier PDF" (`download`, `dossier`) | L106 | FAKE-FEEDBACK — downloads a `.txt` dossier summary, not a PDF. | Relabel "Download dossier summary (.txt)" or generate a real PDF.
- eyekart_customer_account_orders_prescriptions_management | "Certificate of Authenticity" (`download`, `certificate`) | L310 | FAKE-FEEDBACK — downloads a `.txt` summary whose own disclaimer says "Verify serial numbers at the clinic" — not a certificate of authenticity. | Relabel "Download authenticity summary (.txt)" or issue a real certificate file.
- eyekart_customer_account_orders_prescriptions_management | "Download Invoice #54210" (`download`, `invoice`) | L340 | FAKE-FEEDBACK — downloads a `.txt` receipt summary, not the invoice itself. | Relabel "Download invoice summary (.txt)" or generate the real invoice.

### Download buttons (FAKE — label promises a signed PDF, handler downloads an unsigned .txt)
All go through the `download` case in `eyekart-actions.js` → `downloadText()`, which builds a plain-text file from on-screen amounts and a disclaimer ("generated on this device… not a signed clinical document" / "not filed with the insurer"). A real file IS produced, but it is not the artifact the label names.
- eyekart_m_pesa_payment_verified_live_courier_dispatch | "KRA ETR Tax Invoice (PDF)" (`download`, `taxinvoice`) | L101 | Downloads `<ref>-taxinvoice.txt`, not a PDF tax invoice. | Relabel "Download tax invoice summary (.txt)" or generate a real PDF.
- eyekart_order_confirmation_live_nairobi_courier_tracking | "Clinical Tax Invoice (PDF)" (`download`, `taxinvoice`) | L43 | Same: downloads `<ref>-taxinvoice.txt`, not a PDF. | Relabel "Download tax invoice summary (.txt)" or generate a real PDF.
- eyekart_clinical_examination_report_precision_diopter_summary | "Download Signed PDF Dossier 2.4 MB" (`download`, `dossier`) | L82 | Downloads an unsigned `.txt`; nothing is signed, it is not a PDF, and it is not 2.4 MB. | Relabel "Download dossier summary (.txt)" and drop "Signed" / "2.4 MB", or generate a real signed PDF.
- eyekart_claim_approved_electronic_pre_auth_letter_modal | "Download Signed Pre-Auth" (`download`, `preauth`) | L389 | Downloads a `.txt` whose disclaimer says "Draft pre-authorization letter prepared on this device — not filed with the insurer" — not a signed pre-auth letter. | Relabel "Download pre-auth draft (.txt)" or generate the real signed letter.
- eyekart_kra_etr_tax_invoice_clinical_ophthalmic_certificate | "Signed PDF Dossier (2.4 MB)" (`download`, `dossier`, `id="downloadPdfBtn"`) | L31 | Same as the clinical report: unsigned `.txt`, not a PDF, not 2.4 MB. | Relabel "Download invoice summary (.txt)" or generate a real signed PDF.

### Transact — works-with-caveats (label honesty, not wiring)
- All three STK/PIN buttons (desktop checkout L132 "Trigger M-PESA STK Push", mobile L210 "Resend STK Push", mobile L223 "I Have Entered My PIN", booking L839 "Instant M-PESA STK Push") are labelled as if a real push/PIN verification happens; the handler honestly saves a PENDING order and says no push was sent. Relabel to match the handler (e.g. "Save pending order — pay at clinic / Till 889211").
- Booking confirm (L834) is labelled "Reserve Slot" but the confirmation itself says no slot is held until the clinic confirms by phone.
- "Subscribe" (footer, every page) opens WhatsApp instead of an email/newsletter signup; relabel "Get updates on WhatsApp" or wire a real email subscribe.
- Claim-approved page presents an "Approved" letter with no on-page demo/not-filed wording (the download disclaimer says draft; the letter itself does not). Add on-page demo wording.
- **Order tracker is a static picture:** the timeline/ETA ("ETA 24 Mins (16:14 EAT)") is hardcoded text; only the order id, receipt and total hydrate from a stored local order. No live GPS, no updating ETA. Fix: compute the ETA/status from the stored order's timestamp and update it over time.
- Mobile checkout countdown: two timers (inline script + `mpesa-service.js`) both tick `#countdownTimer`; harmless duplication, remove one.
- **Dormant fake code (not live, but still in the files):** the stale audit's fake handlers are neutralised only because `eyekart-actions.js` runs a document-level capture-phase listener that calls `stopPropagation()` — the fake inline `handleStkPush()` ("Payment Received", ref QKE84920AL), the mobile PIN/Resend fakes, and `mpesa-service.js`'s fake-success path (`triggerStkPush` success branch, `_completePaymentDemo`) are all still in the files. If `eyekart-actions.js` ever fails to load, the fakes return. Consider deleting the fake success copy.

## 5. Cross-cutting cluster — footer legal links (48 links, one root cause)

Every page's footer carries legal links. They all point at the wrong place or at content that does
not exist. The router already has the routes — `privacy-policy` → account page `?tab=privacy` and
`terms-conditions` → account page `?tab=terms` — but `account-engine.js` only handles
`tab=wishlist|prescriptions|scans|tryon`; `?tab=privacy` and `?tab=terms` fall through, the account
page loads on its default Orders tab, and no privacy/terms content exists anywhere on that page.
There is no `warranty-protocol` route at all.

| Pages | Links | Current destination |
|---|---|---|
| Homepage (L1590) | Privacy Policy, Clinical Disclaimers, Warranty Protocol | All three carry `data-path="nairobi-clinics"` → eye-test booking page |
| Catalog slice, 6 pages | Privacy Policy, Clinical Disclaimers, Warranty Protocol (×3 each) | All carry `data-path="nairobi-clinics"` → booking page |
| VTO slice, 3 desktop pages | Privacy Policy, Clinical Disclaimers, Warranty Protocol (×3 each) | All carry `data-path="nairobi-clinics"` → booking page |
| Transact slice, 9 pages | "Privacy & Patient Records" + "Prescription Warranty" (×2 each) | `data-path="privacy-policy"` / `"terms-conditions"` → account page, Orders tab (no privacy/terms content) |

Fix (one root-cause fix for all 48): (1) add `privacy`, `terms` and `warranty` views to
`account-engine.js` `_renderTabContent`, with real content assembled from the site's own copy
(privacy wording, clinical disclaimers, 2-year structural warranty + 30-day prescription fit
guarantee); (2) add a `warranty-protocol` route to the router → account page `?tab=warranty`;
(3) repoint every footer legal link to `privacy-policy` / `terms-conditions` / `warranty-protocol`
as its label requires. In the per-slice counts these 48 links sit in different categories
(3 in DEAD, 18 in MISSING-PAGE, 27 counted as WORKS-but-wrong-destination); they are one fix.

## 6. Cross-cutting cluster — footer email + Join (all pages)

The footer email input ("Your email address...") has no submit path on any page: the adjacent
"Join Inner Circle" button opens WhatsApp and ignores whatever was typed, and Enter does nothing.
Fix once, in the `subscribe` case in `eyekart-actions.js`: read the adjacent email input; if an
address is typed, include it in the WhatsApp message (and validate it); if empty, keep the current
WhatsApp behaviour. Also relabel "Subscribe" to "Get updates on WhatsApp" so the label matches
the action.

## 7. What was verified WORKS (highlights)

- **Navigation:** every `data-path` value used on every page exists in the router RouteMap and
  every target directory exists; header, mega-menu, card, footer and sticky-bar links all navigate.
  The 13 bare `href="#"` links (no `data-path`) are rescued by the router's text-match interception.
- **Catalog:** 16 sidebar checkboxes, gender/shape/width pills, bridge + price sliders, live search,
  sort select (real in-place re-order), filter chips, Reset / "Clear all criteria", pagination 1/2/next,
  12 wishlist hearts, 12 "360 / View in 3D" buttons, 12 "Try-On Live" links.
- **Product / configurator:** 3D studio light presets, angle thumbnails, colourways, fit modal,
  blueprint toggle; quick-view thumbnails/swatches; matrix Show-all/Differences-only, accordions,
  remove-column, share, print, clear-selection; configurator vision cards, lens-index radios,
  coating checkboxes, Rx selects, UV slider, PD Single/Dual toggle, Rx help modal, Save Configuration.
- **VTO:** camera + MediaPipe 478-point tracking on VTO-LIVE, frame picker (5 cards), finish swatches,
  lighting presets, anti-reflective toggle, mirror/fullscreen, real 1280×720 JPEG capture/download;
  split A/B view modes (Split/Swipe/Fade/Quad) with a working slider; pose-lock; light menu; homebox.
- **Booking:** clinic/tier/doctor cards, date chips, time buttons, "Book Concierge Van" (saves to
  localStorage), Google/Apple/Outlook calendar buttons (real template / real `.ics`), confirm saves a
  demo appointment with an honest confirmation ("Request saved … The clinic confirms by phone. No SMS
  is sent automatically, and no slot is held until the clinic confirms.") and a demo ref (`APT-YYYY-####`).
- **Checkout:** `pay-pending` flow is honest — a demo order is saved in localStorage and the panel
  states plainly "Payment pending — no M-PESA push was sent… Pay at the clinic or via M-PESA Till 889211".
  Pay-method switches, card terminal, claim-save draft (with "Not yet filed with the insurer").
- **Account / clinical / insurance:** Orders + Prescriptions Vault tabs switch real content; wishlist
  tab (injected) works; Upload Prescription, Reroute modal (saves address), Reorder/Reglaze, Print,
  Apply Rx, Consult; SPH/CYL transpose does the real plus/minus-cylinder math; "Configure Lenses with
  This Rx" loads a verified Rx into the store; insurance submit is consent-gated and saves a draft
  with a `JUB-OPT-…` ref and "Not yet filed with the insurer"; audit-log modal; file picker lists
  chosen filenames; KRA invoice populates the ETR number from a stored order and stamps Nairobi time.
- **Homepage / spatial:** header (location picker saves preferred clinic, KSh Finder, badges), hero
  3D stage turn buttons + finish dots (rebuilt from catalog variants), shelf turn buttons + wishlist
  hearts + spin360, face-shape tiles (swap the recommendation panel), lens-index buttons (persist),
  booking form, clinic map (markers update the info panel, "Send a wave" animates), theme toggle,
  opening-film Skip. Spatial: light-toggle, coating/lens-index buttons, booking form.

## 8. Method note / limits

- Static trace only (no live-browser run in this audit): classifications rest on reading the handlers
  and the event-flow order. A live-browser pass should re-confirm the three STK buttons and one `.txt`
  download end-to-end (the capture-phase interception in `eyekart-actions.js` is load-bearing for
  those verdicts).
- Counting rules differed slightly between slices (Part B counted interactive form controls and
  clickable divs in its totals; Parts A/C/D counted `<a>` + `<button>` plus explicitly noted
  clickables). The grand total (1,507 static) is the sum of the four slices' reported totals.
- Excluded: `eyekart_brand_logo` (bare SVG, 0 clickables), the close-up portrait directory (photo
  only, 0 clickables), `optical_editorial_precision_clinic` (DESIGN.md only, no `code.html`,
  unreferenced by the router — if it is ever built as a page it needs its own audit).
- No prices, addresses, phone numbers or business facts were changed. No files in the repo were
  modified by the audit itself (this file is the only new file).

--- END OF AUDIT ---
