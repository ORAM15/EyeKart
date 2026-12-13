'use strict';

const { brand, drive, urls, lookup, ensure, error, fingerprint, fileResource, folder, verifyFile } = require('./resourceStore');

const calendarTitle = brand + ' · Sandbox operations';
const formTitle = brand + ' · Sandbox feedback';
const templateTitle = brand + ' · Sandbox order summary';
const calendarApi = 'https://www.googleapis.com/calendar/v3';
const formsApi = 'https://forms.googleapis.com/v1/forms';
const zone = 'Africa/Nairobi';

async function calendar(ctx, appointment) {
  const discover = async () => {
    const matches = [];
    let page;
    do {
      const params = new URLSearchParams({ minAccessRole: 'owner', fields: 'nextPageToken,items(id,description,summary)' });
      if (page) params.set('pageToken', page);
      const data = await ctx.request(calendarApi + '/users/me/calendarList?' + params);
      for (const item of data.items || []) {
        if (item.description === fingerprint('calendar:operations')) matches.push(item.id);
        else if (item.summary === calendarTitle) throw error('CALENDAR_NAME_CONFLICT', 409, true);
      }
      page = data.nextPageToken;
    } while (page);
    if (matches.length > 1) throw error('DUPLICATE_CALENDAR', 409, true);
    return matches[0];
  };
  const create = async () => (await ctx.request(calendarApi + '/calendars', 'POST', {
    summary: calendarTitle, timeZone: zone, description: fingerprint('calendar:operations')
  }, true)).id;
  const ref = ctx.job.kind === 'provision'
    ? await ensure(ctx, 'calendar', 'operations', discover, create, id => 'https://calendar.google.com/calendar/u/0/r?cid=' + id)
    : await lookup(ctx.client, 'calendar', 'operations');
  if (!ref) throw error('PROVISION_CALENDAR_FIRST', 424);
  const url = calendarApi + '/calendars/' + encodeURIComponent(ref.id);
  const current = await ctx.request(url);
  if (current.description !== fingerprint('calendar:operations')) throw error('CALENDAR_MISMATCH', 403);
  if (ctx.job.kind === 'provision') return ref;
  const id = fingerprint('appointment:' + ctx.job.entity_id);
  const eventUrl = url + '/events/' + id;
  const existing = await ctx.request(eventUrl).catch(err => {
    if (err.status !== 404 && err.status !== 410) throw err;
    return null;
  });
  if (existing && existing.status !== 'cancelled' && existing.extendedProperties?.private?.sourceId !== id) {
    throw error('EVENT_ID_CONFLICT', 409, true);
  }
  if (['CONFIRMED','COMPLETED'].includes(appointment.status)) {
    const start = new Date(appointment.start_time);
    const end = new Date(appointment.end_time);
    if (!(end > start) || !appointment.booking_reference) throw error('INVALID_BOOKING', 422);
    const body = {
      summary: brand + ' · ' + appointment.booking_reference,
      start: { dateTime: start.toISOString(), timeZone: zone },
      end: { dateTime: end.toISOString(), timeZone: zone },
      visibility: 'private', status: 'confirmed', attendees: [], reminders: { useDefault: false },
      extendedProperties: { private: { sourceId: id } }
    };
    const saved = existing
      ? await ctx.request(eventUrl + '?sendUpdates=none', 'PUT', body)
      : await ctx.request(url + '/events?sendUpdates=none', 'POST', { id, ...body });
    if (saved.id !== id) throw error('CALENDAR_UNCONFIRMED', 502);
  } else if (existing && existing.status !== 'cancelled') {
    await ctx.request(eventUrl + '?sendUpdates=none', 'DELETE');
  }
  return ref;
}

