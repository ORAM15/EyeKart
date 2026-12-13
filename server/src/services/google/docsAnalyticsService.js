/**
 * EyeKart GO 04 — Google Docs generation workflows (prepared) + GA4
 * privacy-conscious analytics preparation.
 *
 * DOCS
 * Docs is a generation target for operational documents (supplier letters,
 * operational reports, procedures, summaries). It is NEVER a mandatory
 * dependency: checkout, booking and account access work fully when Google
 * Docs (or any Google service) is unavailable. Templates render from an
 * allowlist of fields only; clinical content is refused.
 *
 * GA4
 * Server-side Measurement Protocol event builder. Only allowlisted event
 * names may be sent, and only allowlisted, non-sensitive parameters.
 * Forbidden parameter keys (passwords, tokens, prescriptions, clinical
 * data, camera images, facial landmarks, emails, phone numbers, national
 * ids) cause the event to be DROPPED — never sanitized-and-sent, because
 * silent mutation hides a data leak.
 * Production tracking is OFF by default (GA4_ENABLED=false) and stays off
 * until the owner approves it AND the privacy configuration (consent,
 * environment separation) is in place. Dev/preview traffic is tagged so it
 * can never pollute production analytics, and no synthetic/demo data is
 * ever sent to a production property.
 */
'use strict';

const { readGoogleConfig } = require('../../config/google');

// ---------------- Docs ----------------

const DOC_TEMPLATES = Object.freeze({
  'supplier-letter': {
    title: 'Supplier letter',
    allowedFields: ['supplier_name', 'subject', 'body', 'date', 'reference']
  },
  'operational-report': {
    title: 'Operational report',
    allowedFields: ['period', 'summary', 'metrics', 'notes']
  },
  procedure: {
    title: 'Procedure',
    allowedFields: ['title', 'purpose', 'steps', 'owner']
  }
});

const FORBIDDEN_DOC_FIELDS = Object.freeze([
  'prescription', 'diagnosis', 'clinical', 'patient', 'national_id',
  'password', 'token', 'secret', 'api_key', 'biometric', 'face'
]);

function renderDocFromTemplate({ templateId, data = {} }) {
  const template = DOC_TEMPLATES[templateId];
  if (!template) {
    return { ok: false, error: `Unknown doc template '${templateId}'. Allowed: ${Object.keys(DOC_TEMPLATES).join(', ')}.` };
  }
  const badFields = Object.keys(data).filter((key) =>
    FORBIDDEN_DOC_FIELDS.some((bad) => key.toLowerCase().includes(bad)));
  if (badFields.length > 0) {
    return { ok: false, error: `Refused: doc data contains forbidden fields (${badFields.join(', ')}). Docs never carry clinical or secret content.` };
  }
  const lines = [`# ${template.title}`, ''];
  for (const field of template.allowedFields) {
    const value = data[field];
    if (value === undefined || value === null || String(value).trim() === '') continue;
    if (Array.isArray(value)) {
      lines.push(`## ${field}`, ...value.map((item) => `- ${String(item)}`), '');
    } else {
      lines.push(`## ${field}`, String(value), '');
    }
  }
  return { ok: true, title: template.title, bodyMarkdown: lines.join('\n').trim() };
}

// ---------------- GA4 ----------------

const GA4_EVENTS = Object.freeze({
  homepage_visit: [],
  item_removed_from_bag: ['sku','quantity'],
  refund: ['transaction_id','value_kes','currency'],
  product_viewed: ['sku', 'product_name', 'category'],
  catalog_search: ['search_term'],
  filter_applied: ['filter_type', 'filter_value'],
  vto_opened: ['sku'],
  frame_selected: ['sku'],
  item_added_to_bag: ['sku', 'quantity'],
  checkout_initiated: ['item_count'],
  purchase: ['transaction_id', 'value_kes', 'currency', 'item_count'],
  appointment_booking_completed: ['booking_reference', 'appointment_type']
});

const FORBIDDEN_GA4_PARAMS = Object.freeze([
  'password', 'token', 'secret', 'api_key', 'prescription', 'diagnos',
  'clinical', 'landmark', 'face', 'image', 'photo', 'camera', 'email',
  'phone', 'national_id', 'address', 'card', 'cvv'
]);

function buildGa4Event({ name, params = {}, clientId, environment = 'development' }) {
  if (!Object.prototype.hasOwnProperty.call(GA4_EVENTS, name)) {
    return { ok: false, error: `Event '${name}' is not in the GA4 allowlist. Allowed: ${Object.keys(GA4_EVENTS).join(', ')}.` };
  }
  if (!/^anon-[A-Za-z0-9-]{1,64}$/.test(clientId) || !['development','sandbox'].includes(environment) || !params || typeof params !== 'object') {
    return { ok: false, error: 'GA4 events need an anonymous client_id (never a user id, email or phone).' };
  }
  const allowedParams = GA4_EVENTS[name];
  const badKeys = Object.keys(params).filter((key) =>
    FORBIDDEN_GA4_PARAMS.some((bad) => key.toLowerCase().includes(bad)));
  if (badKeys.length > 0) {
    return { ok: false, error: `Event dropped: forbidden GA4 parameters (${badKeys.join(', ')}). Sensitive data is never sent to analytics.` };
  }
  const cleanParams = { environment };
  for (const key of allowedParams) {
    const value = params[key];
    if (value == null) continue;
    const valid = key === 'sku' ? /^[A-Z][A-Z0-9_-]{0,39}$/.test(value) && typeof value === 'string'
      : key === 'currency' ? value === 'KES'
      : key === 'transaction_id' ? /^[a-f0-9]{64}$/.test(value) && typeof value === 'string'
      : ['item_count','quantity','value_kes'].includes(key) && Number.isFinite(value) && value >= 0 && value <= 1e8;
    if (!valid) return {ok:false,error:'Unsafe analytics dimension'};
    cleanParams[key] = value;
  }
  return {
    ok: true,
    payload: {
      client_id: clientId,
      events: [{ name, params: cleanParams }]
    }
  };
}

async function sendGa4Event({ event, consent = false, fetchImpl = fetch }) {
  const cfg = readGoogleConfig();
  if (!consent || process.env.GOOGLE_MODE !== 'sandbox' || process.env.NODE_ENV === 'production'
      || !cfg.analytics.enabled || !cfg.analytics.measurementId || !cfg.analytics.hasApiSecret) {
    return { success:false, code:'DISABLED' };
  }
  const first = event?.payload?.events?.[0];
  const checked = buildGa4Event({name:first?.name,params:first?.params,clientId:event?.payload?.client_id,environment:'sandbox'});
  if (!checked.ok) return {success:false,code:'INVALID_EVENT'};
  const url = new URL('https://www.google-analytics.com/debug/mp/collect');
  url.searchParams.set('measurement_id',cfg.analytics.measurementId);
  url.searchParams.set('api_secret',process.env.GA4_API_SECRET);
  const response = await fetchImpl(url,{method:'POST',headers:{'Content-Type':'application/json'},
    signal:AbortSignal.timeout(8000),redirect:'error',body:JSON.stringify(checked.payload)});
  const messages = response.ok && (await response.json()).validationMessages;
  return Array.isArray(messages) && !messages.length ? {success:true,code:'VALIDATED_ONLY'} : {success:false,code:'INVALID_EVENT'};
}

module.exports = {
  DOC_TEMPLATES,
  renderDocFromTemplate,
  GA4_EVENTS,
  FORBIDDEN_GA4_PARAMS,
  buildGa4Event,
  sendGa4Event
};
