> Historical GO 07 notes only. The integrated candidate uses migration 014 and the [reduced Google contract](../google/LAUNCH.md). Do not integrate #123 or #131.

# GO 07 -> GO 04 Integration Handoff Contract

This document defines the exact integration seams between the GO 07 Enterprise Launch platform (`feature/go07-enterprise-launch-integration`) and the deferred GO 04 Google Business Ecosystem PR #123 (`origin/feature/go04-google-business-ecosystem`, commit `1523ba18`).

**Scope Rule:** GO 07 does **not** merge PR #123 OAuth flows or Google API clients. Instead, GO 07 preserves clean extension seams, documents every shared conflict file, and provides a read-only status endpoint (`GET /api/admin/google/integrations`) reporting all Google services as disabled by default.

---

## 1. Shared Conflict Files (Exact PR #123 Overlap List)

When rebasing/merging PR #123 onto `main` after GO 07 lands, resolve these 7 shared files using the reconciliation rules below:

| File | GO 07 State | PR #123 (GO 04) Addition to Reconcile | Conflict Resolution Rule |
| --- | --- | --- | --- |
| `server/src/app.js` | Serves `/`, `/index.html`, `/admin`, `/admin/`, `/admin/catalog.html`, pre-launch `noindex`, strict admin CSP, demo outbox sweep | Registers `googleRoutes` (`./routes/google`) and optionally extends `CONTENT_SECURITY_POLICY` for `https://accounts.google.com` (`script-src`, `connect-src`, `frame-src`) when GIS is enabled | Keep GO 07 security headers, `/admin` strict CSP (`ADMIN_STRICT_CSP` untouched), and pre-launch `noindex`; append `googleRoutes` registration and GIS CSP origin allowlist only on `CONTENT_SECURITY_POLICY` |
| `server/src/config/env.js` | Loads `.env` before `businessAuthority.js`, validates `EYEKART_MODE`, strict DB TLS, CORS, `RENDER_EXTERNAL_URL` | Reads `GOOGLE_*` / `GA4_*` flags via `server/src/config/google.js` | Keep GO 07 `env.js` validation and `businessAuthority.js` load order intact; keep GO 04 config isolated in `server/src/config/google.js` |
| `server/src/db/schema.js` | Versioned `MIGRATIONS` (`001`–`013`) under `pg_advisory_xact_lock` + checksum verification | Adds `google_integration_status` table and `users.{google_sub, google_email, google_linked_at}` + `uq_users_google_sub` | **Do NOT edit `001-bootstrap`!** Append a new versioned migration `014-go04-google-integration` to `MIGRATIONS` so existing checksums stay valid |
| `server/src/services/notification/notificationService.js` | Lease-based `processBatch` (`lease_until`, `lease_token`), `waitForOutbox()`, `config.isDemo` gate | Selects `GmailProvider` for `EMAIL` when `NOTIFICATION_PROVIDER=GMAIL` | Keep GO 07 lease/outbox concurrency & shutdown drain intact; plug `GmailProvider` into `getProviderForChannel(CHANNELS.EMAIL)` behind explicit `NOTIFICATION_PROVIDER=GMAIL` + recipient allowlist |
| `.env.example` | GO 05 brand vars, `EYEKART_MODE`, `STAFF_MFA_KEY`, `LIVE_CLINICAL_INTAKE_ENABLED`, and GO 04 disabled placeholder keys | Full `GOOGLE_*` and `GA4_*` template keys | Preserve all GO 07 vars; replace the reserved GO 04 placeholder block with the full documented GO 04 env block (all `=false` by default) |
| `assets/js/google-signin.js` | Not yet in GO 07 (new file from PR #123) | GIS Sign-In client calling `/api/auth/google/*` | Ensure GIS login obeys `HttpOnly` cookie session model (no raw token storage in `localStorage`) and respects Spexlens branding (`Spexlens`, `spexlens1@gmail.com`) |
| `admin/google-integrations.html` | Not yet in GO 07 (`assets/admin/admin.html` has read-only GO 04 status card calling `GET /api/admin/google/integrations`) | Standalone GO 04 admin status page | Either route `/admin/google-integrations.html` alongside `/admin/catalog.html` with `Cache-Control: no-store` + `noindex`, or wire its status actions into `assets/admin/admin.html` |

---

## 2. Durable GO 04 Outbox Event Contracts

GO 07 persists transactional events through `notifications` + `notification_outbox` (with 5-minute lease recovery via `lease_until` / `lease_token` and `idempotency_key` deduplication). When GO 04 activates Gmail/Workspace consumers, outbox events map cleanly to the canonical domain events below:

| Outbox / Domain Event | Current GO 07 Producer & Template | Required Payload Fields (Non-Sensitive Only) | Prohibited Fields (NEVER Emit) |
| --- | --- | --- | --- |
| `order.created` | `orderService.createOrderFromQuote` (`ORDER_CREATED`) | `event`, `orderId`, `orderNumber`, `currency` (`KES`), `total`, `createdAt`, `customerEmail` / `recipient` | Passwords, session tokens, prescription Rx values, clinical notes |
| `payment.confirmed` | `paymentService` / `webhookService` (`ORDER_PAID` / `PAYMENT_SUCCESS`) | `event`, `orderId`, `orderNumber`, `paymentAttemptId`, `provider` (`MPESA_DARAJA` \| `DEMO`), `receiptNumber`, `amount`, `currency`, `confirmedAt` | M-PESA passkeys, consumer secrets, raw webhook headers |
| `order.fulfilment_updated` | `fulfillmentService.createFulfillment` / `transitionFulfillment` (`FULFILLMENT_CREATED`, `ORDER_SHIPPED`, `ORDER_DELIVERED`) | `event`, `orderId`, `orderNumber`, `fulfillmentId`, `fromStatus`, `toStatus`, `trackingNumber`, `carrier`, `updatedAt` | Unconfirmed/fabricated rider personal phone numbers when unset |
| `order.cancelled` | `orderService.cancelOrder` / `updateOrderStatus` (`ORDER_CANCELLED`) | `event`, `orderId`, `orderNumber`, `reason`, `cancelledAt`, `refundPending` (boolean) | Internal staff MFA/auth metadata |
| `refund.recorded` | `orderService.cancelOrder` (`refundMetadata` audit + future admin refund action) | `event`, `orderId`, `orderNumber`, `refundStatus`, `refundAmount`, `currency`, `recordedAt` | Raw payment credentials, B2C API credentials |
| `account.recovery_requested` | `passwordResetService.requestPasswordReset` (audit `PASSWORD_RESET_REQUESTED`; gated to demo/verified email provider) | `event`, `userId`, `recipient`, `expiresAt`, `templateId` | **NEVER** log or export plaintext reset tokens or `token_hash` to external analytics/Drive; only pass the ephemeral reset link/code directly to the verified email transport |

---

## 3. Drive Allowlisted Order-Summary Export Shape

Consistent with `origin/feature/go04-google-business-ecosystem:server/src/services/google/driveExportService.js` (`ALLOWED_EXPORT_KINDS['invoice-export']` / `'admin-export'` -> `Spexlens/Orders & Invoices` or `Spexlens/Business Backups`), any order-summary export written to Google Drive by GO 04 MUST strictly follow this allowlisted shape:

```json
{
  "schemaVersion": "spexlens.order_summary.v1",
  "exportedAt": "2026-12-13T12:00:00.000Z",
  "mode": "live",
  "legalEntity": "EYE KART HEALTHCARE LIMITED",
  "tradingName": "Spexlens",
  "contentFlags": [],
  "orders": [
    {
      "orderNumber": "EK-ORD-...",
      "status": "PAID",
      "paymentStatus": "SUCCESS",
      "currency": "KES",
      "subtotal": 24800.00,
      "discountAmount": 0.00,
      "vat": 3420.69,
      "deliveryFee": 0.00,
      "total": 24800.00,
      "promotionCode": null,
      "itemCount": 1,
      "items": [
        {
          "sku": "EK-902",
          "name": "Kibera Minimalist Titanium",
          "variant": "Matte Obsidian Black",
          "qty": 1,
          "framePrice": 18500.00,
          "lensPrice": 6300.00,
          "totalPrice": 24800.00
        }
      ],
      "fulfillmentStatus": "ELIGIBLE",
      "trackingNumber": "EK-TRK-...",
      "createdAt": "2026-12-13T11:55:00.000Z"
    }
  ]
}
```

### Mandatory Exclusions (Enforced Before Export)
1. **No Secrets or Credentials:** Never include `password_hash`, `token_hash`, `encrypted_secret`, `STAFF_MFA_KEY`, `SESSION_SECRET`, `MPESA_*` secrets, or OAuth refresh tokens.
2. **No Clinical / Prescription / Biometric Data:** Never include `prescriptions`, `prescription_revisions`, `prescription_snapshot`, `demo_exam_reports`, sphere/cylinder/axis/PD measurements, `stored_documents` clinical uploads, or VTO face-scan landmarks.
3. **No Unmasked Personal Data Beyond Commercial Invoice Need:** Avoid customer street gate codes (`gate_protocol`) or personal staff auth details in bulk Drive backups.
4. **Private Visibility Only:** Exports are created private to the Spexlens business Google account (`spexlens1@gmail.com`) under the fixed `Spexlens/` folder hierarchy.
