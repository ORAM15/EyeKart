(function () {
  'use strict';

  if (document.documentElement.hasAttribute('data-spexlens-browse')) return;
  const slots = Array.from(document.querySelectorAll('[data-site-content]'), slot => ({
    element: slot,
    key: slot.dataset.siteContent,
    title: slot.querySelector('[data-content-title]'),
    body: slot.querySelector('[data-content-body]')
  }));
  const mode = document.querySelector('[data-storefront-mode]');
  if (!slots.length && !mode) return;

  let pending;
  async function refresh() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    for (const slot of slots) {
      slot.element.hidden = true;
      slot.title.textContent = '';
      slot.body.textContent = '';
    }
    if (!navigator.onLine) return;

    try {
      const response = await fetch('/api/site-content', {
        credentials: 'omit', cache: 'no-store', signal: controller.signal
      });
      if (!response.ok) return;
      if (mode && response.headers.get('X-EyeKart-Mode') === 'demo') {
        mode.textContent = 'Spexlens demo · Sample products and simulated checkout';
      }
      const { data } = await response.json();
      if (!Array.isArray(data) || controller.signal.aborted) return;
      for (const slot of slots) {
        const row = data.find(item => item?.content_key === slot.key && item.published === true);
        if (typeof row?.title !== 'string' || typeof row.body !== 'string') continue;
        slot.title.textContent = row.title;
        slot.body.textContent = row.body;
        slot.element.hidden = false;
      }
    } catch {
      // Optional copy stays hidden while the public content API is unavailable.
    }
  }

  window.addEventListener('online', refresh);
  window.addEventListener('offline', refresh);
  window.addEventListener('pageshow', event => {
    if (event.persisted) refresh();
  });
  refresh();
})();