async function forms(ctx) {
  const discover = async () => {
    // A form may have been created immediately before a worker crash.
    // The internal Drive filename includes an application-owned marker.
    const params = new URLSearchParams({
      q: "trashed=false and mimeType='application/vnd.google-apps.form' and name='" + fingerprint('feedback') + "'",
      fields: 'nextPageToken,files(id)', pageSize: 2
    });
    const matches = await ctx.request(drive + '/files?' + params);
    if (matches.nextPageToken || matches.files?.length > 1) throw error('DUPLICATE_FORM', 409, true);
    return matches.files?.[0]?.id;
  };
  const create = async () => (await ctx.request(formsApi + '?unpublished=true', 'POST', {
    info: { title: formTitle, documentTitle: fingerprint('feedback') }
  }, true)).formId;
  const ref = ctx.job.kind === 'provision'
    ? await ensure(ctx, 'forms', 'feedback', discover, create, urls.form)
    : await lookup(ctx.client, 'forms', 'feedback');
  if (!ref) throw error('PROVISION_FORMS_FIRST', 424);
  await verifyFile(ctx, ref.id, 'form');
  const url = formsApi + '/' + encodeURIComponent(ref.id);
  const form = await ctx.request(url);
  if (form.info?.documentTitle !== fingerprint('feedback')) throw error('FORM_IDENTITY_MISMATCH', 403);
  const questionId = '42a7bc01';
  if (form.items?.length && (form.items.length !== 1 || form.items[0].questionItem?.question?.questionId !== questionId)) {
    throw error('FORM_SCHEMA_CHANGED', 409);
  }
  if (ctx.job.kind === 'provision') {
    if (form.publishSettings?.publishState?.isPublished) throw error('REVIEW_PUBLISHED_FORM', 409);
    if (!form.items?.length) await ctx.request(url + ':batchUpdate', 'POST', {
      writeControl: { requiredRevisionId: form.revisionId },
      requests: [
        { updateFormInfo: { info: { description: 'Optional anonymous service rating. Do not submit health or payment information. Ratings are retained locally for 90 days.' }, updateMask: 'description' } },
        { createItem: { location: { index: 0 }, item: {
          title: 'How was your experience?', questionItem: { question: {
            questionId, required: true, scaleQuestion: { low: 1, high: 5, lowLabel: 'Poor', highLabel: 'Excellent' }
          } }
        } } }
      ]
    });
    return ref;
  }
  if (!form.items?.length) throw error('FORM_NOT_CONFIGURED', 409);
  let page;
  let count = 0;
  await ctx.client.query("DELETE FROM google_feedback WHERE submitted_at < now() - interval '90 days'");
  do {
    const params = new URLSearchParams({
      pageSize: 100, fields: 'nextPageToken,responses(responseId,lastSubmittedTime,answers)',
      filter: 'timestamp >= ' + new Date(Date.now() - 90 * 86400000).toISOString()
    });
    if (page) params.set('pageToken', page);
    const results = await ctx.request(url + '/responses?' + params);
    for (const response of results.responses || []) {
      const rating = response.answers?.[questionId]?.textAnswers?.answers?.[0]?.value;
      const timestamp = Date.parse(response.lastSubmittedTime);
      if (typeof rating !== 'string' || !/^[1-5]$/.test(rating) || !/^[\w-]{1,256}$/.test(response.responseId || '') ||
          !(timestamp <= Date.now() && timestamp > Date.now() - 90 * 86400000)) continue;
      const result = await ctx.client.query(
        `INSERT INTO google_feedback(form_id,response_id,rating,submitted_at) VALUES($1,$2,$3,$4)
          ON CONFLICT(form_id,response_id) DO UPDATE SET rating=excluded.rating,submitted_at=excluded.submitted_at
          WHERE google_feedback.submitted_at < excluded.submitted_at`,
        [ref.id, response.responseId, rating, response.lastSubmittedTime]);
      count += result.rowCount;
    }
    page = results.nextPageToken;
  } while (page);
  return { ...ref, count };
}

function summaryText(order, items = []) {
  return [
    templateTitle, '',
    'Reference  ' + (order?.order_number ?? '{{order_number}}'),
    'Order state  ' + (order?.status ?? '{{status}}'),
    'Payment state  ' + (order?.payment_status ?? '{{payment_status}}'),
    'Fulfilment  ' + (order?.fulfillment_status ?? '{{fulfillment_status}}'), '',
    ...items.map(row => row.sku + ' × ' + row.qty + '   KES ' + row.total_price),
    'Order total  KES ' + (order?.total ?? '{{total}}'), '',
    'Internal order summary. This document is not proof of payment or a tax invoice.'
  ].join('\n');
}

const templates = {
  acknowledgment: ['Order acknowledgment','Order {{order_number}} was received. Payment is separate.'],
  quotation: ['Quotation','Reference {{quote_reference}}','Valid through {{expiry}}','Quoted amount KES {{amount}}','Subject to review. No payment has been recorded.'],
  receipt: ['Payment receipt','Order {{order_number}}','Verified amount KES {{total}}','Recorded {{verified_at}}','Only valid after server verification. This is not an eTIMS tax invoice.'],
  supplier: ['Supplier correspondence','Reference {{supplier_reference}}','Purpose {{purpose}}','Requested response date {{due_date}}'],
  procurement: ['Procurement request','Reference {{request_reference}}','SKU {{sku}}','Units {{quantity}}','Approval {{approval_state}}'],
  inventory: ['Inventory report','Active SKUs {{active}}','At or below three available units {{low}}'],
  daily: ['Daily business summary','Period {{period}}','Orders {{orders}}','Verified sales KES {{verified_kes}}'],
  monthly: ['Monthly business summary','Period {{period}}','Orders {{orders}}','Verified sales KES {{verified_kes}}'],
  procedure: ['Operating procedure','Version {{version}}','Purpose {{purpose}}','Approved steps {{steps}}','Owner {{owner_role}}'],
  support: ['Support correspondence','Case {{case_reference}}','Current state {{status}}','Next action {{action}}']
};

