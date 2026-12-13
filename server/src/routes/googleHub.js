'use strict';
const { createHmac, timingSafeEqual, randomBytes } = require('node:crypto');
const { getClient } = require('../db/pool');
const { requireRole } = require('../middleware/auth');
const { session } = require('../config/env');
const oauth = require('../services/google/businessOAuth');
const worker = require('../services/google/worker');
const { plan } = require('../services/google/operations');
const path = '/api/admin/google/hub';
const sandbox = () => process.env.GOOGLE_MODE === 'sandbox' && process.env.NODE_ENV !== 'production';
const csrf = req => createHmac('sha256', session.cookieSecret).update('google:' + req.sessionId).digest('hex');

function protectedHandler(fn) {
  return async (req, reply) => {
    const client = await getClient();
    try { return await fn(client, req, reply); }
    catch (err) {
      const safe = /^(GOOGLE_|INVALID_GOOGLE_|NOT_CONFIGURED|CONFIGURATION_INCOMPLETE)[A-Z_]*$/.test(err.code);
      return reply.code(safe ? err.statusCode || 409 : 503).send({ code: safe ? err.code : 'HUB_UNAVAILABLE' });
    } finally { client.release(); }
  };
}

async function snapshot(client, req) {
  const account = await oauth.status(client);
  const rows = async sql => (await client.query(sql)).rows;
  const services = await rows('SELECT * FROM google_services ORDER BY service');
  for (const s of services) {
    s.status = !s.enabled ? 'disabled' : !account.services.includes(s.service) ? 'authorization_required'
      : !worker.enabled() ? 'paused' : s.last_error || (s.last_success_at && s.last_success_at >= new Date(account.authorizedAt)
        ? 'connected' : 'awaiting_first_sync');
  }
  const [counts] = await rows(`SELECT count(*) FILTER (WHERE status IN ('pending','running'))::int pending,
    count(*) FILTER (WHERE status IN ('failed','ambiguous','dead'))::int failed FROM google_jobs`);
  return {
    reports: await require('../services/google/reporting').overview(client),
    csrf: csrf(req), enabled: worker.enabled(), account, services, counts,
    quota: services.find(s => s.service === 'drive')?.quota,
    jobs: await rows('SELECT id,service,kind,entity_id,status,attempts,last_error,updated_at FROM google_jobs ORDER BY updated_at DESC,id DESC LIMIT 200'),
    resources: (await rows('SELECT service,resource_key,url FROM google_resources ORDER BY updated_at DESC LIMIT 200'))
      .filter(r => account.services.includes(r.service)),
    audit: await rows('SELECT action,created_at FROM google_history ORDER BY id DESC LIMIT 50')
  };
}

