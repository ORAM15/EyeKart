/**
 * EyeKart Production API Adapter (Phase 6.1 Foundation)
 * Provides a non-blocking asynchronous bridge between the existing EyeKart client runtime
 * and the production Fastify / PostgreSQL backend.
 * Conforms strictly to Rule 15: preserves local/demo functionality if the backend is unavailable.
 */
(function (global) {
  'use strict';

  /**
   * Dynamically resolves the API base URL.
   * Priority:
   * 1. Explicit window.EYEKART_CONFIG.API_BASE or window.__EYEKART_API_BASE__
   * 2. Local development fallback: if window.location is localhost or 127.0.0.1 on port 3000, use port 3001
   * 3. Same-origin / production fallback: relative path '' (e.g. /api/...)
   */
  function resolveDefaultApiBase(win) {
    const targetWin = win || (typeof window !== 'undefined' ? window : null);
    if (!targetWin) {
      return '';
    }

    if (targetWin.EYEKART_CONFIG && typeof targetWin.EYEKART_CONFIG.API_BASE === 'string') {
      return targetWin.EYEKART_CONFIG.API_BASE;
    }

    if (typeof targetWin.__EYEKART_API_BASE__ === 'string') {
      return targetWin.__EYEKART_API_BASE__;
    }

    if (targetWin.location) {
      const hostname = targetWin.location.hostname;
      const port = targetWin.location.port;

      // Local development workflow: Python serve.py serves frontend on 3000, Fastify serves backend on 3001
      if ((hostname === 'localhost' || hostname === '127.0.0.1') && port === '3000') {
        const protocol = targetWin.location.protocol || 'http:';
        return `${protocol}//${hostname}:3001`;
      }

      // Production / Staging / Same-origin reverse proxy:
      // Return empty string to allow standard relative API requests (e.g. /api/health)
      return '';
    }

    return '';
  }

  class EyeKartApiAdapter {
    // QA6 — fulfillment model labels, verbatim from the backend
    // fulfillment service (server/src/services/fulfillmentService.js
    // STAGE_METADATA on enterprise/core, DRAFT PR #39). The storefront
    // shows these titles for backend orders; it never invents its own
    // fulfillment labels. (The local 10-stage order-tracking copy on the
    // tracking page is a different, older model — reconciling it with
    // these labels is a follow-up, recorded in TASKS.md QA6a.)
    static FULFILLMENT_STAGES = {
      PENDING: { number: 1, title: 'Order Confirmed — Awaiting Fulfillment Clearance' },
      ELIGIBLE: { number: 2, title: 'Fulfillment Cleared — Queued for Workshop Allocation' },
      PROCESSING: { number: 3, title: 'CNC German Diamond Bevel Surfacing Queued' },
      PRODUCTION: { number: 4, title: 'Anti-Reflective & Hydrophobic Vacuum Coating in Progress' },
      QUALITY_CHECK: { number: 6, title: 'Clinical Diopter & Axis QA Inspection' },
      PACKED: { number: 8, title: 'Luxury Atelier Casing & Wax Seal Packaged' },
      DISPATCHED: { number: 9, title: 'Handed over for delivery' },
      DELIVERED: { number: 10, title: 'Delivery recorded' },
      COMPLETED: { number: 10, title: 'Order Completed & Archival Record Stored' },
      CANCELLED: { number: 0, title: 'Fulfillment Cancelled' }
    };

    static fulfillmentStageLabel(state) {
      var s = EyeKartApiAdapter.FULFILLMENT_STAGES[state];
      return s ? s.title : null;
    }

    // QA6 — the 409 codes that mean "refresh the quote" (CONTRACTS.md:
    // POST /api/orders). The consumer re-quotes and says so honestly.
    static isQuoteConflict(res) {
      return !!res && res.status === 409 && !!res.data &&
        (res.data.code === 'QUOTE_EXPIRED' ||
         res.data.code === 'QUOTE_UNAVAILABLE' ||
         res.data.code === 'PROMOTION_UNAVAILABLE');
    }

    constructor(baseUrl) {
      this.baseUrl = typeof baseUrl === 'string' ? baseUrl : resolveDefaultApiBase();
      this.isConnected = false;
      // No in-memory bearer token is kept here: authentication travels ONLY
      // in the HttpOnly `eyekart_session` cookie (sent via
      // credentials: 'include'). The server no longer returns the raw
      // session token in login/register JSON, so there is nothing to store —
      // keeping a JS-readable copy would defeat the HttpOnly flag.
    }

    /**
     * QA6 guard seam. QA1/QA2 are the single source of the offline rule —
     * the adapter never re-implements the connectivity check, it only
     * calls the guard. Returns null when the call may proceed, or an
     * OFFLINE result (no fetch is made) when the guard refused. When the
     * guard global is absent (its script failed to load), the call
     * proceeds — the fetch then fails honestly as BACKEND_UNAVAILABLE.
     */
    _guarded(kind) {
      var guard = kind === 'appointment' ? global.EyeKartAppointmentGuard : global.EyeKartCheckoutGuard;
      if (typeof guard === 'function') {
        var allowed = false;
        try { allowed = guard(); } catch (e) { allowed = false; }
        if (!allowed) {
          return {
            ok: false,
            status: 0,
            error: 'OFFLINE',
            message: kind === 'appointment'
              ? "You're offline — your eye-test request was not saved."
              : "You're offline — checkout needs a connection. No order was created."
          };
        }
      }
      return null;
    }

    /**
     * Private fetch helper with credentials (HttpOnly session cookie).
     * No Authorization header is sent: the cookie is the only credential.
     */
    async _fetch(endpoint, options = {}) {
      const url = `${this.baseUrl}${endpoint}`;
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      };

      try {
        const res = await fetch(url, {
          ...options,
          headers,
          credentials: 'include' // Sends HTTP-only cookies
        });

        const data = await res.json().catch(() => ({}));
        // QA6: surface the X-EyeKart-Mode response header (CONTRACTS.md:
        // every response carries it; the mode indicator reads it). The
        // body also carries mode on /api/health and /api/ready — the
        // header wins when both are present.
        var mode = null;
        try { mode = res.headers && typeof res.headers.get === 'function' ? res.headers.get('X-EyeKart-Mode') : null; } catch (e) { mode = null; }
        return {
          ok: res.ok,
          status: res.status,
          data,
          mode: mode || (data && data.mode) || null
        };
      } catch (networkErr) {
        return {
          ok: false,
          status: 0,
          error: 'BACKEND_UNAVAILABLE',
          message: networkErr.message
        };
      }
    }

    /**
     * Health check verifying backend status
     */
    async checkHealth() {
      const res = await this._fetch('/api/health', { method: 'GET' });
      this.isConnected = res.ok && res.data && res.data.status === 'ok';
      return res;
    }

    /**
     * QA6 — readiness probe (CONTRACTS.md: GET /api/ready, public).
     * Returns the raw result; `mode` is 'demo' or 'live', taken from the
     * X-EyeKart-Mode header (or the body when the header is absent).
     * The global mode indicator reads this before any demo checkout or
     * clinical action.
     */
    async getReady() {
      const res = await this._fetch('/api/ready', { method: 'GET' });
      this.isConnected = res.ok;
      return res;
    }

    /**
     * QA6 — public site content (CONTRACTS.md: GET /api/site-content).
     * The backend returns { data: [{ content_key, title, body,
     * published }] }; this normalizes it to a keyed map
     * { 'storefront-notice': '...', 'appointment-note': '...',
     * 'footer-note': '...' } on `res.siteContent`. An omitted key is
     * unpublished — it is simply absent from the map and the consumer
     * renders nothing for it. A keyed-object shape is tolerated too.
     */
    async getSiteContent() {
      const res = await this._fetch('/api/site-content', { method: 'GET' });
      if (res.ok && res.data) {
        var map = {};
        var rows = Array.isArray(res.data.data) ? res.data.data : (Array.isArray(res.data) ? res.data : null);
        if (rows) {
          rows.forEach(function (row) {
            if (row && row.content_key && typeof row.body === 'string') map[row.content_key] = row.body;
          });
        } else if (res.data.data && typeof res.data.data === 'object') {
          Object.keys(res.data.data).forEach(function (k) {
            var v = res.data.data[k];
            map[k] = typeof v === 'string' ? v : (v && typeof v.body === 'string' ? v.body : '');
          });
        }
        res.siteContent = map;
      }
      return res;
    }

    /**
     * QA6 — published reviews for a frame (CONTRACTS.md:
     * GET /api/products/:sku/reviews, public read). Returns the raw
     * result; `res.data` is { mode, reviews: [{ id, stars, body,
     * created_at }] }.
     */
    async getProductReviews(sku) {
      return this._fetch(`/api/products/${encodeURIComponent(sku)}/reviews`, { method: 'GET' });
    }

    /**
     * QA6 — submit a review (CONTRACTS.md: POST
     * /api/products/:sku/reviews, signed-in verified buyer only).
     * Body is { stars, body } — plain text, 1–1000 chars. The server
     * links the review to the buyer's latest completed paid order for
     * the SKU and returns 201 with { review: { id, sku, stars,
     * status } }; new feedback is pending moderation. Without a
     * completed paid order the server returns 403
     * REVIEW_PURCHASE_REQUIRED.
     */
    async submitProductReview(sku, stars, body) {
      var n = Number(stars);
      if (!Number.isInteger(n) || n < 1 || n > 5) {
        return { ok: false, status: 0, error: 'INVALID_REVIEW', message: 'Stars must be a whole number from 1 to 5.' };
      }
      var text = typeof body === 'string' ? body.trim() : '';
      if (!text) {
        return { ok: false, status: 0, error: 'INVALID_REVIEW', message: 'Write a few words about the frame first.' };
      }
      return this._fetch(`/api/products/${encodeURIComponent(sku)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ stars: n, body: text.slice(0, 1000) })
      });
    }

    /**
     * QA7 — fetch canonical authoritative catalog products
     * (CONTRACTS.md: GET /api/products, public). Optional params,
     * forwarded as the contract's query string: `search` (an exact
     * SKU match leads the results), `category`, `limit` (1-100),
     * `offset`. The server validates the ranges (limit 1-100,
     * offset 0-100000) and 400s out-of-range values — this method
     * passes the caller's values through unchanged and lets the
     * server decide, so the client never invents its own clamping.
     * Returns the RAW _fetch result (like getProductReviews /
     * getOrders): `res.data` is { success, count, data } and `count`
     * is the number of returned rows. Returning the raw result (not
     * just the array) matters because the consumer must tell a 404 /
     * empty page apart from BACKEND_UNAVAILABLE — the pre-QA7 shape
     * returned null for both. Callers read res.data.data / res.data.count.
     */
    async getProducts(params = {}) {
      var q = new URLSearchParams();
      if (params && typeof params.search === 'string' && params.search !== '') q.set('search', params.search);
      if (params && typeof params.category === 'string' && params.category !== '') q.set('category', params.category);
      if (params && params.limit !== undefined && params.limit !== null) q.set('limit', String(params.limit));
      if (params && params.offset !== undefined && params.offset !== null) q.set('offset', String(params.offset));
      var qs = q.toString();
      return this._fetch('/api/products' + (qs ? '?' + qs : ''), { method: 'GET' });
    }

    /**
     * QA7 — fetch canonical product by SKU (CONTRACTS.md:
     * GET /api/products/:sku, public). Active variants include
     * `skuSuffix`, `colorHex` and `priceDelta`; archived products
     * return 404 (PRODUCT_NOT_FOUND). Returns the RAW _fetch result
     * (see getProducts): `res.data` is { success, data } on success;
     * on a 404 `res.ok` is false with `res.status` 404, and on a
     * dead backend `res.status` is 0 with error
     * BACKEND_UNAVAILABLE — the consumer treats those differently
     * (honest not-found vs local fallback).
     */
    async getProductBySku(sku) {
      return this._fetch(`/api/products/${encodeURIComponent(sku)}`, { method: 'GET' });
    }

    /**
     * Fetch authoritative pricing quote for cart items
     * Client totalPrice is explicitly ignored by server.
     * QA6 audit: POST /api/pricing/quote is a real backend route
     * (server/src/routes/pricing.js on enterprise/core) — NOT a
     * contract divergence. Guarded: no quote while offline (QA1).
     */
    async calculateAuthoritativeQuote(items) {
      const refused = this._guarded('checkout');
      if (refused) return refused;
      const res = await this._fetch('/api/pricing/quote', {
        method: 'POST',
        body: JSON.stringify({ items })
      });
      return res;
    }

    /**
     * Authenticate customer credentials.
     * The session is established by the HttpOnly cookie the server sets;
     * no token is returned or stored client-side.
     */
    async login(email, password) {
      return this._fetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
    }

    /**
     * Register new customer account.
     * The session is established by the HttpOnly cookie the server sets;
     * no token is returned or stored client-side.
     */
    async register(email, password, fullName, phone) {
      return this._fetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, fullName, phone })
      });
    }

    /**
     * Invalidate session and logout
     */
    async logout() {
      return this._fetch('/api/auth/logout', { method: 'POST' });
    }

    /**
     * Fetch current authenticated user profile
     */
    async getCurrentUser() {
      const res = await this._fetch('/api/me', { method: 'GET' });
      if (res.ok && res.data && res.data.user) {
        return res.data.user;
      }
      return null;
    }

    // ==========================================
    // QA6: Addresses + password (F05 gaps, closed)
    // ==========================================
    // The backend has NO addresses collection endpoint and NO
    // signed-out forgot-password endpoint in CONTRACTS.md (verified
    // against origin/enterprise/core server/src). What it DOES have:
    // a single default shipping address on the user profile
    // (users.default_shipping_address, read via GET /api/me and written
    // via PATCH /api/me) and a signed-in change-password endpoint
    // (POST /api/auth/change-password). These methods use exactly
    // those real endpoints — no endpoint is invented. The F05
    // Addresses tab keeps its local multi-address list until Codex
    // publishes a collection endpoint; the default address is the
    // backend seam. The signed-out recovery flow has no backend seam
    // yet — requestPasswordReset() says so honestly instead of
    // POSTing to an endpoint that does not exist (see TASKS.md QA6).

    /**
     * QA6 — list saved addresses. Backend model: one default shipping
     * address on the profile. Returns [{ id: 'default', address,
     * isDefault: true }] when one is saved, [] when none is saved or
     * the backend cannot be reached.
     */
    async getAddresses() {
      var user = await this.getCurrentUser();
      if (user && user.defaultShippingAddress) {
        return [{ id: 'default', address: user.defaultShippingAddress, isDefault: true }];
      }
      return [];
    }

    /**
     * QA6 — save the default shipping address (PATCH /api/me
     * { defaultShippingAddress }). Returns the raw result.
     */
    async setDefaultShippingAddress(address) {
      return this._fetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ defaultShippingAddress: address })
      });
    }

    /**
     * QA6 — update the signed-in profile (PATCH /api/me). Pass only
     * the fields to change (fullName, phone, defaultShippingAddress).
     */
    async updateProfile(profile = {}) {
      return this._fetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(profile)
      });
    }

    /**
     * QA6 — change the signed-in user's password (POST
     * /api/auth/change-password { currentPassword, newPassword }).
     * The current session survives; every other session is revoked
     * by the server.
     */
    async changePassword(currentPassword, newPassword) {
      return this._fetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
    }

    /**
     * QA6 — request a signed-out password reset. NO backend endpoint
     * for this exists in CONTRACTS.md (verified: the backend has only
     * the signed-in POST /api/auth/change-password), so this method
     * deliberately makes NO network call and returns NOT_IN_CONTRACT.
     * Callers must keep the honest F05 copy ("no reset email is sent")
     * until Codex publishes a forgot-password endpoint. This method
     * exists so the recovery flow has a seam to call — it never
     * pretends a reset email was sent.
     */
    async requestPasswordReset(email) {
      void email;
      return {
        ok: false,
        status: 0,
        error: 'NOT_IN_CONTRACT',
        message: 'Password reset by email is not available yet — the backend has no reset endpoint. Use change-password while signed in, or ask the clinic to reset it.'
      };
    }

    // ==========================================
    // Phase 6.2 Server-Authoritative Commerce
    // ==========================================

    /**
     * Fetch server-authoritative cart
     */
    async getCart() {
      return this._fetch('/api/cart', { method: 'GET' });
    }

    /**
     * Add item to server cart
     */
    async addToCart(sku, variant = 'Standard', qty = 1, lensConfig = null) {
      return this._fetch('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ sku, variant, qty, lensConfig })
      });
    }

    /**
     * Update cart item quantity
     */
    async updateCartItem(itemId, qty) {
      return this._fetch(`/api/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'PUT',
        body: JSON.stringify({ qty })
      });
    }

    /**
     * Remove item from cart
     */
    async removeCartItem(itemId) {
      return this._fetch(`/api/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE'
      });
    }

    /**
     * Clear all cart items
     */
    async clearCart() {
      return this._fetch('/api/cart', { method: 'DELETE' });
    }

    /**
     * Merge guest cart into customer cart
     */
    async mergeGuestCart(items) {
      return this._fetch('/api/cart/merge', {
        method: 'POST',
        body: JSON.stringify({ items })
      });
    }

    /**
     * Generate authoritative checkout quote (CONTRACTS.md:
     * POST /api/checkout/quote, customer session). Supply an owned
     * `cartId` or `items: [{ sku, variant, qty, lensConfig }]`, plus an
     * optional `promotionCode`. Response `quote` includes id, subtotal
     * (after discount), discountAmount, deliveryFee, vat, total,
     * currency and epoch-ms expiresAt (15-minute TTL). Guarded: no
     * quote while offline (QA1) — the guard is called first.
     */
    async getCheckoutQuote(params = {}) {
      const refused = this._guarded('checkout');
      if (refused) return refused;
      return this._fetch('/api/checkout/quote', {
        method: 'POST',
        body: JSON.stringify(params)
      });
    }

    /**
     * Create order from checkout quote (CONTRACTS.md: POST /api/orders,
     * customer session). Use `quoteId` + `deliveryAddress` and an
     * `Idempotency-Key` header. The quote is consumed once in the order
     * transaction; a 409 QUOTE_EXPIRED / QUOTE_UNAVAILABLE /
     * PROMOTION_UNAVAILABLE means refresh the quote (see
     * EyeKartApiAdapter.isQuoteConflict). Retry the same body with the
     * same key after a transport error — the used key is returned on
     * `res.idempotencyKey` so the caller can reuse it. When the caller
     * supplies no key, one is generated (crypto.randomUUID when
     * available). The key travels as a header only, never in the body.
     * Guarded: no order while offline (QA1).
     */
    async createOrder(orderData = {}) {
      const refused = this._guarded('checkout');
      if (refused) return refused;
      var key = orderData.idempotencyKey || newIdempotencyKey();
      var body = {};
      for (var k in orderData) {
        if (k !== 'idempotencyKey' && Object.prototype.hasOwnProperty.call(orderData, k)) body[k] = orderData[k];
      }
      var res = await this._fetch('/api/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify(body)
      });
      res.idempotencyKey = key;
      return res;
    }

    /**
     * List authenticated customer orders
     */
    async getOrders(params = {}) {
      const query = new URLSearchParams(params).toString();
      const endpoint = `/api/orders${query ? '?' + query : ''}`;
      return this._fetch(endpoint, { method: 'GET' });
    }

    /**
     * Get specific order by ID (with IDOR protection)
     */
    async getOrder(orderId) {
      return this._fetch(`/api/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
    }

    /**
     * Cancel order (with state machine verification)
     */
    async cancelOrder(orderId, reason = null) {
      return this._fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
    }

    /**
     * Initiate simulated demo STK push (CONTRACTS.md:
     * POST /api/payments/demo/initiate, order owner, demo mode only).
     * Initiate with `orderId`. The simulator succeeds only via the
     * backend endpoint and does not transmit a real prompt — the
     * checkout UI shows an explicit "Simulate payment" action, with
     * no M-PESA PIN entry. Guarded: no payment while offline (QA1).
     */
    async initiateDemoPayment(params = {}) {
      const refused = this._guarded('checkout');
      if (refused) return refused;
      const headers = {};
      if (params.idempotencyKey) {
        headers['Idempotency-Key'] = params.idempotencyKey;
      }
      return this._fetch('/api/payments/demo/initiate', {
        method: 'POST',
        headers,
        body: JSON.stringify(params)
      });
    }

    /**
     * QA6 — confirm a simulated demo payment (CONTRACTS.md:
     * POST /api/payments/demo/confirm, order owner, demo mode only).
     * Confirm with `attemptId` (or `checkoutRequestId`) and an optional
     * `outcome` ('SUCCESS' by default on the server; pass 'FAILED'
     * with `failureReason` to simulate a failed confirmation). Returns
     * { success, status, receiptNumber, alreadyProcessed, attempt }.
     * Guarded: no payment while offline (QA1).
     */
    async confirmDemoPayment(attemptIdOrParams = {}) {
      const refused = this._guarded('checkout');
      if (refused) return refused;
      const payload = typeof attemptIdOrParams === 'string'
        ? { attemptId: attemptIdOrParams }
        : (attemptIdOrParams || {});
      return this._fetch('/api/payments/demo/confirm', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    }

    /* ==========================================================================
     * Phase 6.3: Optical & Clinical Prescriptions / Review Methods
     * ========================================================================== */

    /**
     * List authenticated customer's prescriptions
     */
    async getPrescriptions() {
      return this._fetch('/api/prescriptions', { method: 'GET' });
    }

    /**
     * Get specific prescription details (with IDOR protection)
     */
    async getPrescription(prescriptionId) {
      return this._fetch(`/api/prescriptions/${encodeURIComponent(prescriptionId)}`, { method: 'GET' });
    }

    /**
     * Create a new prescription draft or auto-submitted record
     */
    async createPrescription(rxData = {}) {
      return this._fetch('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify(rxData)
      });
    }

    /**
     * Submit draft prescription to Optometrist Review Queue
     */
    async submitPrescription(prescriptionId) {
      return this._fetch(`/api/prescriptions/${encodeURIComponent(prescriptionId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({})
      });
    }

    /**
     * Respond to optometrist clarification (creates Revision N + 1)
     */
    async respondToClarification(prescriptionId, values, patientNote = null) {
      return this._fetch(`/api/prescriptions/${encodeURIComponent(prescriptionId)}/clarification`, {
        method: 'POST',
        body: JSON.stringify({ values, patientNote })
      });
    }

    /**
     * Fetch Optometrist Clinical Review Queue (Optometrist / Admin role required)
     */
    async getOptometristReviewQueue(params = {}) {
      const query = new URLSearchParams(params).toString();
      const endpoint = `/api/optometrist/prescriptions${query ? '?' + query : ''}`;
      return this._fetch(endpoint, { method: 'GET' });
    }

    /**
     * Approve prescription (Optometrist / Admin role required)
     */
    async approvePrescription(prescriptionId, notes = '') {
      return this._fetch(`/api/optometrist/prescriptions/${encodeURIComponent(prescriptionId)}/approve`, {
        method: 'POST',
        body: JSON.stringify({ notes })
      });
    }

    /**
     * Reject prescription (Optometrist / Admin role required)
     */
    async rejectPrescription(prescriptionId, reason = '') {
      return this._fetch(`/api/optometrist/prescriptions/${encodeURIComponent(prescriptionId)}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason, notes: reason })
      });
    }

    async uploadPrescriptionForReview(file, previouslyUploadedDocumentId = null, onDocumentStored = () => {}) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Reconnect to submit a prescription.');
      }
      const requireSuccess = result => {
        if (result.ok && result.data?.success) return result.data;
        if (result.status === 401) throw new Error('Sign in to your Spexlens account before submitting a prescription.');
        const error = result.data?.error;
        throw new Error(error?.message || (typeof error === 'string' && error) || 'Spexlens could not save the prescription. Try again.');
      };
      let documentId = previouslyUploadedDocumentId;
      if (!documentId) {
        if (!file || file.size > 10 * 1024 * 1024) throw new Error('Choose one prescription file under 10 MB.');
        const { intent } = requireSuccess(await this.createStorageUploadIntent({
          fileName: file.name, mimeType: file.type, fileSize: file.size
        }));
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
          reader.onerror = () => reject(new Error('The selected file could not be read.'));
          reader.readAsDataURL(file);
        });
        const { document } = requireSuccess(await this.confirmStorageUpload({
          uploadToken: intent.uploadToken, fileContentBase64: encoded
        }));
        documentId = document.id;
        onDocumentStored(documentId);
      }
      const { prescription } = requireSuccess(await this.createPrescription({
        documentId, prescriptionMode: 'UPLOAD', source: 'CUSTOMER_UPLOAD', autoSubmit: true
      }));
      if (prescription.status !== 'PENDING_OPTOMETRIST_REVIEW') {
        throw new Error('The prescription review request is not confirmed yet.');
      }
      return prescription;
    }

    /**
     * Request clinical clarification from customer (Optometrist / Admin role required)
     */
    async requestClarification(prescriptionId, notes = '') {
      return this._fetch(`/api/optometrist/prescriptions/${encodeURIComponent(prescriptionId)}/clarification`, {
        method: 'POST',
        body: JSON.stringify({ notes })
      });
    }

    /**
     * Check authoritative order fulfillment eligibility
     */
    async checkOrderFulfillmentEligibility(orderId) {
      return this._fetch(`/api/orders/${encodeURIComponent(orderId)}/fulfillment-eligibility`, {
        method: 'GET'
      });
    }

    /* ==========================================================================
     * Phase 6.4: Fulfillment, Inventory & Appointments Methods
     * ========================================================================== */

    /**
     * Get fulfillment details for an order
     */
    async getFulfillment(orderId) {
      return this._fetch(`/api/orders/${encodeURIComponent(orderId)}/fulfillment`, { method: 'GET' });
    }

    /**
     * Get tracking telemetry and event history for an order
     */
    async getOrderTracking(orderId) {
      return this._fetch(`/api/orders/${encodeURIComponent(orderId)}/tracking`, { method: 'GET' });
    }

    /**
     * Staff/Admin initialization of fulfillment
     */
    async createFulfillment(orderId, notes = '') {
      return this._fetch('/api/fulfillments', {
        method: 'POST',
        body: JSON.stringify({ orderId, notes })
      });
    }

    /**
     * Staff/Admin transition of fulfillment state
     */
    async transitionFulfillment(fulfillmentId, targetState, note = '') {
      return this._fetch(`/api/fulfillments/${encodeURIComponent(fulfillmentId)}/transition`, {
        method: 'POST',
        body: JSON.stringify({ targetState, note })
      });
    }

    /**
     * Query server-authoritative inventory metrics for a product SKU
     */
    async getInventory(sku) {
      return this._fetch(`/api/products/${encodeURIComponent(sku)}/inventory`, { method: 'GET' });
    }

    /**
     * Query available appointment slots
     */
    async getAppointmentAvailability(params = {}) {
      const query = new URLSearchParams(params).toString();
      const endpoint = `/api/appointments/availability${query ? '?' + query : ''}`;
      return this._fetch(endpoint, { method: 'GET' });
    }

    /**
     * Book appointment (CONTRACTS.md: POST /api/appointments).
     * Guarded FIRST by the QA2 appointment guard
     * (window.EyeKartAppointmentGuard): no booking while offline — the
     * guard refuses before any availability result is treated as a
     * booking and before anything is POSTed.
     */
    async bookAppointment(bookingData = {}) {
      const refused = this._guarded('appointment');
      if (refused) return refused;
      return this._fetch('/api/appointments', {
        method: 'POST',
        body: JSON.stringify(bookingData)
      });
    }

    /**
     * List authenticated customer's appointments
     */
    async getAppointments() {
      return this._fetch('/api/appointments', { method: 'GET' });
    }

    /**
     * Get specific appointment details (IDOR protected)
     */
    async getAppointment(appointmentId) {
      return this._fetch(`/api/appointments/${encodeURIComponent(appointmentId)}`, { method: 'GET' });
    }

    /**
     * Cancel an appointment and release its slot
     */
    async cancelAppointment(appointmentId, reason = '') {
      return this._fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
    }

    /**
     * Atomically reschedule an appointment to a new slot
     */
    async rescheduleAppointment(appointmentId, newSlotId) {
      return this._fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ newSlotId })
      });
    }

    /* ============================================================
     * PHASE 6.6 EXTERNAL INTEGRATIONS (SANDBOX / READINESS)
     * ============================================================ */

    /**
     * Initiate production-ready M-PESA Daraja STK Push
     */
    async initiateDarajaStkPush({ orderId, phone, amount, currency = 'KES', idempotencyKey = null } = {}) {
      return this._fetch('/api/payments/daraja/stkpush', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify({ orderId, phone, amount, currency })
      });
    }

    /**
     * Query status of an in-flight M-PESA Daraja STK Push
     */
    async queryDarajaPayment(checkoutRequestId) {
      return this._fetch('/api/payments/daraja/query', {
        method: 'POST',
        body: JSON.stringify({ checkoutRequestId })
      });
    }

    /**
     * Request a secure upload intent ticket for optical prescriptions/clinical files.
     * The response includes a single-use `uploadToken` plus the
     * server-generated `objectKey`; pass the token (not the objectKey)
     * to confirmStorageUpload — confirm validates the token and takes
     * the key, purpose, file name and MIME type from the stored intent.
     * The intent carries no presigned upload URL: send the file itself
     * as base64 to confirmStorageUpload.
     */
    async createStorageUploadIntent({ purpose = 'PRESCRIPTION', fileName, mimeType, fileSize } = {}) {
      return this._fetch('/api/storage/upload-intent', {
        method: 'POST',
        body: JSON.stringify({ purpose, fileName, mimeType, fileSize })
      });
    }

    /**
     * Confirm and record uploaded document.
     * Requires the single-use `uploadToken` returned by
     * createStorageUploadIntent; the server derives the object key,
     * purpose, file name and MIME type from that validated intent.
     */
    async confirmStorageUpload({ uploadToken, fileContentBase64 } = {}) {
      return this._fetch('/api/storage/confirm-upload', {
        method: 'POST',
        body: JSON.stringify({ uploadToken, fileContentBase64 })
      });
    }

    /**
     * Retrieve secure download ticket with IDOR validation
     */
    async getDocumentDownloadUrl(documentId) {
      return this._fetch(`/api/storage/documents/${encodeURIComponent(documentId)}/download`, {
        method: 'GET'
      });
    }

    /**
     * List customer's stored optical documents
     */
    async getStoredDocuments() {
      return this._fetch('/api/storage/documents', {
        method: 'GET'
      });
    }
  }

  // QA6: Idempotency-Key generator (CONTRACTS.md: retry the same body
  // with the same key after a transport error). crypto.randomUUID when
  // available, otherwise a timestamp + random hex fallback.
  function newIdempotencyKey() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) { /* fall through to the fallback below */ }
    return 'ek-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  }

  EyeKartApiAdapter.resolveDefaultApiBase = resolveDefaultApiBase;

  // Export globally as default instance
  const apiAdapterInstance = new EyeKartApiAdapter();
  apiAdapterInstance.EyeKartApiAdapter = EyeKartApiAdapter;
  apiAdapterInstance.resolveDefaultApiBase = resolveDefaultApiBase;

  global.EyeKartApiAdapter = apiAdapterInstance;
  global.EyeKartApiAdapterClass = EyeKartApiAdapter;

  // Attach to EyeKartStore if store is initialized
  if (global.EyeKartStore) {
    global.EyeKartStore.apiAdapter = global.EyeKartApiAdapter;
  }

  // QA6: load the backend consumers (mode indicator, site content,
  // reviews, backend checkout) after the adapter. Same dynamic-load
  // pattern the store uses for this file: no static script tag, so
  // the QA3 offline precache list is untouched, and the SW
  // runtime-caches the file under /assets/ after the first online
  // fetch. The consumers are online-only features and degrade to an
  // honest "backend unavailable" state when the fetch fails.
  if (typeof document !== 'undefined' && !document.querySelector('script[src*="eyekart-backend"]')) {
    var backendScript = document.createElement('script');
    backendScript.src = '/assets/js/eyekart-backend.js';
    backendScript.async = true;
    document.head.appendChild(backendScript);
  }

  // Node.js CommonJS compatibility for test suites
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      EyeKartApiAdapter,
      resolveDefaultApiBase
    };
  }
})(typeof window !== 'undefined' ? window : global);