const docName = key => brand + ' · Sandbox ' + templates[key][0];
const documentPlan = [templateTitle, ...Object.keys(templates).map(docName)];

async function writeDoc(ctx, key, target, name, text) {
  const ref = await fileResource(ctx, 'docs', key, name, 'document', await folder(ctx,target));
  const url = 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(ref.id);
  const doc = await ctx.request(url);
  const endIndex = doc.body?.content?.at(-1)?.endIndex;
  if (!doc.revisionId || !endIndex) throw error('DOC_REVISION_UNAVAILABLE', 409);
  const requests = [];
  if (endIndex > 2) requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: endIndex - 1 } } });
  requests.push({ insertText: { location: { index: 1 }, text } });
  requests.push({ updateParagraphStyle: {
    range: { startIndex: 1, endIndex: text.split('\n')[0].length + 1 },
    paragraphStyle: { namedStyleType: 'TITLE' }, fields: 'namedStyleType'
  } });
  await ctx.request(url + ':batchUpdate', 'POST', { writeControl: { requiredRevisionId: doc.revisionId }, requests });
  return ref;
}


function fill(key, fields) {
  return [docName(key), '', ...templates[key].slice(1)].join('\n').replace(/{{(\w+)}}/g, (_,field) => {
    const value = fields[field];
    if (!['number','string'].includes(typeof value) || String(value).length>100 || /[\r\n@]/.test(value)) {
      throw error('INVALID_DOCUMENT_FIELD',422);
    }
    return String(value);
  });
}

async function document(ctx, order) {
  if (ctx.job.kind === 'provision') {
    for (const [key,lines] of Object.entries(templates)) {
      const text = [docName(key), 'TEMPLATE · No transaction', '', ...lines.slice(1)].join('\n');
      await writeDoc(ctx,'template:' + key,'templates',docName(key),text);
    }
    return writeDoc(ctx,'template','templates',templateTitle,summaryText());
  }
  const id = ctx.job.entity_id;
  const items = (await ctx.client.query(
    'SELECT sku,qty,total_price FROM order_items WHERE order_id=$1 ORDER BY id',[id])).rows;
  const suffix = ' · ' + order.order_number;
  if (ctx.job.payload.event === 'order_created' && order.status !== 'CANCELLED') {
    await writeDoc(ctx,'acknowledgment:' + id,'confirmations',docName('acknowledgment') + suffix,fill('acknowledgment',order));
  }
  if (order.payment_status === 'SUCCESS') {
    const {rows:[payment]} = await ctx.client.query(
      "SELECT updated_at FROM google_payment_projection WHERE order_id=$1 AND status='SUCCESS' ORDER BY updated_at LIMIT 1",[id]);
    if (payment) await writeDoc(ctx,'receipt:' + id,'finance',docName('receipt') + suffix,
      fill('receipt',{...order,verified_at:payment.updated_at.toISOString()}));
  }
  return writeDoc(ctx,'order:' + id,'summaries',templateTitle + suffix,summaryText(order,items));
}

async function exportReports(ctx) {
  const {periods,stock} = await require('./reporting').overview(ctx.client);
  const {rows:[date]} = await ctx.client.query("SELECT to_char(now() AT TIME ZONE 'Africa/Nairobi','YYYY-MM-DD') AS today");
  for (const [period,key] of [['day','daily'],['month','monthly']]) {
    const stamp = period === 'day' ? date.today : date.today.slice(0,7);
    const data = periods.find(row => row.period === period);
    const text = fill(key,{...data,period:stamp}) + '\nOrder dates in Nairobi. Simulated payments excluded from sales.';
    await writeDoc(ctx,key+':'+stamp,'analytics',docName(key)+' · '+stamp,text);
  }
  return writeDoc(ctx,'inventory:'+date.today,'inventory',docName('inventory')+' · '+date.today,
    fill('inventory',stock)+'\nAs of '+date.today+' · Nairobi');
}

module.exports = {calendarTitle,templateTitle,formTitle,calendar,forms,document,summaryText,documentPlan,exportReports};