async function command(client, req, reply) {
  const deny = (code, status = 409) => reply.code(status).send({ code });
  const supplied = req.headers['x-google-csrf'];
  if (!/^[0-9a-f]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(csrf(req)))) {
    return deny('REFRESH_SESSION', 403);
  }
  const { action } = req.params;
  const { service, services, id, register } = req.body || {};
  const { rows } = await client.query('SELECT service,enabled FROM google_services ORDER BY service');
  const targets = rows.filter(r => r.enabled && plan(r.service).length).map(r => r.service);
  const digest = (nonce, account) => createHmac('sha256',session.cookieSecret)
    .update(JSON.stringify([req.sessionId, targets, targets.flatMap(plan), account.authorizedAt, nonce])).digest('hex');
  if (action === 'plan') {
    const nonce = randomBytes(32).toString('hex');
    const account = await oauth.status(client);
    await client.query(`INSERT INTO google_provision_plans(session_id,digest,expires_at) VALUES($1,$2,now()+interval '5 minutes')
      ON CONFLICT(session_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
    [req.sessionId,digest(nonce,account)]);
    return { nonce, plan: (targets.length ? targets : rows.map(r => r.service)).flatMap(plan) };
  }
  if (!sandbox() && !['disable','revoke'].includes(action)) return deny('SANDBOX_REQUIRED');
  const audit = (name, job = null) => client.query('INSERT INTO google_history(actor,action,job_id) VALUES($1,$2,$3)', [req.user.id,name,job]);
  if (action === 'authorize') {
    const url = await oauth.start(client, req.user.id, services);
    await audit('consent.started');
    return { url };
  }
  if (action === 'revoke') {
    await client.query('UPDATE google_services SET enabled=false');
    await audit('revocation.requested');
    await oauth.revoke(client);
    return { message: 'Access revoked. Synchronization paused.' };
  }
  if (['disable','enable'].includes(action) && rows.some(r => r.service === service)) {
    if (action === 'enable' && !(await oauth.status(client)).services.includes(service)) return deny('AUTHORIZATION_REQUIRED');
    await client.query(`WITH changed AS (UPDATE google_services SET enabled=$1 WHERE service=$2 RETURNING service)
      INSERT INTO google_history(actor,action) SELECT $3,$4 FROM changed`, [action === 'enable',service,req.user.id,action + '.' + service]);
    return { message: 'Service settings updated.' };
  }
  if (['retry','reconcile'].includes(action) && /^[1-9]\d{0,17}$/.test(id)) {
    const check = action === 'reconcile';
    const result = await client.query(`WITH changed AS (
      UPDATE google_jobs SET status='pending',next_at=now(),updated_at=now(),last_error=NULL,reconcile=$2
      WHERE id=$1 AND (CASE WHEN $2 THEN status='ambiguous' ELSE status IN ('failed','dead') END)
      AND (service <> 'gmail' OR NOT $2 OR EXISTS
        (SELECT 1 FROM google_mail_claims WHERE job_id=$1::bigint::text AND message_id IS NOT NULL))
      RETURNING id) INSERT INTO google_history(actor,action,job_id) SELECT $3,$4,id FROM changed`,
    [id,check,req.user.id,action]);
    return result.rowCount ? { message: 'Job queued. Disabled services remain paused.' } : deny('CHECK_PROVIDER_OR_REFRESH');
  }
  if (action === 'backfill' && ['inventory','inventory_movements','orders','payments','order_items','appointments','product_variants'].includes(register)) {
    const { rows: [row] } = await client.query(`WITH logged AS (INSERT INTO google_history(actor,action) VALUES($1,$2))
      SELECT google_backfill($3) AS scanned`, [req.user.id,'backfill.' + register,register]);
    return { message: row.scanned + ' records scanned. Unchanged snapshots coalesce.' };
  }
  if (!worker.enabled()) return deny('WORKER_PAUSED');
  if (action === 'run') {
    await audit('worker.requested');
    const { state } = await worker.work(client);
    return { message: 'Worker result · ' + state };
  }
  const selected = { provision: targets, quota: ['drive'], ingest: ['forms'], report: ['analytics'], summaries: ['docs'] }[action];
  if (!Array.isArray(selected) || !selected.length) return deny('SELECT_ENABLED_SERVICES');
  const account = await oauth.status(client);
  if (selected.some(s => !account.services.includes(s) || !rows.some(r => r.enabled && r.service === s))) return deny('AUTHORIZATION_REQUIRED');
  if (action === 'provision') {
    const {nonce} = req.body || {};
    if (typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) return deny('REVIEW_PLAN_AGAIN');
    const consumed = await client.query('DELETE FROM google_provision_plans WHERE session_id=$1 AND digest=$2 AND expires_at>now()',
      [req.sessionId,digest(nonce,account)]);
    if (!consumed.rowCount) return deny('REVIEW_PLAN_AGAIN');
  }
  const result = await client.query(`WITH queued AS (
    INSERT INTO google_jobs(service,kind,entity_id,payload) SELECT s,$1,$1,'{}' FROM unnest($2::text[]) s
    ON CONFLICT DO NOTHING RETURNING id) INSERT INTO google_history(actor,action,job_id) SELECT $3,$1,id FROM queued`,
  [action,selected,req.user.id]);
  return { message: result.rowCount + ' new jobs queued.' };
}

module.exports = async function googleHub(app) {
  worker.schedule(app);
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control','private, no-store').header('Referrer-Policy','no-referrer'); });
  app.addHook('preHandler', requireRole('ADMIN'));
  app.get(path, protectedHandler(snapshot));
  app.post(path + '/:action', { bodyLimit: 4096, preHandler: require('../middleware/rateLimit').makeRateLimit(30, 60000, 'google-admin') }, protectedHandler(command));
  app.get('/api/admin/google/oauth/callback', protectedHandler(async (client, req, reply) => {
    if (!sandbox()) return reply.code(403).send({ code: 'SANDBOX_REQUIRED' });
    await oauth.callback(client, req.user.id, req.query);
    await client.query("INSERT INTO google_history(actor,action) VALUES($1,'consent.completed')", [req.user.id]);
    return reply.redirect('/admin/google-integrations.html');
  }));
};
