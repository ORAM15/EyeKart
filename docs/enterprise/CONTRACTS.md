# EyeKart core integration contracts

Contracts in this branch extend the existing Fastify endpoints. Existing storefront route and product SKU identifiers remain stable.

| Route | Access | Contract |
| --- | --- | --- |
| `GET /api/health`, `GET /api/ready` | Public | `mode` is `demo` or `live`. Every response also has `X-EyeKart-Mode`. Display the mode before any demo checkout or clinical action. |
| `GET /api/products` | Public | Existing `{data,count}` response with optional `search`, `category`, `limit` (1–100), `offset`. `count` is the number of returned rows. An exact SKU match leads searchable results. `stock` is available (on hand less reservations). |
| `GET /api/products/:sku` | Public | Existing detail envelope. Active variants include `skuSuffix`, `colorHex`, and `priceDelta`. Archived products return 404. |
| `POST /api/checkout/quote` | Customer session | Supply owned `cartId` or `items: [{sku, variant, qty, lensConfig}]`. Optional `promotionCode`. Response `quote` includes `id`, `subtotal`, `discountAmount`, `deliveryFee`, `vat`, `total`, `currency`, and epoch-ms `expiresAt`. Subtotal is after discount. All amounts are in KES. |
| `POST /api/orders` | Customer session | Use `quoteId`, `deliveryAddress` and an `Idempotency-Key` header. Retry the same body with the same key after a transport error. Quote is consumed once in the order transaction. A 409 `QUOTE_EXPIRED`, `QUOTE_UNAVAILABLE`, or `PROMOTION_UNAVAILABLE` means refresh the quote. |
| `POST /api/payments/demo/initiate` and `POST /api/payments/demo/confirm` | Order owner, demo mode | Initiate with `orderId`. Confirm with `attemptId` and optional `outcome`. A simulator succeeds only via the backend endpoint and does not transmit a real prompt. Checkout UI should display an explicit “Simulate payment” action, without any M-PESA PIN entry. |
| `GET/POST /api/products/:sku/reviews` | Public read, signed-in verified buyer write | Read published feedback with the mode field. Submit `stars` and plain-text `body` for a completed paid order. New feedback is pending moderation. |
| `GET /api/site-content` | Public | Latest published plain text keyed by `storefront-notice`, `appointment-note` or `footer-note`. Render using text nodes. An omitted key is unpublished. |
| `/admin` | Staff sign-in | Same-origin shell. The APIs enforce role scope. The overview is available to administrators. |
| `GET /api/admin/overview?days=30` | Admin | Supports 7, 30 and 90 local calendar days in Africa/Nairobi. Gross payments sum successful simulated attempts in demo and live-tagged attempts in live. Refunds are outside this metric. Orders count placement dates. Appointments cover the next seven days. Stock alerts use 5 or fewer available units. |
| `POST /api/admin/products` | Admin | Creates an unpublished frame. Provide SKU, name, brand, shape, material, dimensions and `basePrice`. Existing PATCH publishes or edits it. Inventory changes use `POST /api/admin/inventory/adjust`. |
| `GET /api/admin/products/:sku/variants`, `PUT /api/admin/products/:sku/variants/:suffix` | Admin | List or save variants. PUT takes `name`, `colorHex`, `priceDelta`, and `active`. Variant inventory remains pooled at parent SKU level. |
| `GET /api/admin/appointment-options`, `POST /api/admin/appointment-slots` | Admin | Load active clinics and optometrists. POST with `clinicId`, `practitionerId`, ISO `startsAt`, and `minutes`. The server rejects clinic or practitioner overlaps with 409. |
| `GET /api/admin/promotions`, `PUT /api/admin/promotions/:code` | Admin | Code is immutable. PUT requires `label`, `percent`, `maxRedemptions`, ISO `expiresAt`, and `active`. One discount per quote. Redemptions are counted at order creation. |
| `GET /api/admin/site-content`, `PUT /api/admin/site-content/:key` | Admin | Plain text `title`, `body`, `published`, and optimistic `expectedRevision`. Every save creates a revision. |
| `GET/POST /api/optometrist/examination-reports/:id` | Assigned optometrist, demo only | ID is a seeded demo appointment UUID. POST appends `status`, `findings`, and `followUp` using `expectedRevision`. Finalization requires a completed appointment. The UI makes saved reports printable and visibly synthetic. |
| `GET /api/admin/notifications/outbox`, `POST /api/admin/notifications/outbox/process` | Admin | Pending, processing, completed, and failed counts. POST drains a bounded due batch. Neither demo nor live-default mode sends external notifications. |

