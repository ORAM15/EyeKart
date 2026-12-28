<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/maintainers/visuals/wordmark-dark.svg">
    <img src="assets/images/spexlens-wordmark.svg" alt="Spexlens" width="270">
  </picture>
</p>

<h1 align="center">Spexlens — EyeKart</h1>
<p align="center"><strong>Digital eyewear discovery and optical commerce for Kenya</strong></p>
<p align="center">
  <a href="https://spexlens.com/"><strong>Explore the website</strong></a> ·
  <a href="#product-experience">Product experience</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#local-development">Develop locally</a>
</p>
<p align="center">
  <a href="https://github.com/ORAM15/EyeKart/actions/workflows/ci.yml"><img alt="GitHub CI" src="https://github.com/ORAM15/EyeKart/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE-SCOPE.md"><img alt="Project software: MIT, assets separately licensed" src="https://img.shields.io/badge/software-MIT-1f766e"></a>
</p>

<p align="center">
  <img src="assets/aurora/web/03-aurora-coast.webp" alt="Aurora over a dramatic ocean coastline, a still from the Spexlens cinematic opening" width="100%">
</p>
<p align="center"><sub>Aurora — actual cinematic opening artwork. <a href="docs/go02/ASSET-INVENTORY.md">Asset provenance</a> and separate media rights apply.</sub></p>

## What is Spexlens?

Spexlens is the consumer-facing eyewear platform developed for **EyeKart Healthcare Limited**, a Kenyan private limited company incorporated on 5 May 2022. This repository retains the original EyeKart engineering name.

It aims to help shoppers discover frames, visualize how eyewear looks, and understand lens options before visiting or purchasing. For the business, it brings the catalog, quote calculation, inventory, order lifecycle and operational tools into a unified application.

> **Current release: controlled public browsing.** The website offers visual product discovery and try-on; sample products and prices are illustrative. Production purchasing, clinical intake, actual Google delivery and analytics are not activated in the reviewed release. The evidence below describes the reviewed main baseline, not a continuous live health check or clinical certification.

## Product experience

<img src="docs/maintainers/visuals/experience.svg" alt="Illustrated flow: cinematic welcome to frame discovery, virtual try-on, lens options, and operations; public browsing versus gated commercial functionality" width="100%">

### 1 · Explore eyewear

The storefront brings together an optional Aurora film, responsive browsing, an editorial carousel, product detail and a separate 3D frame viewer. The intro can be skipped, and the website is designed to fall back to browsing when media cannot play.

<p align="center">
  <img src="assets/aurora/web/02-eyewear-discovery.webp" alt="Eyewear discovery still from the original Aurora opening" width="100%">
</p>

[Opening experience verification](docs/go02/VERIFICATION-REPORT.md) · [Historical storefront QA screenshot](docs/launch/evidence/home-1440.jpg) *(demo content, not verified commercial claims)*

### 2 · Try frames on virtually

<p align="center">
  <img src="docs/enterprise/go03-evidence/after-desktop.jpg" alt="Actual virtual try-on test interface showing a selected glasses model over a test portrait, with camera, photo and frame controls" width="100%">
</p>
<p align="center"><sub>Engineering evidence from GO 03. The image is a NASA public-domain test portrait via scikit-image, not a customer or endorsement. Fit is approximate.</sub></p>

- Choose a camera or a photo, select a frame and preview its shape and finish.
- MediaPipe face landmarks drive an on-device fitting transform and Three.js renderer.
- The worker path, fallback and camera cleanup are documented and regression-tested.

```mermaid
flowchart LR
    A["Camera or photo"] --> B["Face landmarks"]
    B --> C["Fit and pose"]
    M["Selected GLB frame"] --> C
    C --> D["Three.js overlay"]
    D --> E["Visual preview"]
    B -. "Worker failure" .-> F["Local fallback"]
    F --> C
```

[Technical VTO review and testing limits](docs/enterprise/GO03.md). This is a visual aid, not prescription measurement, medical advice or a guarantee of physical fit.

### 3 · Configure lenses and manage orders

The implemented commerce layer supports lens options, server-calculated quotes, carts, inventory reservations, an order lifecycle and fulfillment. The actual checkout/payment path remains gated in public browsing mode; its validation used isolated data and simulated providers.

### 4 · Operate the business

<p align="center">
  <img src="docs/launch/evidence/admin-stock.jpg" alt="Actual Spexlens Operations demo interface with product catalog, sample prices, stock, publication and editing controls" width="100%">
</p>
<p align="center"><sub>Historical admin QA capture using synthetic demo data. Access to operational tools is restricted to authorized staff.</sub></p>

The operations console covers products and variants, stock, orders, staff, reviews and site content. Database-backed sessions, role-based permissions, staff MFA and audit workflows support restricted administration.

[Enterprise test report](docs/enterprise/GO07-TEST-REPORT.md) · [Release operations](docs/launch/OPERATIONS.md)

## Architecture

<img src="docs/maintainers/visuals/architecture.svg" alt="System architecture showing browser storefront and on-device VTO, same-origin API, authorization, catalog and order services, authoritative PostgreSQL, and gated external integrations" width="100%">

The storefront and staff console share a same-origin Fastify backend. PostgreSQL is the authoritative commerce record. External providers are optional integration boundaries, not replacements for the database; camera/selected-photo fitting is handled in the browser.

