'use strict';

const byId = id => document.getElementById(id);
const view = byId('view');
const editor = byId('editor');
const currency = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 2 });
const dateTime = new Intl.DateTimeFormat('en-KE', {
  timeZone: 'Africa/Nairobi', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});
const width = 20;
const options = {};
let mode = 'live';
let currentUser;
let renderId = 0;
let toastTimer;
let lastFocusedElement = null;

function el(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) element.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child != null) element.append(child);
  }
  return element;
}

function icon(id) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  const use = document.createElementNS(namespace, 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#' + id);
  svg.append(use);
  return svg;
}

function button(label, handler, primary = false) {
  const element = el('button', { type: 'button', class: primary ? 'primary' : 'button' }, label);
  element.addEventListener('click', handler);
  return element;
}

function titleCase(text) {
  return String(text || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : dateTime.format(d);
}

function badge(status) {
  const good = ['SUCCESS', 'COMPLETED', 'ACTIVE', 'CONFIRMED', 'APPROVED', 'PUBLISHED', 'PAID', 'OK', 'READY', 'CONNECTED'];
  const warn = [
    'BOOKED', 'PAYMENT_PENDING', 'PENDING', 'PENDING_OPTOMETRIST_REVIEW', 'PROCESSING',
    'CLARIFICATION_REQUIRED', 'CREATED', 'DRAFT', 'ELIGIBLE', 'PRODUCTION',
    'QUALITY_CHECK', 'PACKED', 'DISPATCHED', 'AUTHORIZATION_REQUIRED', 'CONFIGURATION_INCOMPLETE'
  ];
  const bad = ['FAILED', 'CANCELLED', 'INACTIVE', 'REJECTED', 'NO_SHOW', 'EXPIRED', 'ERROR', 'UNAVAILABLE', 'CONNECTION_FAILED'];
  const upper = String(status || '').toUpperCase();
  const style = good.includes(upper) ? 'good' : warn.includes(upper) ? 'warn' : bad.includes(upper) ? 'bad' : '';
  return el('span', { class: 'badge ' + style }, titleCase(status || 'Unknown'));
}

function heading(title, subtitle, actions) {
  return el('div', { class: 'page-heading' }, el('div', {}, el('h1', {}, title), el('p', {}, subtitle)), actions);
}

function notify(text) {
  clearTimeout(toastTimer);
  const toast = byId('toast');
  toast.textContent = text;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

async function api(path, method = 'GET', data) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(data !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {})
  });
  let value = {};
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    value = await response.json().catch(() => ({}));
  }
  if (!response.ok) {
    const field = value.details?.[0]?.params?.missingProperty;
    const message = field ? `Required field: ${titleCase(field)}.` : (value.error?.message || value.error || value.message);
    throw Object.assign(new Error(message || 'The request could not be completed.'), {
      status: response.status,
      code: value.code,
      payload: value
    });
  }
  return value;
}

function rowsTable(labels, rows, empty, before, after) {
  const surface = el('section', { class: 'surface' }, before);
  if (rows.length) {
    const content = el('table', {},
      el('thead', {}, el('tr', {}, labels.map(label => el('th', { scope: 'col' }, label)))),
      el('tbody', {}, rows.map(cells => el('tr', {}, cells.map(cell => el('td', {}, cell))))));
    surface.append(el('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': labels[0] + ' table' }, content));
  } else {
    surface.append(el('p', { class: 'empty' }, empty));
  }
  if (after) surface.append(after);
  return surface;
}

function select(values, selected, label) {
  const element = el('select', { 'aria-label': label });
  for (const [value, text] of values) element.append(el('option', { value }, text));
  if (selected !== undefined && selected !== null) element.value = String(selected);
  return element;
}

function filters(state, placeholder, choices, extraSelects = []) {
  const form = el('form', { class: 'toolbar' });
  if (placeholder) {
    const field = el('input', { type: 'search', name: 'search', 'aria-label': placeholder, placeholder, maxlength: '100' });
    field.value = state.search || '';
    form.append(field);
  }
  if (choices) {
    const field = select(choices, state.status ?? choices[0][0], 'Status');
    field.name = 'status';
    form.append(field);
  }
  for (const extra of extraSelects) {
    const field = select(extra.choices, state[extra.name] ?? extra.choices[0][0], extra.label);
    field.name = extra.name;
    form.append(field);
  }
  form.append(el('button', { class: 'button', type: 'submit' }, 'Apply'));
  form.addEventListener('submit', event => {
    event.preventDefault();
    Object.assign(state, Object.fromEntries(new FormData(form)), { offset: 0 });
    render();
  });
  return form;
}

function pages(state, total) {
  const offset = state.offset || 0;
  const move = delta => { state.offset = Math.max(0, offset + delta); render(); };
  const prev = button('Previous', () => move(-width));
  const next = button('Next', () => move(width));
  prev.disabled = offset === 0;
  next.disabled = offset + width >= total;
  return el('div', { class: 'pager' }, total ? `${offset + 1}–${Math.min(offset + width, total)} of ${total}` : '0 records',
    el('div', { class: 'actions' }, prev, next));
}

function listQuery(state, extraKeys = []) {
  const params = new URLSearchParams({ limit: width, offset: state.offset || 0 });
  for (const key of ['search', 'status', ...extraKeys]) if (state[key]) params.set(key, state[key]);
  return params;
}

function nameWithNote(name, note) {
  return el('span', {}, el('strong', {}, name || '—'), el('small', {}, note || ''));
}

function metric(label, value, period) {
  return el('div', { class: 'metric surface' }, el('p', {}, label), el('strong', {}, value), el('p', {}, period));
}

function miniPanel(title, detail, items, empty, action) {
  return el('section', { class: 'surface' },
    el('div', { class: 'panel-head' }, el('div', {}, el('h2', {}, title), el('p', {}, detail)), action),
    items.length ? el('ul', { class: 'mini-list' }, items) : el('p', { class: 'empty' }, empty));
}

function inputField(key, label, value = '', config = {}) {
  const tag = config.kind || 'input';
  const attrs = { name: key, ...config };
  delete attrs.kind;
  const input = el(tag, attrs);
  input.value = value ?? '';
  return el('label', { class: tag === 'textarea' ? 'wide' : undefined }, label, input);
}

