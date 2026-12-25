# Third-party attribution and licensing boundaries

**Status: preliminary inventory, not a legal clearance or a new license grant.** Based on main at `b77b4dd22f5ca3b37cc42e6dacd4439da04872b4`, reviewed 25 December 2026. The repository's own intellectual-property ownership and permitted release scope remain to be confirmed. Do not interpret public GitHub hosting or a package manifest as a blanket permission to redistribute all content.

## Existing notices and dependencies

| Component | Verified evidence | Applicable recorded terms / follow-up |
| --- | --- | --- |
| Vendored Three.js runtime and associated loader | [Existing Three.js license](assets/vendor/THREE-LICENSE.txt), [VTO notes](docs/enterprise/GO03.md) | MIT; preserve upstream copyright and license. Check each separately distributed vendor script and its origin/version. |
| Vendored MediaPipe runtime | [Existing MediaPipe license](assets/vendor/mediapipe/LICENSE), [VTO notes](docs/enterprise/GO03.md) | Apache-2.0 recorded for runtime; preserve license/required notices; separately verify model, WASM package and redistribution terms. |
| Material Symbols Outlined | [Source record](assets/fonts/material-symbols/SOURCE.md), [license](assets/fonts/material-symbols/LICENSE) | Apache-2.0; Google copyright and existing source record. |
| npm packages | [Root lockfile](package-lock.json), [server lockfile](server/package-lock.json), [island lockfile](threeui-island/package-lock.json) | Recorded MIT, ISC, Apache-2.0, BSD variants, 0BSD, BlueOak-1.0.0, CC-BY-4.0. Lockfile labels are clues, not a substitute for distributed license files and notice verification. |
| ThreeUI / React / Three.js island | [Island manifest](threeui-island/package.json) and lockfile | Declared MIT for `@designcodeio/threeui`, React, React DOM and the island Three.js dependency; verify bundled notices, source and other dependencies. |
| caniuse-lite | Island lockfile | CC-BY-4.0 recorded. Check attribution, data provenance and whether distributed build output contains the material. |
| GO 03 test portrait | [VTO notes](docs/enterprise/GO03.md) | Notes identify a public-domain NASA image sourced via scikit-image. Preserve provenance; verify actual fixture and any attribution/usage constraints. |

Do not remove existing license headers, notices or attribution marks. Before distributing build output, generate a dependency inventory from exact lockfiles, inspect authoritative package license/NOTICE files and document how every applicable notice will travel with the distribution. The repository contains committed vendor assets and generated bundles, so a package-only inventory is insufficient.

## Materials requiring separate rights review

- Branding, marks, wordmarks, design templates, campaign and product images, photography and third-party imagery.
- Frame geometry, GLB models, textures, MediaPipe model weights and externally sourced design assets.
- Aurora Google Flow media: [asset inventory](docs/go02/ASSET-INVENTORY.md) records supplied masters, provenance and a retained visible attribution mark. Verify permitted commercial use and independent redistribution before any open-source release. Preserve original attribution and provenance.
- Fonts or remotely loaded assets beyond Material Symbols, and all other media embedded or served by the site.
- Synthetic versus proprietary catalog and business content, fixtures, screenshots, historical artifacts and documentation. Real customer/clinical data, production information and private company documents must never be included in a public reusable distribution.

## Ownership and release decision

No standalone root LICENSE was located in the reviewed baseline. Root and ThreeUI island manifests declare ISC; these declarations require reconciliation with actual copyright authorization. Do not replace them with MIT or claim an MIT project until the copyright holder(s) explicitly approve the scope.

Corporate ownership, contributor agreements and third-party rights are not established by repository administration. A safer potential route is a separate, sanitized reusable module with a clearly scoped license once the actual holder(s) and dependencies are confirmed. Maintain a file-level rights inventory and exclude unrelated business materials.

This document does not create a software license or alter any upstream terms. Retain applicable upstream licenses and notices in their original locations. See [README license status](README.md#maintainer-and-license-status).
