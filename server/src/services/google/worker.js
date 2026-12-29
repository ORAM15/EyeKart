'use strict';
const { getClient } = require('../../db/pool');
const oauth = require('./businessOAuth');

const { mode, bound } = require('./mode');

function enabled() {
  return Boolean(mode())
    && process.env.GOOGLE_WORKER_ENABLED === 'true';
}

async function dispatch({ client, job }) {
  if (job.service === 'gmail' && job.reconcile) {
    const {rows} = await client.query('SELECT message_id AS id FROM google_mail_claims WHERE job_id=$1', [String(job.id)]);
    return rows[0];
  }
  const token = await oauth.getToken(client, job.service);
  const provider = job.service === 'gmail' ? require('./mailOperations')
    : require('./operations');
  return provider.perform({ client, job, token });
}

async function work(client, send = dispatch) {
  if (!enabled() || !await bound(client)) return { state: 'disabled' };
  // A crash may happen between provider acceptance and local confirmation.
  // Expired leases require reconciliation; never replay a send automatically.
  await client.query(`UPDATE google_jobs SET status='ambiguous',last_error='LEASE_EXPIRED',
    lease=NULL,updated_at=now() WHERE status='running' AND next_at<=now()`);
  // Do not exhaust pending sync jobs while initial provisioning or consent
  // is incomplete. Simulated transports never touch the provider.
  const allowed = send === dispatch ? (await oauth.status(client)).services : null;
  const { rows: [job] } = await client.query(`
    WITH candidate AS (
      SELECT j.id FROM google_jobs j JOIN google_services s USING (service)
      WHERE s.enabled AND j.status IN ('pending','failed') AND j.next_at<=now()
      AND ($1::text[] IS NULL OR (j.service='gmail' AND j.reconcile) OR (j.service=ANY($1) AND
        (j.service <> 'gmail' OR $2 OR j.reconcile) AND
        (j.kind <> 'sync' OR j.service='gmail' OR EXISTS
          (SELECT 1 FROM google_jobs setup WHERE setup.service=j.service
            AND setup.kind='provision' AND setup.status='confirmed'))))
      AND NOT EXISTS (SELECT 1 FROM google_jobs prev WHERE prev.service=j.service
        AND prev.entity_id=j.entity_id AND prev.id<j.id AND prev.status NOT IN ('confirmed','skipped'))
      ORDER BY CASE WHEN j.kind='provision' AND j.service='drive' THEN 0
        WHEN j.kind='provision' THEN 1 ELSE 2 END, j.id
      FOR UPDATE OF j SKIP LOCKED LIMIT 1
    ) UPDATE google_jobs j SET status='running', attempts=attempts+1, updated_at=now(),
      lease=gen_random_uuid(),next_at=now()+interval '10 minutes'
      FROM candidate WHERE candidate.id=j.id RETURNING j.*`,
  [allowed,process.env.GOOGLE_GMAIL_ENABLED === 'true']);
  if (!job) return { state: 'idle' };
  let state = 'confirmed';
  let code = null;
  let result;
  try {
    result = await send({ client, job });
    if (result?.skipped) state = 'skipped';
    else if (!result?.id) throw Object.assign(new Error(), { ambiguous: true });
  } catch (err) {
    const status = Number(err.status);
    code = status === 429 ? 'QUOTA_EXCEEDED' : [401,403].includes(status) ? 'AUTHORIZATION_REQUIRED'
      : status === 400 || status === 422 ? 'INVALID_REQUEST' : 'PROVIDER_UNAVAILABLE';
    state = err.code === 'RESUME_PROVISIONING' ? 'dead' : err.ambiguous || job.reconcile ? 'ambiguous'
      : job.attempts >= 6 || [400,401,403,422].includes(status) ? 'dead' : 'failed';
    if (state === 'ambiguous') code = 'CHECK_PROVIDER';
  }
  const quota = state === 'confirmed' && job.kind === 'quota'
    ? { usage: result.usage, limit: result.limit } : null;
  const finalized = await client.query(`
    WITH finalized AS (
      UPDATE google_jobs SET status=$3,lease=NULL,last_error=$4,provider_id=$5,
        updated_at=now(),next_at=now()+make_interval(secs=>least(3600,30*power(2,least(attempts,7)))+random()*15)
      WHERE id=$1 AND lease=$2 AND status='running' RETURNING id,service
    ), recorded AS (
      INSERT INTO google_history(action,job_id) SELECT 'worker.'||$3,id FROM finalized
    ) UPDATE google_services s SET last_error=CASE WHEN $3='skipped' THEN s.last_error ELSE $4 END,quota=coalesce($6::jsonb,quota),
      last_success_at=CASE WHEN $3='confirmed' THEN now() ELSE last_success_at END
      FROM finalized WHERE finalized.service=s.service`,
  [job.id,job.lease,state,code,result?.id || null,quota]);
  // A late provider response must not override a quarantined lease.
  return { state: finalized.rowCount ? state : 'ambiguous', id: job.id };
}

async function run() {
  if (!enabled()) return { state: 'disabled' };
  const client = await getClient();
  try { return await work(client); }
  finally { client.release(); }
}

function schedule(app) {
  if (!enabled()) return;
  let timer;
  let stopped = false;
  async function tick() {
    try { await run(); }
    catch { app.log.warn('Google worker deferred until next poll'); }
    if (!stopped) timer = setTimeout(tick, 15000).unref();
  }
  app.addHook('onClose', async () => { stopped = true; clearTimeout(timer); });
  app.addHook('onReady', async () => { timer = setTimeout(tick, 5000).unref(); });
}

module.exports = { run, work, enabled, schedule };
