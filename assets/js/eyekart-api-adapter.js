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
        return {
          ok: res.ok,
          status: res.status,
          data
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
     * Fetch canonical authoritative catalog products
     */
    async getProducts() {
      const res = await this._fetch('/api/products', { method: 'GET' });
      if (res.ok && res.data && res.data.success) {
        return res.data.data;
      }
      return null;
    }

    /**
     * Fetch canonical product by SKU
     */
    async getProductBySku(sku) {
      const res = await this._fetch(`/api/products/${encodeURIComponent(sku)}`, { method: 'GET' });
      if (res.ok && res.data && res.data.success) {
        return res.data.data;
      }
      return null;
    }

    /**
     * Fetch authoritative pricing quote for cart items
     * Client totalPrice is explicitly ignored by server
     */
    async calculateAuthoritativeQuote(items) {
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
     * Generate authoritative checkout quote
     */
    async getCheckoutQuote(params = {}) {
      return this._fetch('/api/checkout/quote', {
        method: 'POST',
        body: JSON.stringify(params)
      });
    }

    /**
     * Create order from checkout quote
     */
    async createOrder(orderData = {}) {
      const headers = {};
      if (orderData.idempotencyKey) {
        headers['Idempotency-Key'] = orderData.idempotencyKey;
      }
      return this._fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify(orderData)
      });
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
     * Initiate simulated demo STK push
     */
    async initiateDemoPayment(params = {}) {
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

    async confirmDemoPayment(attemptId) {
      return this._fetch('/api/payments/demo/confirm', {
        method: 'POST',
        body: JSON.stringify({ attemptId })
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
     * Book appointment
     */
    async bookAppointment(bookingData = {}) {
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

    async uploadPrescriptionForReview(file, previouslyUploadedDocumentId = null, onDocumentStored = () => {}) {
      if (navigator.onLine === false) throw new Error('Reconnect to submit a prescription.');
      const requireSuccess = result => {
        if (result.ok && result.data?.success) return result.data;
        if (result.status === 401) throw new Error('Sign in to your EyeKart account before submitting a prescription.');
        const error = result.data?.error;
        throw new Error(error?.message || (typeof error === 'string' && error) || 'EyeKart could not save the prescription. Try again.');
      };
      let documentId = previouslyUploadedDocumentId;
      if (!documentId) {
        if (!file || file.size > 10 * 1024 * 1024) throw new Error('Choose one prescription file under 10 MB.');
        const { intent } = requireSuccess(await this.createStorageUploadIntent({
          fileName: file.name, mimeType: file.type, fileSize: file.size
        }));
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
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

  // Node.js CommonJS compatibility for test suites
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      EyeKartApiAdapter,
      resolveDefaultApiBase
    };
  }
})(typeof window !== 'undefined' ? window : global);