function getFocusableInside(container) {
  return [...container.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter(node => !node.closest('[hidden]'));
}

editor.addEventListener('keydown', event => {
  if (event.key !== 'Tab' || !editor.open) return;
  const focusable = getFocusableInside(editor);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

editor.addEventListener('close', () => {
  if (lastFocusedElement && typeof lastFocusedElement.focus === 'function' && document.contains(lastFocusedElement)) {
    lastFocusedElement.focus();
  }
  lastFocusedElement = null;
});

function openEditor(title, content, submit, submitLabel = 'Save changes') {
  if (!editor.open) {
    lastFocusedElement = document.activeElement;
  }
  editor.replaceChildren();
  const closeBtn = el('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close dialog' }, '×');
  closeBtn.addEventListener('click', () => editor.close());
  const form = el('form', {},
    el('header', {}, el('h2', { id: 'editor-title' }, title), closeBtn),
    content,
    el('p', { role: 'alert', class: 'form-error' }));
  const actions = el('div', { class: 'actions' }, button(submit ? 'Cancel' : 'Close', () => editor.close()));
  if (submit) {
    const save = el('button', { type: 'submit', class: 'primary' }, submitLabel);
    actions.append(save);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      save.disabled = true;
      form.querySelector('.form-error').textContent = '';
      try {
        await submit(new FormData(form));
        editor.close();
        notify('Changes saved.');
        await render();
      } catch (error) {
        form.querySelector('.form-error').textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });
  }
  form.append(actions);
  editor.append(form);
  editor.showModal();
  const focusTarget = getFocusableInside(editor).find(node => node !== closeBtn) || closeBtn;
  focusTarget?.focus();
}

async function overview(state) {
  const days = state.days || 30;
  const [data, notificationState] = await Promise.all([
    api('/api/admin/overview?days=' + days),
    api('/api/admin/notifications/outbox')
  ]);
  const range = select([[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']], days, 'Reporting period');
  range.addEventListener('change', () => { state.days = Number(range.value); render(); });

  const grossSettled = Number(data.payments ?? 0);
  const grossOrders = Number(data.grossOrdersTotal ?? data.payments ?? 0);
  const refundsAmount = Number(data.refundPendingTotal ?? data.refunds ?? 0);
  const netAmount = Number(data.netSettledPayments ?? Math.max(0, grossSettled - refundsAmount));
  const settledLabel = mode === 'demo' ? 'Simulated payments' : 'Settled payments';
  const refundsNote = `Cancelled paid orders · ${days}d`;

  const series = Array.isArray(data.series) ? data.series : [];
  const max = Math.max(1, ...series.map(row => Number(row.payments)));
  const compact = new Intl.NumberFormat('en-KE', { notation: 'compact', maximumFractionDigits: 1 });
  const scale = el('div', { class: 'chart-scale', 'aria-hidden': 'true' }, [1, 0.75, 0.5, 0.25, 0].map(value => el('span', {}, compact.format(value * max))));
  const chart = el('div', { class: 'chart-plot', 'aria-hidden': 'true' });
  const seriesLabel = series.filter(row => Number(row.payments) > 0).map(row => `${row.day}: ${currency.format(row.payments)}`).join('. ');
  for (const row of series) {
    const bar = el('div', { class: 'bar', title: `${row.day} · ${currency.format(row.payments)}` });
    bar.style.height = `${Number(row.payments) / max * 100}%`;
    chart.append(bar);
  }
  const trend = el('section', { class: 'surface' },
    el('div', { class: 'panel-head' }, el('div', {}, el('h2', {}, 'Payment activity'), el('p', {}, 'Successful payment attempts by day · KES · Africa/Nairobi'))),
    series.length
      ? [
          el('div', { class: 'chart', role: 'img', 'aria-label': seriesLabel || 'No successful payments in this period' }, scale, chart),
          el('div', { class: 'chart-dates' }, el('span', {}, series[0]?.day || ''), el('span', {}, series.at(-1)?.day || ''))
        ]
      : el('p', { class: 'empty' }, 'No payment series available for this period.'));

  const outbox = notificationState.outbox || {};
  return [
    heading('Overview', 'Sales and store activity · Africa/Nairobi day boundaries', range),
    el('div', { class: 'metrics' },
      metric(settledLabel, currency.format(grossSettled), `Last ${days} days · gross settled`),
      metric('Net settled', currency.format(netAmount), `Settled minus pending refunds (${days}d)`),
      metric('Pending refunds', currency.format(refundsAmount), refundsNote),
      metric('Gross orders total', currency.format(grossOrders), `Placed in ${days}d`),
      metric('Orders placed', String(data.orders ?? 0), `Last ${days} days`),
      metric('Appointments', String(data.appointments ?? 0), 'Next 7 days'),
      metric('Low stock', String(data.lowStockCount ?? 0), '5 available units or fewer')),
    el('div', { class: 'dashboard-grid' }, trend,
      el('div', {},
        miniPanel('Order status', `Last ${days} days`, (data.orderStates || []).map(row => el('li', {}, badge(row.status), el('strong', {}, row.total))), 'No orders in this period.'),
        el('div', { class: 'panel-gap' }),
        miniPanel('Stock alerts', 'Based on available inventory', (data.stockAlerts || []).map(row => el('li', {},
          nameWithNote(row.name, row.sku), el('strong', {}, row.available))), 'All published frames are above the alert threshold.'))),
    el('section', { class: 'surface delivery-panel' },
      el('div', { class: 'panel-head' },
        el('div', {}, el('h2', {}, 'Notification outbox'),
          el('p', {}, mode === 'demo' ? 'Delivery is simulated by TestNotificationProvider.' : 'Provider delivery status')),
        el('div', { class: 'actions' },
          button('View full log', () => { location.hash = '#notifications'; }),
          button('Process queued jobs', async event => {
            const btn = event.currentTarget;
            if (btn.disabled) return;
            btn.disabled = true;
            try {
              const result = await api('/api/admin/notifications/outbox/process', 'POST', {});
              notify(`${result.completed} of ${result.count} jobs completed.`);
              render();
            } catch (error) { notify(error.message); }
            finally { btn.disabled = false; }
          }))),
      el('ul', { class: 'mini-list' }, ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].map(status =>
        el('li', {}, titleCase(status), el('strong', {}, outbox[status] || 0)))))
  ];
}

function productEditor(record, categories) {
  const row = record || {};
  const form = el('div', { class: 'form-grid' },
    record ? null : inputField('sku', 'SKU', '', { required: '', maxlength: '64', pattern: '[A-Za-z0-9][A-Za-z0-9\\-]{1,63}' }),
    inputField('name', 'Frame name', row.name, { required: '', maxlength: '128' }),
    inputField('brand', 'Brand', row.brand || 'Spexlens Nairobi Atelier', { required: '', maxlength: '64' }),
    inputField('shape', 'Shape', row.shape, { required: '', maxlength: '32' }),
    inputField('material', 'Material', row.material, { required: '', maxlength: '255' }),
    inputField('dimensions', 'Dimensions', row.dimensions, { required: '', maxlength: '32' }),
    inputField('basePrice', 'Frame price (KES)', row.basePrice, { type: 'number', required: '', min: '0', step: '0.01' }),
    record ? inputField('compareAtPrice', 'Compare-at price (KES, optional)', row.compare_at_price ?? row.compareAtPrice ?? '', { type: 'number', min: '0', step: '0.01' }) : null);
  const category = select([['', 'Uncategorized'], ...categories.map(cat => [cat.id, cat.name])],
    row.category_id || '', 'Category');
  category.name = 'categoryId';
  form.append(el('label', {}, 'Category', category));
  if (record) {
    const gender = select([['unisex', 'Unisex'], ['men', 'Men'], ['women', 'Women'], ['kids', 'Kids']],
      (row.gender || 'unisex').toLowerCase(), 'Gender');
    gender.name = 'gender';
    const publication = select([['true', 'Published'], ['false', 'Draft / archived']], String(row.is_active), 'Publication');
    publication.name = 'isActive';
    form.append(el('label', {}, 'Gender', gender), el('label', {}, 'Publication', publication));
  }
  openEditor(record ? `Edit ${row.sku}` : 'New frame', form, async data => {
    const payload = { ...Object.fromEntries(data), basePrice: Number(data.get('basePrice')) };
    if (record) {
      payload.isActive = payload.isActive === 'true';
      payload.categoryId ||= null;
      payload.compareAtPrice = payload.compareAtPrice === '' ? null : Number(payload.compareAtPrice);
      await api('/api/admin/products/' + encodeURIComponent(row.sku), 'PATCH', payload);
    } else {
      await api('/api/admin/products', 'POST', payload);
    }
  }, record ? 'Save frame' : 'Create draft');
}

function inventoryEditor(row) {
  openEditor(`Adjust stock · ${row.sku}`, el('div', {},
    el('dl', { class: 'detail-list' },
      el('dt', {}, 'On hand'), el('dd', {}, String(row.stock)),
      el('dt', {}, 'Reserved'), el('dd', {}, String(row.reservedStock)),
      el('dt', {}, 'Available'), el('dd', {}, String(row.availableStock))),
    el('div', { class: 'form-grid' },
      inputField('newStock', 'New on-hand quantity', row.stock, { type: 'number', min: String(row.reservedStock), step: '1', required: '' }),
      inputField('reason', 'Adjustment reason', '', { kind: 'textarea', maxlength: '240', required: '' }))),
  data => api('/api/admin/inventory/adjust', 'POST', {
    sku: row.sku, newStock: Number(data.get('newStock')), reason: data.get('reason')
  }));
}

async function variantEditor(product) {
  const base = '/api/admin/products/' + encodeURIComponent(product.sku) + '/variants';
  try {
    const { data } = await api(base);
    const edit = row => {
      editor.close();
      const active = select([['true', 'Active'], ['false', 'Archived']], String(row?.is_active ?? true), 'Status');
      active.name = 'active';
      openEditor(row ? 'Edit variant ' + row.sku_suffix : 'New frame variant', el('div', { class: 'form-grid' },
        row ? null : inputField('suffix', 'SKU suffix (e.g. -BLK)', '', { required: '', maxlength: '16' }),
        inputField('name', 'Variant name', row?.name, { required: '', maxlength: '64' }),
        inputField('colorHex', 'Color', row?.color_hex || '#242736', { type: 'color', required: '' }),
        inputField('priceDelta', 'Price difference (KES)', row?.price_delta || '0', { type: 'number', min: '0', step: '0.01', required: '' }),
        el('label', {}, 'Status', active)),
      fields => {
        let suffix = row?.sku_suffix || fields.get('suffix').trim().toUpperCase();
        if (!row && suffix && !suffix.startsWith('-')) suffix = '-' + suffix;
        return api(base + '/' + encodeURIComponent(suffix), 'PUT', {
          name: fields.get('name'),
          colorHex: fields.get('colorHex'),
          priceDelta: Number(fields.get('priceDelta')),
          active: fields.get('active') === 'true'
        });
      });
    };
    openEditor(product.sku + ' variants', el('div', {},
      button('New variant', () => edit(), true),
      data.length
        ? el('ul', { class: 'mini-list' }, data.map(row => el('li', {},
            nameWithNote(row.name, `${row.sku_suffix} · ${currency.format(row.price_delta)}`),
            badge(row.is_active ? 'ACTIVE' : 'INACTIVE'), button('Edit', () => edit(row)))))
        : el('p', { class: 'empty' }, 'No variants configured for this frame.')));
  } catch (error) { notify(error.message); }
}

async function lensPriceEditor() {
  try {
    const { pricesMinor } = await api('/api/pricing/lens-options');
    const entries = Object.entries(pricesMinor).flatMap(([kind, values]) =>
      Object.entries(values).map(([option, priceMinor]) => ({ kind, option, priceMinor })));
    if (!entries.length) {
      notify('No lens pricing rows found in database.');
      return;
    }
    const choices = select(entries.map(({ kind, option }, index) =>
      [String(index), `${titleCase(kind)} · ${titleCase(option)} (${option})`]), '0', 'Lens option');
    choices.name = 'choice';
    const priceField = inputField('price', 'Price (KES)', entries[0]?.priceMinor / 100,
      { type: 'number', min: '0', max: '1000000', step: '0.01', required: '' });
    choices.addEventListener('change', () => {
      priceField.querySelector('input').value = entries[Number(choices.value)].priceMinor / 100;
    });
    openEditor('Lens prices', el('div', { class: 'form-grid' }, el('label', { class: 'wide' }, 'Lens option', choices), priceField),
      async fields => {
        const { kind, option } = entries[Number(fields.get('choice'))];
        await api('/api/admin/lens-prices', 'PATCH', {
          kind, option, priceMinor: Math.round(Number(fields.get('price')) * 100)
        });
      });
  } catch (error) { notify(error.message); }
}

function catalogImportModal() {
  const resultBox = el('div', { class: 'note-box', role: 'status', 'aria-live': 'polite' },
    'Validate or run the canonical 13-SKU catalog import (idempotent products & variants only; never seeds dev users or demo clinics).');
  const dryRunBtn = button('Run dry-run check', async () => {
    dryRunBtn.disabled = true;
    try {
      const res = await api('/api/admin/catalog/import', 'POST', { dryRun: true });
      resultBox.textContent = res.summary
        ? `Dry-run OK: ${res.summary.products || 0} products, ${res.summary.variants || 0} variants validated.`
        : (res.message || 'Catalog dry-run validated cleanly.');
    } catch (err) {
      resultBox.textContent = err.status === 404
        ? 'HTTP catalog import endpoint is disabled in this environment. Use CLI: node server/src/db/seedCatalog.js --dry-run (or open /admin/catalog.html for local JSON staging).'
        : err.message;
    } finally {
      dryRunBtn.disabled = false;
    }
  });
  const applyBtn = button('Apply catalog import', async () => {
    applyBtn.disabled = true;
    try {
      const res = await api('/api/admin/catalog/import', 'POST', { dryRun: false, confirm: true });
      notify('Catalog import completed.');
      resultBox.textContent = res.summary
        ? `Import complete: ${res.summary.products?.inserted ?? 0} inserted, ${res.summary.products?.updated ?? 0} updated products; ${res.summary.variants?.inserted ?? 0} inserted, ${res.summary.variants?.updated ?? 0} updated variants.`
        : (res.message || 'Catalog import applied.');
      await render();
    } catch (err) {
      resultBox.textContent = err.status === 404
        ? 'HTTP catalog import endpoint is disabled in this environment. Run CLI on the authorized operator host: node server/src/db/seedCatalog.js'
        : err.message;
    } finally {
      applyBtn.disabled = false;
    }
  }, true);

  const localToolLink = el('a', { href: '/admin/catalog.html', class: 'button' }, 'Open local JSON staging tool');
  openEditor('Catalog import & sync', el('div', {},
    resultBox,
    el('p', { class: 'muted' }, 'Canonical source: assets/js/catalog-data.js · Importer: server/src/db/seedCatalog.js'),
    el('div', { class: 'actions mt-12' }, dryRunBtn, applyBtn, localToolLink)));
}

async function products(state) {
  const [data, taxonomy] = await Promise.all([
    api('/api/admin/products?' + listQuery(state)), api('/api/categories')
  ]);
  return [heading('Products', 'Manage frames, publication, variants, lens prices, and stock.',
      el('div', { class: 'actions' },
        button('Catalog import', catalogImportModal),
        button('Lens prices', lensPriceEditor),
        button('New frame', () => productEditor(null, taxonomy.data), true))),
    rowsTable(['Frame', 'Price', 'On hand', 'Available', 'Publication', 'Actions'],
      data.products.map(row => [
        nameWithNote(row.name, `${row.sku} · ${row.brand || 'Spexlens'}`),
        currency.format(row.basePrice),
        String(row.stock),
        String(row.availableStock),
        badge(row.is_active ? 'PUBLISHED' : 'DRAFT'),
        el('div', { class: 'actions' },
          button('Edit', () => productEditor(row, taxonomy.data)),
          button('Variants', () => variantEditor(row)),
          button('Stock', () => inventoryEditor(row)))
      ]),
      'No matching frames.', filters(state, 'Search SKU, name or brand'), pages(state, data.total))];
}

async function orderEditor(row) {
  try {
    const { order } = await api('/api/admin/orders/' + row.id);
    const allowed = { CREATED: ['CANCELLED'], PAYMENT_PENDING: ['CANCELLED'], PAID: ['PROCESSING', 'CANCELLED'],
      PROCESSING: ['CANCELLED'] };
    const states = allowed[order.status] || [];
    const delivery = order.fulfillments?.[0];
    const deliveryButton = delivery || order.payment_status === 'SUCCESS'
      ? button('Delivery & fulfilment', () => { editor.close(); deliveryEditor(order, delivery); }) : null;

    const attempts = Array.isArray(order.paymentAttempts) ? order.paymentAttempts : [];
    const paymentSection = attempts.length
      ? el('div', { class: 'note-box' },
          el('strong', {}, 'Payment attempts'),
          el('ul', {}, attempts.map(att => el('li', {},
            `${att.provider} · ${att.status} · ${currency.format(att.amount)}`,
            att.mpesa_receipt_number ? ` · Receipt ${att.mpesa_receipt_number}` : '',
            att.created_at ? ` · ${formatDate(att.created_at)}` : ''))))
      : null;

    const block = el('div', {},
      el('dl', { class: 'detail-list' },
        el('dt', {}, 'Status'), el('dd', {}, badge(order.status)),
        el('dt', {}, 'Customer'), el('dd', {}, row.customer_name || order.customer_snapshot?.name || '—'),
        el('dt', {}, 'Total'), el('dd', {}, currency.format(order.total)),
        el('dt', {}, 'Payment'), el('dd', {}, badge(order.payment_status)),
        el('dt', {}, 'Promotion'), el('dd', {}, order.promotion_code ? `${order.promotion_code} · ${currency.format(order.discount_amount)}` : '—')),
      paymentSection,
      el('h3', {}, 'Items'),
      el('ul', {}, (order.items || []).map(item => el('li', {}, `${item.qty} × ${item.name} (${item.sku})`))),
      deliveryButton ? el('div', { class: 'actions' }, deliveryButton) : null);

    if (states.length) {
      const change = select(states.map(state => [state, titleCase(state)]), states[0], 'Next order status');
      change.name = 'status';
      block.append(el('div', { class: 'form-grid mt-12' },
        el('label', { class: 'wide' }, 'Next order status', change),
        inputField('reason', 'Reason', '', { kind: 'textarea', maxlength: '240', required: '' })));
    }
    openEditor(row.order_number, block, states.length ? data => {
      const body = { status: data.get('status'), reason: data.get('reason') };
      const url = '/api/admin/orders/' + row.id;
      if (body.status === 'CANCELLED') return api(url + '/cancel', 'POST', { reason: body.reason });
      return api(url + '/status', 'PATCH', body);
    } : null);
  } catch (error) { notify(error.message); }
}

function deliveryEditor(order, delivery) {
  const next = {
    PENDING: 'ELIGIBLE', ELIGIBLE: 'PROCESSING', PROCESSING: 'PRODUCTION',
    PRODUCTION: 'QUALITY_CHECK', QUALITY_CHECK: 'PACKED', PACKED: 'DISPATCHED',
    DISPATCHED: 'DELIVERED', DELIVERED: 'COMPLETED'
  };
  const step = delivery && next[delivery.status];
  const closed = ['CANCELLED', 'COMPLETED', 'EXPIRED'].includes(order.status) && step !== 'COMPLETED';
  const details = el('div', {},
    mode === 'demo' ? el('p', { class: 'mode-tag' }, 'Simulated delivery') : null,
    delivery ? el('dl', { class: 'detail-list' },
      el('dt', {}, 'Tracking'), el('dd', {}, delivery.tracking_number),
      el('dt', {}, 'Carrier'), el('dd', {}, delivery.carrier), el('dt', {}, 'Status'), el('dd', {}, badge(delivery.status)))
      : el('p', { class: 'muted' }, 'No delivery record exists for this order.'),
    delivery ? el('ul', {}, (order.fulfillmentEvents || []).map(event => el('li', {}, event.stage_title))) : null,
    !closed && (!delivery || step) ? inputField('note', 'Delivery note', '', { kind: 'textarea', maxlength: '240' }) : null);
  const submit = data => delivery ? api('/api/fulfillments/' + delivery.id + '/transition', 'POST', {
    targetState: step, note: data.get('note')
  }) : api('/api/fulfillments', 'POST', { orderId: order.id, notes: data.get('note') });
  openEditor('Delivery · ' + order.order_number, details, !closed && (!delivery || step) ? submit : null,
    step ? 'Mark ' + titleCase(step).toLowerCase() : 'Create delivery record');
}

async function expireStalePayments() {
  openEditor('Expire stale pending payments', el('div', { class: 'form-grid' },
    el('p', { class: 'wide muted' }, 'Cancels abandoned pending payment attempts older than the selected TTL and releases unallocated order reservations.'),
    inputField('ttlMinutes', 'Threshold (minutes)', '30', { type: 'number', min: '5', max: '1440', required: '' })),
  async data => {
    const res = await api('/api/payments/expire-stale', 'POST', { ttlMinutes: Number(data.get('ttlMinutes')) });
    notify(`Expired ${res.expiredCount ?? 0} stale payment attempt(s).`);
  }, 'Run cleanup');
}

async function orders(state) {
  const statuses = ['', 'CREATED', 'PAYMENT_PENDING', 'PAID', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'EXPIRED'];
  const data = await api('/api/admin/orders?' + listQuery(state));
  return [heading('Orders', 'Review orders, payment reconciliation, and fulfilment states.',
      button('Expire stale payments', expireStalePayments)),
    rowsTable(['Order', 'Customer', 'Placed (EAT)', 'Total', 'Payment', 'Status', 'Actions'],
      data.orders.map(row => [row.order_number, row.customer_name || '—', formatDate(row.created_at),
        currency.format(row.total), badge(row.payment_status), badge(row.status), button('Open', () => orderEditor(row))]),
      'No matching orders.', filters(state, 'Order number or customer email', statuses.map(status => [status, titleCase(status) || 'All statuses'])),
      pages(state, data.total))];
}

async function payments(state) {
  const params = listQuery(state, ['provider']);
  const data = await api('/api/admin/payments?' + params);
  const statusChoices = [['', 'All payment states'], ['PENDING', 'Pending'], ['SUCCESS', 'Success'], ['FAILED', 'Failed'], ['CANCELLED', 'Cancelled'], ['EXPIRED', 'Expired']];
  const providerChoices = [['', 'All providers'], ['DEMO', 'Demo'], ['MPESA_DARAJA', 'M-PESA Daraja']];
  return [
    heading('Payments & reconciliation', 'Audit payment attempts, receipts, callbacks, and stale attempt cleanup.',
      button('Expire stale payments', expireStalePayments, true)),
    rowsTable(['Order', 'Provider', 'Amount', 'Receipt / Ref', 'Updated (EAT)', 'Status', 'Detail'],
      (data.data || []).map(row => [
        nameWithNote(row.order_number || row.order_id, `Order: ${titleCase(row.order_status)}`),
        nameWithNote(row.provider, row.payment_rail || '—'),
        currency.format(row.amount || 0),
        el('span', { class: 'mono' }, row.mpesa_receipt_number || row.transaction_ref || '—'),
        formatDate(row.callback_received_at || row.updated_at || row.created_at),
        badge(row.status),
        el('span', { class: 'wrap-cell' }, row.failure_reason || '—')
      ]),
      'No payment attempts match these filters.',
      filters(state, null, statusChoices, [{ name: 'provider', label: 'Provider', choices: providerChoices }]),
      pages(state, data.total || 0))
  ];
}

async function fulfilment(state) {
  const lookupForm = el('form', { class: 'toolbar' });
  const input = el('input', {
    type: 'search',
    name: 'orderRef',
    'aria-label': 'Order ID or order number',
    placeholder: 'Enter order number (e.g. EK-NBI-12345) or UUID',
    maxlength: '80',
    required: ''
  });
  input.value = state.orderRef || '';
  lookupForm.append(input, el('button', { class: 'primary', type: 'submit' }, 'Look up fulfilment'));
  lookupForm.addEventListener('submit', event => {
    event.preventDefault();
    state.orderRef = input.value.trim();
    render();
  });

  const nodes = [
    heading('Fulfilment lookup', 'Inspect and advance optical production and dispatch stages by order reference.'),
    el('section', { class: 'surface' }, lookupForm)
  ];

  if (!state.orderRef) {
    nodes.push(el('section', { class: 'surface' },
      el('p', { class: 'empty' }, 'Enter an order number or UUID above to inspect or advance its fulfilment pipeline.')));
    return nodes;
  }

  try {
    const res = await api('/api/orders/' + encodeURIComponent(state.orderRef) + '/fulfillment');
    const info = res.data || res;
    const f = info.fulfillment || info;
    const events = info.events || info.fulfillmentEvents || [];
    const tracking = info.tracking || {};
    const next = {
      PENDING: 'ELIGIBLE', ELIGIBLE: 'PROCESSING', PROCESSING: 'PRODUCTION',
      PRODUCTION: 'QUALITY_CHECK', QUALITY_CHECK: 'PACKED', PACKED: 'DISPATCHED',
      DISPATCHED: 'DELIVERED', DELIVERED: 'COMPLETED'
    };
    const nextStep = f?.status ? next[f.status] : null;
    const actionBtn = nextStep && f?.id
      ? button('Advance to ' + titleCase(nextStep), () => {
          openEditor('Advance fulfilment · ' + (tracking.trackingNumber || f.tracking_number || state.orderRef),
            el('div', {},
              el('p', { class: 'muted' }, `Current stage: ${titleCase(f.status)} → Next stage: ${titleCase(nextStep)}`),
              inputField('note', 'Stage note', '', { kind: 'textarea', maxlength: '240' })),
            data => api('/api/fulfillments/' + f.id + '/transition', 'POST', {
              targetState: nextStep, note: data.get('note')
            }),
            'Confirm transition');
        }, true)
      : null;

    nodes.push(el('section', { class: 'surface' },
      el('div', { class: 'panel-head' },
        el('div', {},
          el('h2', {}, `Order ${state.orderRef}`),
          el('p', {}, tracking.trackingNumber || f?.tracking_number ? `Tracking: ${tracking.trackingNumber || f.tracking_number}` : 'Fulfilment record')),
        actionBtn),
      el('div', { class: 'panel-body' },
        el('dl', { class: 'detail-list' },
          el('dt', {}, 'Status'), el('dd', {}, badge(f?.status || tracking.status || 'UNKNOWN')),
          el('dt', {}, 'Carrier'), el('dd', {}, f?.carrier || tracking.carrier || '—'),
          el('dt', {}, 'Shipping address'), el('dd', {}, f?.shipping_address || tracking.shippingAddress || '—')),
        events.length
          ? el('ul', { class: 'mini-list' }, events.map(ev => el('li', {},
              nameWithNote(ev.stage_title || titleCase(ev.to_status), ev.notes || ''),
              el('span', { class: 'muted' }, formatDate(ev.created_at)))))
          : el('p', { class: 'empty' }, 'No stage events recorded yet.'))));
  } catch (err) {
    nodes.push(el('section', { class: 'surface' },
      el('p', { class: 'empty error', role: 'alert' }, err.message)));
  }

  return nodes;
}

async function customers(state) {
  const data = await api('/api/admin/customers?' + listQuery(state));
  return [heading('Customers', 'Sanitized customer account directory (no credentials or clinical PHI).'),
    rowsTable(['Customer', 'Phone', 'Joined (EAT)', 'Status'],
      (data.customers || []).map(row => [
        nameWithNote(row.full_name, row.email),
        row.phone || '—',
        formatDate(row.created_at),
        badge(row.is_active ? 'ACTIVE' : 'INACTIVE')
      ]),
      'No matching customer accounts.', filters(state, 'Name, email, or phone'), pages(state, data.total))];
}

async function examinationEditor(row) {
  try {
    const url = '/api/optometrist/examination-reports/' + row.id;
    const { appointment, revisions } = await api(url);
    const current = revisions[0];
    const status = select(appointment.status === 'COMPLETED'
      ? [['DRAFT', 'Draft'], ['FINAL', 'Final']]
      : [['DRAFT', 'Draft']], current?.status || 'DRAFT', 'Report status');
    status.name = 'status';
    const fields = el('div', {},
      el('p', { class: 'mode-tag' }, 'Synthetic document · demo use only'),
      el('dl', { class: 'detail-list' }, el('dt', {}, 'Patient'), el('dd', {}, appointment.patient_name),
        el('dt', {}, 'Clinic'), el('dd', {}, appointment.clinic),
        el('dt', {}, 'Booking'), el('dd', {}, appointment.booking_reference)),
      el('div', { class: 'form-grid' },
        inputField('findings', 'Examination findings', current?.findings, { kind: 'textarea', required: '', maxlength: '2000' }),
        inputField('followUp', 'Follow-up notes', current?.follow_up, { kind: 'textarea', maxlength: '1000' }),
        el('label', {}, 'Report status', status)),
      current ? el('details', {},
        el('summary', {}, `Saved revision ${current.revision}`),
        el('ul', {}, revisions.map(revision => el('li', {}, `Revision ${revision.revision} · ${titleCase(revision.status)} · ${formatDate(revision.created_at)}`))),
        button('Print saved report', () => printReport(appointment, current))) : null);
    openEditor('Examination report', fields, data => api(url, 'POST', {
      ...Object.fromEntries(data), expectedRevision: current?.revision || 0
    }), 'Save revision');
  } catch (error) {
    notify(error.message);
  }
}

function printReport(appointment, revision) {
  editor.close();
  openEditor('Eye examination report', el('div', {},
    el('p', { class: 'mode-tag' }, 'Synthetic document · demo use only'),
    el('dl', { class: 'detail-list' },
      el('dt', {}, 'Patient'), el('dd', {}, appointment.patient_name),
      el('dt', {}, 'Appointment'), el('dd', {}, appointment.booking_reference),
      el('dt', {}, 'Practitioner'), el('dd', {}, appointment.practitioner_name),
      el('dt', {}, 'Report'), el('dd', {}, `Revision ${revision.revision} · ${titleCase(revision.status)}`)),
    el('h3', {}, 'Examination findings'), el('p', {}, revision.findings),
    el('h3', {}, 'Follow-up'), el('p', {}, revision.follow_up || '—'),
    el('div', { class: 'actions' }, button('Print or save as PDF', () => window.print(), true))));
}

function appointmentEditor(row) {
  const transitions = row.status === 'BOOKED' ? [['confirm', 'Confirm booking']] :
    (row.status === 'CONFIRMED' ? [['complete', 'Mark complete'], ['no-show', 'Mark no-show']] : []);
  const values = el('dl', { class: 'detail-list' }, el('dt', {}, 'Patient'), el('dd', {}, row.patient_name),
    el('dt', {}, 'Clinic'), el('dd', {}, row.clinic_name),
    el('dt', {}, 'Start (EAT)'), el('dd', {}, formatDate(row.start_time)),
    el('dt', {}, 'Status'), el('dd', {}, badge(row.status)));
  const content = el('div', {}, values);
  if (transitions.length) {
    const field = select(transitions, transitions[0][0], 'Appointment action');
    field.name = 'action';
    content.append(el('label', {}, 'Appointment action', field));
  }
  openEditor(row.booking_reference, content, transitions.length ? data =>
    api('/api/appointments/' + row.id + '/' + data.get('action'), 'POST', {}) : null);
}

async function slotEditor() {
  try {
    const { clinics, practitioners } = await api('/api/admin/appointment-options');
    if (!clinics.length || !practitioners.length) {
      notify('Add an active clinic and optometrist before creating a slot.');
      return;
    }
    const clinic = select(clinics.map(row => [row.id, row.name]), clinics[0].id, 'Clinic');
    const practitioner = select(practitioners.map(row => [row.id, row.full_name]), practitioners[0].id, 'Practitioner');
    clinic.name = 'clinicId';
    practitioner.name = 'practitionerId';
    openEditor('Open appointment slot', el('div', { class: 'form-grid' },
      el('label', {}, 'Clinic', clinic), el('label', {}, 'Practitioner', practitioner),
      inputField('startsAt', 'Start (EAT)', '', { type: 'datetime-local', required: '' }),
      inputField('minutes', 'Duration (minutes)', '45', { type: 'number', min: '15', max: '180', step: '5', required: '' })),
    data => api('/api/admin/appointment-slots', 'POST', {
      clinicId: data.get('clinicId'), practitionerId: data.get('practitionerId'),
      startsAt: data.get('startsAt') + ':00+03:00', minutes: Number(data.get('minutes'))
    }), 'Create slot');
  } catch (error) { notify(error.message); }
}

async function appointments(state) {
  const statuses = ['', 'BOOKED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];
  const data = await api('/api/admin/appointments?' + listQuery(state));
  return [heading('Appointments', 'Manage bookings and attendance in East Africa Time.',
      currentUser.role === 'ADMIN' ? button('Open slot', slotEditor, true) : null),
    rowsTable(['Booking', 'Clinic', 'Practitioner', 'Start (EAT)', 'Status', 'Actions'],
      data.appointments.map(row => [nameWithNote(row.patient_name, row.booking_reference), row.clinic_name, row.practitioner_name || 'Unassigned',
        formatDate(row.start_time), badge(row.status), el('div', { class: 'actions' },
          button('Open', () => appointmentEditor(row)),
          mode === 'demo' && currentUser.role === 'OPTOMETRIST' && row.booking_reference.startsWith('DEMO-EYE-')
            ? button('Exam report', () => examinationEditor(row)) : null)]),
      'No matching appointments.', filters(state, null, statuses.map(status => [status, titleCase(status) || 'All statuses'])),
      pages(state, data.total))];
}

function prescriptionEditor(row) {
  const pending = ['SUBMITTED', 'PENDING_OPTOMETRIST_REVIEW'].includes(row.status);
  const block = el('div', {},
    el('p', { class: 'mode-tag' }, 'Synthetic clinical record'),
    el('dl', { class: 'detail-list' },
      el('dt', {}, 'Patient'), el('dd', {}, row.customer_name),
      el('dt', {}, 'Status'), el('dd', {}, badge(row.status)),
      el('dt', {}, 'OD (sphere / cylinder × axis)'), el('dd', {}, `${row.od_sph} / ${row.od_cyl} × ${row.od_axis ?? '—'}`),
      el('dt', {}, 'OS (sphere / cylinder × axis)'), el('dd', {}, `${row.os_sph} / ${row.os_cyl} × ${row.os_axis ?? '—'}`),
      el('dt', {}, 'PD'), el('dd', {}, `${row.pd} mm`)));
  if (pending) {
    const action = select([['approve', 'Approve demo review'], ['clarification', 'Request clarification'], ['reject', 'Reject']], 'approve', 'Decision');
    action.name = 'action';
    block.append(el('label', {}, 'Decision', action), inputField('notes', 'Review notes', '', { kind: 'textarea', maxlength: '500' }));
  }
  openEditor('Prescription review', block, pending ? data => api(`/api/optometrist/prescriptions/${row.id}/${data.get('action')}`,
    'POST', { notes: data.get('notes') }) : null, 'Save decision');
}

async function clinical(state) {
  const statuses = [['ALL', 'All review states'], ['PENDING_OPTOMETRIST_REVIEW', 'Awaiting review'], ['APPROVED', 'Approved'],
    ['CLARIFICATION_REQUIRED', 'Clarification needed'], ['REJECTED', 'Rejected']];
  const params = listQuery(state);
  if (!state.status) params.set('status', 'ALL');
  const data = await api('/api/optometrist/prescriptions?' + params);
  return [heading('Clinical workspace', 'Review synthetic prescriptions and record decisions.'),
    rowsTable(['Patient', 'Revision', 'Updated (EAT)', 'Status', 'Actions'], data.queue.map(row => [
      row.customer_name, String(row.current_revision), formatDate(row.updated_at), badge(row.status),
      button('Review', () => prescriptionEditor(row))
    ]), 'No matching prescriptions.', filters(state, null, statuses), pages(state, data.total))];
}

function staffInvitationEditor(roles) {
  const role = select(roles.map(value => [value, titleCase(value)]), roles[0], 'Staff role');
  role.name = 'role';
  openEditor('Invite demo staff', el('div', { class: 'form-grid' },
    el('p', { class: 'wide' }, 'Use a synthetic .test address. The invitation code appears in the private demo mailbox.'),
    inputField('fullName', 'Full name', '', { required: '', minlength: '2', maxlength: '128', autocomplete: 'off' }),
    inputField('email', 'Email', '', { required: '', maxlength: '255', type: 'email', autocomplete: 'off' }),
    el('label', {}, 'Role', role)),
  fields => api('/api/admin/staff/invitations', 'POST', Object.fromEntries(fields)), 'Create invitation');
}

function showMfaPolicyModal() {
  openEditor('Staff RBAC & TOTP MFA policy', el('div', {},
    el('div', { class: 'note-box' },
      el('strong', {}, 'Role boundaries'),
      el('ul', {},
        el('li', {}, 'ADMIN: Full operations, catalog, orders, payments, staff, CMS, reviews, audit log.'),
        el('li', {}, 'OPTOMETRIST: Assigned appointments & synthetic clinical prescription reviews (demo mode).'),
        el('li', {}, 'STORE_STAFF: Assigned operational appointments, order status & packing/dispatch fulfilment.'),
        el('li', {}, 'LAB_TECH: Laboratory surfacing & quality-check fulfilment transitions.'),
        el('li', {}, 'CUSTOMER: Strictly isolated from /admin and staff endpoints (HTTP 403).'))),
    el('div', { class: 'note-box' },
      el('strong', {}, 'TOTP MFA & single-use recovery codes'),
      el('p', { class: 'mt-6' },
        'All staff roles require TOTP MFA in live/production mode (AES-256-GCM encrypted via STAFF_MFA_KEY). Provisioning and replacement run exclusively via CLI (node server/scripts/provision-staff-mfa.js <email>) and never expose secrets over HTTP. Recovery codes are single-use and consumed atomically inside the login transaction.'))));
}

async function staff(state) {
  const [data, invitations] = await Promise.all([
    api('/api/admin/staff?' + listQuery(state)), api('/api/admin/staff/invitations/status')
  ]);
  const invite = invitations.enabled && invitations.roles.length
    ? button('Invite demo staff', () => staffInvitationEditor(invitations.roles), true) : null;
  const actions = el('div', { class: 'actions' }, button('MFA & RBAC policy', showMfaPolicyModal), invite);
  return [heading('Staff', 'Manage staff access, invitations, and TOTP MFA compliance.', actions),
    rowsTable(['Staff member', 'Role', 'MFA', 'Access', 'Actions'], data.data.map(row => [
      nameWithNote(row.full_name, row.email),
      titleCase(row.role),
      row.mfa_enrolled !== undefined
        ? badge(row.mfa_enrolled ? 'ACTIVE' : (mode === 'demo' ? 'DRAFT' : 'PENDING'))
        : el('span', { class: 'badge' }, mode === 'demo' ? 'Optional in demo' : 'CLI enforced'),
      badge(row.is_active ? 'ACTIVE' : 'INACTIVE'),
      row.role === 'ADMIN' ? '—' : button(row.is_active ? 'Deactivate' : 'Reactivate', () =>
        openEditor(row.is_active ? 'Deactivate staff member' : 'Reactivate staff member',
          el('p', {}, row.full_name), () => api('/api/admin/staff/' + row.id, 'PATCH', { active: !row.is_active })))
    ]), 'No matching staff.', filters(state, 'Name or email'), pages(state, data.total))];
}

const contentLabels = {
  'storefront-notice': 'Storefront notice',
  'appointment-note': 'Appointment note',
  'footer-note': 'Footer note'
};

function contentEditor(key, row) {
  const publication = select([['true', 'Published'], ['false', 'Hidden']], String(row?.published || false), 'Publication');
  publication.name = 'published';
  openEditor(contentLabels[key], el('div', { class: 'form-grid' },
    inputField('title', 'Heading', row?.title, { required: '', maxlength: '120' }),
    el('label', {}, 'Publication', publication),
    inputField('body', 'Content', row?.body, { kind: 'textarea', required: '', maxlength: '1600' })),
  data => api('/api/admin/site-content/' + key, 'PUT', {
    title: data.get('title'), body: data.get('body'), published: data.get('published') === 'true',
    expectedRevision: row?.revision || 0
  }));
}

async function content() {
  const { data } = await api('/api/admin/site-content');
  const byKey = new Map(data.map(row => [row.content_key, row]));
  return [heading('Website content', 'Edit plain-text content slots exposed to the Spexlens storefront.'),
    rowsTable(['Placement', 'Heading', 'Revision', 'Publication', 'Actions'], Object.entries(contentLabels).map(([key, label]) => {
      const row = byKey.get(key);
      return [label, row?.title || '—', String(row?.revision || '—'), badge(row?.published ? 'PUBLISHED' : 'HIDDEN'),
        button('Edit', () => contentEditor(key, row))];
    }), 'No content placements.')];
}

function promotionEditor(row) {
  const date = row?.expires_at ? new Date(new Date(row.expires_at).getTime() + 3 * 3600000).toISOString().slice(0, 16) : '';
  const active = select([['true', 'Enabled'], ['false', 'Disabled']], String(row?.is_active ?? true), 'Availability');
  active.name = 'active';
  const fields = el('div', { class: 'form-grid' },
    row ? null : inputField('code', 'Code', '', { required: '', minlength: '3', maxlength: '32' }),
    inputField('label', 'Promotion name', row?.label, { required: '', maxlength: '120' }),
    inputField('percent', 'Discount (%)', row?.percent, { type: 'number', min: '1', max: '50', required: '' }),
    inputField('maxRedemptions', 'Redemption limit', row?.max_redemptions, { type: 'number', min: String(Math.max(1, row?.redemption_count || 0)), max: '100000', required: '' }),
    inputField('expiresAt', 'Expires (EAT)', date, { type: 'datetime-local', required: '' }),
    el('label', {}, 'Availability', active));
  openEditor(row ? 'Edit ' + row.code : 'New promotion', fields, data => {
    const code = row?.code || data.get('code').trim().toUpperCase();
    return api('/api/admin/promotions/' + encodeURIComponent(code), 'PUT', {
      label: data.get('label'), percent: Number(data.get('percent')), maxRedemptions: Number(data.get('maxRedemptions')),
      expiresAt: data.get('expiresAt') + ':00+03:00', active: data.get('active') === 'true'
    });
  });
}

async function promotions() {
  const { data } = await api('/api/admin/promotions');
  return [heading('Promotions', 'Manage checkout discount codes and usage limits.', button('New promotion', () => promotionEditor(), true)),
    rowsTable(['Promotion', 'Discount', 'Uses', 'Expires (EAT)', 'Status', 'Actions'], data.map(row => [
      nameWithNote(row.label, row.code), `${row.percent}%`, `${row.redemption_count} / ${row.max_redemptions}`,
      formatDate(row.expires_at),
      badge(row.is_active && new Date(row.expires_at) > new Date() ? 'ACTIVE' : 'INACTIVE'),
      button('Edit', () => promotionEditor(row))
    ]), 'No promotion codes. Create one to apply at checkout.')];
}

async function reviews() {
  const { data } = await api('/api/admin/product-reviews');
  return [heading('Product reviews', 'Moderate verified customer feedback before public storefront display.'),
    rowsTable(['Frame', 'Rating', 'Excerpt', 'Submitted (EAT)', 'Publication', 'Actions'], data.map(row => [
      nameWithNote(row.name, row.sku),
      `${row.stars} / 5`,
      el('span', { class: 'wrap-cell' }, String(row.body || '').slice(0, 90) + (String(row.body || '').length > 90 ? '…' : '')),
      formatDate(row.created_at),
      badge(row.status),
      button('Moderate', () => {
        const next = row.status === 'PUBLISHED' ? 'HIDDEN' : 'PUBLISHED';
        openEditor('Review · ' + row.sku, el('p', {}, row.body),
          () => api('/api/admin/product-reviews/' + row.id, 'PATCH', { status: next }),
          next === 'PUBLISHED' ? 'Publish review' : 'Hide review');
      })
    ]), 'There are no reviews.')];
}

async function notifications(state) {
  const params = listQuery(state, ['channel']);
  const [outboxRes, listRes] = await Promise.all([
    api('/api/admin/notifications/outbox'),
    api('/api/admin/notifications?' + params)
  ]);
  const outbox = outboxRes.outbox || {};
  const channelChoices = [['', 'All channels'], ['EMAIL', 'Email'], ['SMS', 'SMS'], ['WHATSAPP', 'WhatsApp']];
  const statusChoices = [['', 'All states'], ['PENDING', 'Pending'], ['PROCESSING', 'Processing'], ['SENT', 'Sent'], ['COMPLETED', 'Completed'], ['FAILED', 'Failed']];
  const processBtn = button('Process queued jobs', async () => {
    try {
      const result = await api('/api/admin/notifications/outbox/process', 'POST', {});
      notify(`${result.completed} of ${result.count} jobs completed.`);
      render();
    } catch (error) { notify(error.message); }
  }, true);

  return [
    heading('Notifications & outbox', 'Durable outbox delivery queue and notification audit log.', processBtn),
    el('div', { class: 'metrics' },
      metric('Pending', String(outbox.PENDING || 0), 'Awaiting dispatch'),
      metric('Processing', String(outbox.PROCESSING || 0), 'In-flight workers'),
      metric('Completed', String(outbox.COMPLETED || 0), mode === 'demo' ? 'Simulated delivery' : 'Provider acknowledged'),
      metric('Failed', String(outbox.FAILED || 0), 'Needs retry or inspection')),
    rowsTable(['Recipient', 'Channel', 'Template / Event', 'Provider', 'Updated (EAT)', 'Status'],
      (listRes.notifications || []).map(row => [
        nameWithNote(row.recipient, row.event_type || row.template_id),
        titleCase(row.channel),
        row.template_id || row.event_type || '—',
        row.provider || 'TEST',
        formatDate(row.sent_at || row.created_at),
        badge(row.status)
      ]),
      'No notifications match these filters.',
      filters(state, null, statusChoices, [{ name: 'channel', label: 'Channel', choices: channelChoices }]),
      pages(state, listRes.total || 0))
  ];
}

async function audit(state) {
  const params = listQuery(state, ['action', 'entity', 'actorRole']);
  const [logRes, statsRes] = await Promise.all([
    api('/api/admin/audit-logs?' + params),
    api('/api/admin/audit-logs/stats')
  ]);
  const stats = statsRes.stats || {};
  const roleChoices = [['', 'All actor roles'], ['ADMIN', 'Admin'], ['STORE_STAFF', 'Store staff'], ['OPTOMETRIST', 'Optometrist'], ['LAB_TECH', 'Lab tech'], ['CUSTOMER', 'Customer'], ['SYSTEM', 'System'], ['ANONYMOUS', 'Anonymous']];
  const toolbar = el('form', { class: 'toolbar' });
  const actionInput = el('input', { type: 'search', name: 'action', 'aria-label': 'Filter by action', placeholder: 'Action (e.g. LOGIN_SUCCESS)', maxlength: '80' });
  actionInput.value = state.action || '';
  const entityInput = el('input', { type: 'search', name: 'entity', 'aria-label': 'Filter by entity', placeholder: 'Entity (e.g. Order, User)', maxlength: '60' });
  entityInput.value = state.entity || '';
  const roleSel = select(roleChoices, state.actorRole || '', 'Actor role');
  roleSel.name = 'actorRole';
  toolbar.append(actionInput, entityInput, roleSel, el('button', { class: 'button', type: 'submit' }, 'Apply'));
  toolbar.addEventListener('submit', event => {
    event.preventDefault();
    Object.assign(state, Object.fromEntries(new FormData(toolbar)), { offset: 0 });
    render();
  });

  return [
    heading('Audit log', 'Append-only security and operational audit trail.'),
    el('div', { class: 'metrics' },
      metric('Total logged events', String(logRes.total ?? stats.totalEvents ?? 0), 'Append-only ledger'),
      metric('Recent failures / alerts', String(stats.securityAlerts ?? stats.failedLogins ?? 0), 'Tracked security events'),
      metric('Retention policy', 'Immutable', 'No update or delete routes')),
    rowsTable(['Timestamp (EAT)', 'Action', 'Entity', 'Actor role', 'Correlation ID'],
      (logRes.data || []).map(row => [
        formatDate(row.created_at),
        nameWithNote(row.action, row.ip_address || ''),
        nameWithNote(row.entity, row.entity_id || ''),
        titleCase(row.actor_role || 'SYSTEM'),
        el('span', { class: 'mono' }, row.correlation_id || '—')
      ]),
      'No matching audit entries.',
      toolbar,
      pages(state, logRes.total || 0))
  ];
}

async function system() {
  const [readyRes, healthRes, intakeRes, googleRes] = await Promise.all([
    fetch('/api/ready', { credentials: 'same-origin', cache: 'no-store' }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) })),
    api('/api/health').catch(err => ({ status: 'error', error: err.message })),
    api('/api/prescriptions/intake-status').catch(() => ({ enabled: false, uploadsEnabled: false })),
    fetch('/api/admin/google/integrations', { credentials: 'same-origin', cache: 'no-store' })
      .then(async r => r.ok ? await r.json().catch(() => null) : null)
      .catch(() => null)
  ]);

  const ready = readyRes.body || {};
  const checks = ready.checks || {};
  const checkRows = Object.entries(checks).map(([name, info]) => [
    titleCase(name),
    badge(info.status || 'unknown'),
    el('span', { class: 'wrap-cell' }, info.error || (info.provider ? `Provider: ${info.provider}` : info.productCount !== undefined ? `${info.productCount} active products` : info.pendingCount !== undefined ? `${info.pendingCount} pending jobs` : info.latencyMs !== undefined ? `${info.latencyMs} ms` : info.environment || 'Healthy'))
  ]);

  const googleLabels = {
    signIn: 'Google Sign-In (GIS)',
    gmail: 'Gmail transactional & notifications',
    drive: 'Google Drive order-summary export',
    sheets: 'Google Sheets reporting',
    calendar: 'Google Calendar clinics sync',
    ga4: 'Google Analytics 4',
    searchConsole: 'Google Search Console'
  };
  const googleServices = googleRes?.services && !Array.isArray(googleRes.services) && typeof googleRes.services === 'object'
    ? Object.entries(googleRes.services).map(([key, info]) => ({
        service: key,
        label: googleLabels[key] || titleCase(key),
        status: info.enabled ? (info.configured === false ? 'CONFIGURATION_INCOMPLETE' : 'ACTIVE') : 'NOT_CONFIGURED',
        detail: info.provider
          ? `Provider: ${info.provider} · Handoff: ${googleRes.handoff || 'GO04_DEFERRED'}`
          : (info.configured ? 'Client configured, feature flag disabled' : `Disabled (${googleRes.handoffDoc || 'GO07-GO04-HANDOFF.md'})`)
      }))
    : [
        { service: 'gmail', label: googleLabels.gmail, status: 'NOT_CONFIGURED', detail: 'GO 04 OAuth integration deferred to PR #123; transactional outbox uses configured NotificationProvider.' },
        { service: 'drive', label: googleLabels.drive, status: 'NOT_CONFIGURED', detail: 'GO 04 OAuth integration deferred to PR #123; allowlisted order-summary export contract documented in GO07-GO04-HANDOFF.md.' },
        { service: 'signIn', label: googleLabels.signIn, status: 'NOT_CONFIGURED', detail: 'GO 04 customer identity link deferred to PR #123.' }
      ];

  return [
    heading('System & integrations', 'Runtime readiness, clinical intake gate, and read-only GO 04 workspace status.'),
    el('div', { class: 'metrics' },
      metric('Overall readiness', ready.ready ? 'READY' : `UNAVAILABLE (${readyRes.status})`, `Mode: ${mode.toUpperCase()}`),
      metric('Runtime mode', titleCase(healthRes.mode || mode), `Uptime: ${healthRes.uptimeSeconds ?? 0}s`),
      metric('Clinical intake', intakeRes.enabled ? 'Enabled' : 'Disabled (fail-closed)', intakeRes.uploadsEnabled ? 'Uploads active' : 'Uploads disabled'),
      metric('Legal entity', 'EYE KART HEALTHCARE LTD', 'Public brand: Spexlens · spexlens1@gmail.com')),
    el('div', { class: 'two-col' },
      rowsTable(['Readiness check', 'Status', 'Detail'], checkRows, 'No readiness checks returned.'),
      rowsTable(['GO 04 service (read-only)', 'Status', 'Notes'],
        googleServices.map(svc => [
          svc.label || titleCase(svc.service || svc.name),
          badge(svc.status || 'NOT_CONFIGURED'),
          el('span', { class: 'wrap-cell' }, svc.detail || svc.lastError || svc.message || 'Read-only status seam')
        ]),
        'No GO 04 services reported.',
        el('div', { class: 'panel-head' },
          el('div', {}, el('h2', {}, 'GO 04 Google Workspace seam (read-only)'),
            el('p', {}, 'Reflects real connection state only; OAuth configuration is handled separately in PR #123.')))))
  ];
}

const sections = {
  overview: { name: 'Overview', run: overview, roles: ['ADMIN'] },
  products: { name: 'Products', run: products, roles: ['ADMIN'] },
  orders: { name: 'Orders', run: orders, roles: ['ADMIN'] },
  payments: { name: 'Payments', run: payments, roles: ['ADMIN'] },
  fulfilment: { name: 'Fulfilment', run: fulfilment, roles: ['ADMIN', 'LAB_TECH', 'STORE_STAFF'] },
  customers: { name: 'Customers', run: customers, roles: ['ADMIN'] },
  appointments: { name: 'Appointments', run: appointments, roles: ['ADMIN', 'OPTOMETRIST', 'STORE_STAFF'] },
  clinical: { name: 'Clinical workspace', run: clinical, roles: ['OPTOMETRIST'], demoOnly: true },
  staff: { name: 'Staff', run: staff, roles: ['ADMIN'] },
  promotions: { name: 'Promotions', run: promotions, roles: ['ADMIN'] },
  content: { name: 'Website content', run: content, roles: ['ADMIN'] },
  reviews: { name: 'Product reviews', run: reviews, roles: ['ADMIN'] },
  notifications: { name: 'Notifications', run: notifications, roles: ['ADMIN'] },
  audit: { name: 'Audit log', run: audit, roles: ['ADMIN'] },
  system: { name: 'System & integrations', run: system, roles: ['ADMIN'] }
};

function availableSections() {
  return Object.entries(sections).filter(([, section]) =>
    currentUser && section.roles.includes(currentUser.role) && (!section.demoOnly || mode === 'demo'));
}

function setMenu(open) {
  const sidebar = byId('sidebar');
  const backdrop = byId('sidebar-backdrop');
  const toggle = byId('menu-toggle');
  sidebar.classList.toggle('open', open);
  if (backdrop) backdrop.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}

async function render() {
  const id = ++renderId;
  const allowed = availableSections();
  if (!allowed.length) return;
  const requested = location.hash.slice(1);
  const [route, section] = allowed.find(([key]) => key === requested) || allowed[0];
  byId('crumb').textContent = section.name;
  byId('nav').replaceChildren(...allowed.map(([key, entry]) => el('a', {
    href: '#' + key,
    'aria-current': key === route ? 'page' : undefined
  }, icon(key + '-icon'), entry.name)));
  setMenu(false);
  view.setAttribute('aria-busy', 'true');
  view.replaceChildren(el('p', { class: 'surface empty', role: 'status' }, `Loading ${section.name.toLowerCase()}…`));
  try {
    const nodes = await section.run(options[route] ||= {});
    if (id === renderId) view.replaceChildren(...nodes);
  } catch (error) {
    if (id === renderId) {
      view.replaceChildren(el('div', { class: 'surface empty error', role: 'alert' },
        el('p', {}, error.message), button('Try again', render)));
    }
  } finally {
    if (id === renderId) view.setAttribute('aria-busy', 'false');
  }
}

function showSession(user) {
  currentUser = user;
  byId('loading').hidden = true;
  const privileged = Boolean(user && availableSections().length > 0);
  byId('signin').hidden = privileged;
  byId('workspace').hidden = !privileged;
  if (!privileged) {
    if (user) byId('login').querySelector('.form-error').textContent = 'Use a Spexlens staff account with workspace access to continue.';
    return;
  }
  const fullName = user.full_name || user.fullName || 'Staff';
  byId('account-name').textContent = fullName;
  byId('account-role').textContent = titleCase(user.role);
  byId('avatar').textContent = fullName.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  render();
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  byId('theme').setAttribute('aria-pressed', String(theme === 'dark'));
}

const savedTheme = localStorage.getItem('spexlens-admin-theme') || localStorage.getItem('eyekart-admin-theme');
applyTheme(savedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

byId('theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('spexlens-admin-theme', next);
  applyTheme(next);
});

byId('menu-toggle').addEventListener('click', () => setMenu(!byId('sidebar').classList.contains('open')));
byId('sidebar-backdrop')?.addEventListener('click', () => {
  setMenu(false);
  byId('menu-toggle').focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && byId('sidebar').classList.contains('open')) {
    setMenu(false);
    byId('menu-toggle').focus();
  }
});

