(function () {
  'use strict';

  const section = document.querySelector('[data-product-reviews]');
  if (!section) return;
  const date = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' });
  let currentSku;
  let requestId = 0;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function field(label, input) {
    const wrapper = element('label', label, 'block');
    input.className = 'mt-1 block w-full rounded border p-2 bg-surface';
    input.required = true;
    wrapper.append(input);
    return wrapper;
  }

  function createReviewForm(path, status) {
    const form = element('form', '', 'max-w-xl space-y-3');
    const stars = element('select');
    stars.name = 'stars';
    for (let rating = 5; rating > 0; rating--) {
      const option = element('option', `${rating} of 5`);
      option.value = String(rating);
      stars.append(option);
    }
    const body = element('textarea');
    body.name = 'body';
    body.maxLength = 1000;
    body.rows = 3;
    const button = element('button', 'Submit review', 'rounded bg-primary px-4 py-2 text-on-primary');
    button.type = 'submit';
    form.append(field('Rating', stars), field('Review', body), button);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.disabled || !body.value.trim()) return;
      status.textContent = 'Submitting review…';
      button.disabled = true;
      try {
        const response = await fetch(path, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stars: Number(stars.value), body: body.value.trim() })
        });
        if (response.ok) {
          form.reset();
          status.textContent = 'Review submitted for approval.';
        } else if (response.status === 401) {
          const account = element('a', 'Sign in to review this frame', 'underline');
          account.href = '/Stitch/stitch_eyekart_optical_commerce_platform/eyekart_customer_account_orders_prescriptions_management/code.html';
          status.replaceChildren(account);
        } else {
          status.textContent = response.status === 403 ? 'A completed purchase is required to review this frame.' : 'The review could not be saved. Try again.';
        }
      } catch {
        status.textContent = 'Reconnect to Spexlens to submit your review.';
      } finally {
        button.disabled = false;
      }
    });
    return form;
  }

  async function render(sku) {
    if (sku === currentSku) return;
    currentSku = sku;
    const id = ++requestId;
    section.hidden = !sku;
    section.replaceChildren();
    if (!sku) return;
    section.className = 'mx-auto w-full max-w-7xl space-y-4 px-5 py-12';
    section.setAttribute('aria-labelledby', 'product-reviews-title');
    const title = element('h2', 'Customer reviews', 'text-2xl font-bold');
    title.id = 'product-reviews-title';
    const list = element('ul', '', 'space-y-4');
    const summary = element('p', 'Loading reviews…');
    const status = element('p');
    status.setAttribute('role', 'status');
    const path = '/api/products/' + encodeURIComponent(sku) + '/reviews';
    section.append(title, summary, list, createReviewForm(path, status), status);
    try {
      const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Reviews unavailable');
      const { reviews } = await response.json();
      if (id !== requestId) return;
      summary.textContent = reviews.length ? `${reviews.length} published ${reviews.length === 1 ? 'review' : 'reviews'}` : 'No published reviews for this frame yet.';
      for (const review of reviews) {
        const row = element('li', '', 'rounded border p-4');
        row.append(element('p', `${review.stars} of 5 · ${date.format(new Date(review.created_at))}`, 'font-bold'), element('p', review.body));
        list.append(row);
      }
    } catch {
      if (id === requestId) summary.textContent = 'Reviews are temporarily unavailable.';
    }
  }

  window.addEventListener('eyekart:verified-product', event => render(event.detail?.sku || null));
  render(section.dataset.sku || null);
})();
