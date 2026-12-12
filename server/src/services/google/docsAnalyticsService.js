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
  homepage_visit: ['page_location'],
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
  if (!clientId || typeof clientId !== 'string') {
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
    if (params[key] !== undefined && params[key] !== null) cleanParams[key] = params[key];
  }
  return {
    ok: true,
    payload: {
      client_id: clientId,
      events: [{ name, params: cleanParams }]
    }
  };
}

async function sendGa4Event({ event, fetchImpl = fetch }) {
  const cfg = readGoogleConfig();
  if (!cfg.analytics.enabled || !cfg.analytics.measurementId || !cfg.analytics.hasApiSecret) {
    return { success: false, code: 'DISABLED', error: 'GA4 is disabled or unconfigured. Production tracking stays off until the owner approves it.' };
  }
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(cfg.analytics.measurementId)}&api_secret=${encodeURIComponent(process.env.GA4_API_SECRET || '')}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event.payload)
  });
  // Measurement Protocol returns 204 with no body on accepted events; a
  // non-2xx is a real failure, never a silent success.
  if (res.status === 204 || (res.status >= 200 && res.status < 300)) {
    return { success: true, code: 'OK' };
  }
  return { success: false, code: 'PROVIDER_ERROR', error: `GA4 Measurement Protocol error (HTTP ${res.status}).` };
}

module.exports = {
  DOC_TEMPLATES,
  renderDocFromTemplate,
  GA4_EVENTS,
  FORBIDDEN_GA4_PARAMS,
  buildGa4Event,
  sendGa4Event
};