```mermaid
sequenceDiagram
    actor C as Customer (demo)
    participant W as Storefront
    participant A as Fastify API
    participant P as PostgreSQL
    C->>W: Select frame and lenses
    W->>A: Request quote
    A->>P: Read catalog and pricing
    P-->>A: Validated product options
    A-->>W: Server-calculated quote
    Note over W,P: Transactional steps require enabled commerce
    W->>A: Submit authorized checkout
    A->>P: Persist order and reserve stock
    P-->>A: Committed transaction
    A-->>W: Order result
```

*Conceptual transaction flow, not a claim that live checkout or payments are enabled.*

[Detailed architecture](docs/enterprise/GO07-ARCHITECTURE.md) · [Google Gmail/Drive integration](docs/google/LAUNCH.md)

### Implementation and rollout

| Capability | Engineering state / rollout |
| --- | --- |
| Responsive storefront, Aurora, 3D frames | Public browsing preview · sample content |
| Virtual try-on | Public visual preview · browser-based fitting, not clinical measurement |
| Lens configurator and server-calculated quotes | Implemented and isolated-data tested · commercial ordering gated |
| Cart, inventory, orders and fulfillment | Implemented · simulated/local verification; live purchasing disabled |
| Administration, sessions, RBAC, MFA | Implemented and tested · authorized staff only |
| M-PESA, storage, Gmail and Drive | Provider boundaries implemented · production providers disabled/gated |
| Consent-controlled GTM / GA4 | Implemented · production measurement disabled in reviewed release |
| Corporate identity and indexing | Separate [GO 09 PR #139](https://github.com/ORAM15/EyeKart/pull/139) · excluded from this baseline |

Evidence: [reviewed baseline and limitations](docs/maintainers/BASELINE.md). No real payment settlement, fulfilled-order volumes, usage/adoption or medical accuracy is claimed.

### Technology stack

| Layer | Technologies |
| --- | --- |
| Storefront | HTML, CSS, JavaScript, Tailwind CSS 3.4, service worker |
| 3D & AR | Three.js, GLB, MediaPipe Tasks Vision / WASM |
| 3D island | React 18, TypeScript, Vite 6, ThreeUI |
| API | Node.js 22, Fastify 5, node-postgres |
| Persistence | PostgreSQL · CI tests versions 16 and 17 |
| Verification | Node.js test runner, PostgreSQL integration tests, optional Playwright |
| Hosting | Render + Neon PostgreSQL · custom domain managed separately |

## Local development

**Prerequisites:** Git, Node.js 22 with npm, local PostgreSQL 16/17, and a recent browser (camera optional).

```bash
git clone https://github.com/ORAM15/EyeKart.git
cd EyeKart
npm ci --ignore-scripts
npm ci --prefix server --ignore-scripts
```

Next, create a **dedicated empty local demo database** and configure an ignored local `.env` using [the detailed local setup](docs/maintainers/DEVELOPMENT.md). Use demo mode, local-only credentials, and disabled live providers.

```bash
npm run db:migrate
npm run db:seed
npm start
```

Open your configured loopback origin (e.g. `http://127.0.0.1:3001/`). Run `npm test` only with a **separate disposable local test database**. Integration tests may drop tables; production data and credentials must never be used for development or CI.

[Full local setup, environment names, tests and build commands](docs/maintainers/DEVELOPMENT.md) · [CI workflow](.github/workflows/ci.yml)

### Repository map

| Path | Responsibility |
| --- | --- |
| [Stitch/](Stitch/) | Storefront panels and visual flows |
| [assets/](assets/) | Shared frontend modules, styles, visuals, models, admin |
| [threeui-island/](threeui-island/) | React / ThreeUI source and build dependencies |
| [server/src/](server/src/) | API, services, configuration and database |
| [server/test/](server/test/) · [server/qa/](server/qa/) | Backend and staff workflow tests |
| [tests/](tests/) | Frontend, analytics and Google regression checks |
| [docs/](docs/) | Engineering evidence, decisions and release guides |
| [render.yaml](render.yaml) | Existing hosting reference (not a new deploy instruction) |

## Deployment and maintainership

Render hosts the web app and Neon hosts PostgreSQL. `/health` and `/ready` provide liveness and readiness checks. The [launch runbook](docs/launch/OPERATIONS.md) governs production operations. Merges and deployments are separate decisions; the checked-in Render reference disables automatic deployment.

**Oram Rajput** ([@ORAM15](https://github.com/ORAM15)) is the repository owner and primary maintainer, coordinating the engineering roadmap, review and release process for EyeKart Healthcare Limited.

| Work with the project | Read more |
| --- | --- |
| Report a non-sensitive issue or propose a change | [Issues](https://github.com/ORAM15/EyeKart/issues) · [Contribution guide](CONTRIBUTING.md) |
| Report a security concern privately | [Security policy](SECURITY.md) |
| Participate constructively | [Contributor code of conduct](CODE_OF_CONDUCT.md) |
| Understand implementation evidence | [Maintainer baseline](docs/maintainers/BASELINE.md) |
| Understand the software/asset split | [License scope](LICENSE-SCOPE.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) |

## License

The eligible original project software is released under the [MIT License](LICENSE), copyright (c) 2026 **EyeKart Healthcare Limited**. See [LICENSE-SCOPE.md](LICENSE-SCOPE.md) for what is included and excluded.

Company identity, trademarks, media, product assets, models, fonts, proprietary data and third-party material are **not automatically covered by the project MIT grant**. Their existing terms and rights remain applicable. See the [third-party attribution inventory](THIRD_PARTY_NOTICES.md).

<p align="center"><strong>Spexlens</strong> · Developed for EyeKart Healthcare Limited, Kenya<br>
<a href="https://spexlens.com/">spexlens.com</a></p>
