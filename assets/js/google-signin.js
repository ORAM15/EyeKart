/**
 * EyeKart GO 04 — Google Identity Services (GIS) sign-in button module.
 *
 * INACTIVE BY DEFAULT. This file is loaded by NO page yet: it only runs
 * when a page includes it AND the server reports Google Sign-In enabled
 * (GET /api/google/client-config). That keeps the storefront untouched
 * until the owner completes the GIS owner actions (OAuth client + origins)
 * and the login page wiring is approved.
 *
 * Flow (all server-verified — the browser never decides trust):
 *   1. Fetch /api/google/client-config. If disabled, do nothing (no GIS
 *      script is loaded, no button is rendered).
 *   2. Fetch a fresh server nonce (GET /api/auth/google/nonce).
 *   3. Load https://accounts.google.com/gsi/client, render the official
 *      Google button into the given container, and send the returned
 *      ID token + nonce to POST /api/auth/google.
 *   4. On success the server sets the HttpOnly session cookie; the caller
 *      then merges the guest bag via POST /api/cart/merge (same as after
 *      password login) and navigates to the account page.
 *   5. On failure show the server's message. Never fall back to a fake
 *      "signed in" state.
 *
 * Usage (from a login page, after owner approval):
 *   <div id="google-signin"></div>
 *   <script src="/assets/js/google-signin.js"></script>
 *   <script>window.EyekartGoogleSignIn.init({ containerId: 'google-signin' });</script>
 */
(function () {
  'use strict';

  var GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

  function loadGisScript() {
    return new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.id) return resolve();
      var existing = document.querySelector('script[src="' + GIS_SCRIPT_URL + '"]');
      if (existing) {
        existing.addEventListener('load', resolve);
        existing.addEventListener('error', function () { reject(new Error('Failed to load Google Identity Services.')); });
        return;
      }
      var script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Failed to load Google Identity Services.')); };
      document.head.appendChild(script);
    });
  }

  async function init(options) {
    var opts = options || {};
    var container = document.getElementById(opts.containerId || 'google-signin');
    if (!container) return { enabled: false, reason: 'container missing' };

    var configRes = await fetch('/api/google/client-config', { credentials: 'same-origin' });
    var config = await configRes.json().catch(function () { return {}; });
    if (!configRes.ok || !config.googleSignInEnabled || !config.clientId) {
      return { enabled: false, reason: 'Google Sign-In is not enabled yet.' };
    }

    var nonceRes = await fetch('/api/auth/google/nonce', { credentials: 'same-origin' });
    var nonceData = await nonceRes.json().catch(function () { return {}; });
    if (!nonceRes.ok || !nonceData.nonce) {
      container.textContent = 'Google Sign-In is unavailable right now. Please use email and password.';
      return { enabled: false, reason: 'nonce unavailable' };
    }

    await loadGisScript();
    var nonce = nonceData.nonce;

    window.google.accounts.id.initialize({
      client_id: config.clientId,
      nonce: nonce,
      callback: function (response) { handleCredential(response, nonce, opts); },
      auto_select: false,
      cancel_on_tap_outside: true
    });
    window.google.accounts.id.renderButton(container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'rectangular',
      logo_alignment: 'left'
    });
    return { enabled: true };
  }

  async function handleCredential(response, nonce, opts) {
    var statusTarget = document.getElementById(opts.statusId || 'google-signin-status');
    try {
      var res = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: response.credential, nonce: nonce })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.success) {
        throw new Error((data && data.error) || 'Google sign-in failed.');
      }
      if (typeof opts.onSuccess === 'function') return opts.onSuccess(data);
      window.location.href = opts.redirectTo || '/account';
    } catch (err) {
      if (statusTarget) statusTarget.textContent = err.message;
      if (typeof opts.onError === 'function') opts.onError(err);
    }
  }

  window.EyekartGoogleSignIn = { init: init };
})();