window.addEventListener('hashchange', () => { if (!byId('workspace').hidden) render(); });

byId('login').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  const errorText = form.querySelector('.form-error');
  submit.disabled = true;
  errorText.textContent = '';
  try {
    const response = await api('/api/auth/login', 'POST', Object.fromEntries(new FormData(form)));
    form.reset();
    byId('login-mfa').hidden = true;
    showSession(response.user);
  } catch (error) {
    errorText.textContent = error.message;
    if (error.code === 'MFA_REQUIRED') {
      const field = byId('login-mfa');
      field.hidden = false;
      field.querySelector('input').focus();
    }
  } finally {
    submit.disabled = false;
  }
});

const logoutBtn = byId('logout');
logoutBtn.addEventListener('click', async () => {
  if (logoutBtn.disabled) return;
  logoutBtn.disabled = true;
  try {
    await api('/api/auth/logout', 'POST', {});
    showSession(null);
    byId('login').querySelector('input').focus();
  } catch (error) {
    notify(error.message);
  } finally {
    logoutBtn.disabled = false;
  }
});

(async () => {
  try {
    const health = await api('/api/health');
    mode = health.mode || 'live';
    document.querySelectorAll('[data-mode]').forEach(label => {
      label.textContent = 'Demo mode';
      label.hidden = mode !== 'demo';
    });
    document.querySelectorAll('[data-demo-banner]').forEach(banner => {
      banner.hidden = mode !== 'demo';
    });
    const response = await api('/api/me');
    showSession(response.user);
  } catch (error) {
    showSession(null);
    if (error.status !== 401) byId('login').querySelector('.form-error').textContent = error.message;
  }
})();