Staff identity uses the existing HttpOnly session cookie. Browser writes must come from the same origin or configured CORS allowlist. Treat 401 as signed out and 403 as insufficient access. Validation and business errors include an application code and request ID.

## Muse handoff

Keep current storefront and VTO file ownership. The repository still contains a local-only payment flow in `assets/js/mpesa-service.js`. Wire the storefront to the quote, order, and simulator APIs above and test the resulting order in the owner queue. The public CMS copy, reviews, promotion code input, global mode indicator and revised fulfillment labels need storefront consumers. Use the current storefront dark palette as the common starting point (`#05070d`, `#0b1220`, `#8fa3ff`), with independently tested contrast in each workspace. No Muse branch or PR was available to integrate when this branch was prepared.

## Provider activation

- **Database**. Keep isolated demo and test databases on loopback. For an approved managed deployment, configure a separate live database with `DB_SSL=true`, strict certificate verification and private secrets. Review the migration on a verified backup copy. Run `npm run db:migrate` explicitly before switching application code. Migrations are forward-only, checksummed, and transactional. Take a snapshot before change and restore to a separate database for rollback validation.
- **Payments**. Demo mode requires `MPESA_ENVIRONMENT=DISABLED`. The simulated rail is available in demo. For an owner-approved staging activation, provision a separate Daraja sandbox merchant context and HTTPS callback, then verify reconciliation in that isolated environment. Verify amount, receipt and merchant identity with authoritative provider evidence before enabling live settlement. This branch did not validate Daraja.
- **Notifications, delivery and tax**. The demo captures internal notifications and staff record simulated deliveries. Notifications are disabled in live mode until a provider is explicitly implemented and approved. Delivery is manually managed. An approved sender, opt-in policies, an authorized courier and accountant review are separate activation steps.
- **Clinical**. Demonstration reports require the assigned synthetic practitioner. Clinical policy review, MFA, private storage validation, retention and the Kenya data-transfer assessment precede any real clinical data.

## Lens pricing

`GET /api/pricing/lens-options` returns KES prices in minor units, grouped by `type`, `index`, and `coating`. The configuration keys are the values accepted in an order quote. Existing compatibility rules still validate combinations before pricing. An available rate is snapshotted with the customer quote.

Administrators can change a rate in **Products → Lens prices** or use `PATCH /api/admin/lens-prices` with `{kind, option, priceMinor}`. Changes are audited and apply to new quotes. Migration 011 preserves the previous backend default rates as configurable starting values. Commercial sign-off is required for any live price list.

## Demo account recovery

`GET /api/auth/password-reset/status` returns `{enabled}`. The recovery forms appear only when the isolated demo has a private local mailbox configured. `POST /api/auth/password-reset/request` accepts `{email}` and returns the same HTTP 202 message for known and unknown accounts. Only synthetic `.test` accounts receive a code. `POST /api/auth/password-reset/confirm` accepts `{token, newPassword}`. A successful request changes the password, consumes the code and revokes all sessions. Enrolled staff keep their existing MFA requirement.

Migration 012 stores the hash and expiry of the random one-time code. The private demo mailbox receives the raw code, which expires after 30 minutes. No reset code is returned over HTTP. Live recovery needs an approved delivery provider and remains disabled.

## Clinical intake availability and staff invitations

`GET /api/prescriptions/intake-status` returns `{enabled, uploadsEnabled}`. The lens configurator hides clinical input and offers non-prescription lenses when intake is unavailable. Demo storage can be local or disabled. Live intake defaults off. `LIVE_CLINICAL_INTAKE_ENABLED=true` requires configured private S3-compatible storage and owner-approved clinical and privacy controls. A disabled write returns HTTP 503 with `CLINICAL_INTAKE_DISABLED`; unavailable document storage returns `STORAGE_PROVIDER_DISABLED`.

The owner can check `GET /api/admin/staff/invitations/status` for `{enabled, roles}` and create an invitation with `POST /api/admin/staff/invitations` and `{email, fullName, role}`. The demo permits `STAFF`, `STORE_STAFF`, `LAB_TECH`, and `OPTOMETRIST` for synthetic `.test` addresses. The private demo mailbox is the delivery channel. The invitee sets a password through the reset confirmation flow, and any enrolled MFA requirement remains in effect. Public and live invitations are disabled.
