// Only included on the public preview. The server independently denies private routes.
(() => {
  'use strict';
  const message = document.createElement('aside');
  message.setAttribute('role', 'status');
  message.id = 'spexlens-preview';
  const label = 'Collection preview · Sample prices · Online orders closed';
  message.textContent = label;
  const ribbon = document.querySelector('header > .bg-graphite:first-child');
  if (ribbon) ribbon.replaceChildren(message);
  else document.body.appendChild(message);
  for (const field of document.querySelectorAll('footer input[type=email]')) {
    field.parentElement.replaceChildren();
  }
  for (const control of document.querySelectorAll('[data-ek-action="location"],[data-path="profile-portal"],[data-path="user-profile"],[data-path="cart"],[data-path="book-eye-test"],[data-path="upload-prescription"],[data-path="nairobi-clinics"],[data-path="wishlist"],[data-ek-action="buy-frame"],[data-ek-action="homebox"],[data-product-reviews],#ek-availability')) {
    control.style.setProperty('display','none','important');
  }
  // Never route to the old placeholder phone or clinic list.
  document.querySelectorAll('a[href^="tel:"]').forEach(link => link.remove());
  const alert = document.createElement('div');
  alert.setAttribute('role', 'status');
  alert.id = 'preview-status';
  document.body.appendChild(alert);
  let timer;
  function unavailable() {
    clearTimeout(timer);
    alert.textContent = 'Only browsing and virtual try-on are available during preview.';
    timer = setTimeout(() => { alert.textContent = ''; }, 4200);
  }
  document.addEventListener('click', event => {
    const control = event.target.closest('[data-path], [data-ek-action], a[href]');
    if (!control) return;
    const path = control.dataset.path || '';
    if (/^(cart|checkout|mobile-checkout|book-|account-|my-account|profile-portal|user-profile|wishlist|clinics-|nairobi-clinics|lens-customizer|upload-prescription|clinical-|corporate-|insurance-|order-|tax-|courier-|vto-calibration|privacy-policy|terms-conditions|warranty-protocol)/.test(path) ||
        ['buy-frame','book','homebox','configurator','join','location'].includes(control.dataset.ekAction) ||
        /eyekart_(customer_account_|clinic_appointment_|desktop_m_pesa_|precision_lens_)/.test(control.getAttribute('href') || '')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      unavailable();
    }
  }, true);
})();
