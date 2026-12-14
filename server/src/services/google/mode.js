'use strict';
function mode() {
  const env = process.env;
  if (env.GOOGLE_MODE === 'sandbox' && ['development','test'].includes(env.NODE_ENV)) return 'sandbox';
  if (env.EYEKART_MODE !== 'demo' && env.PRELAUNCH !== 'true' && env.GOOGLE_MODE === 'live' && env.NODE_ENV === 'production' && env.GOOGLE_LIVE_APPROVED === 'true'
      && env.DEMO_MODE !== 'true' && env.APP_MODE !== 'demo') return 'live';
  return null;
}

async function bound(client) {
  const current = mode();
  if (!current) return false;
  const result = await client.query('SELECT 1 FROM google_environment WHERE environment=$1',[current]);
  return result.rowCount === 1;
}
module.exports = { mode, bound };
