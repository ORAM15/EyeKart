'use strict';
// Offline preview only. Each start creates its own schema, without loading
// the shared development seed or inheriting provider credentials from .env.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local preview only');
  const url = new URL(process.env.GO04_PREVIEW_DATABASE_URL);
  if (!['postgres:','postgresql:'].includes(url.protocol) || !['127.0.0.1','localhost'].includes(url.hostname)
    || url.pathname !== '/eyekart_demo_google' || url.search || url.hash) throw new Error('Use a dedicated loopback eyekart_demo_google database');
  const port = Number(process.env.GO04_PREVIEW_PORT || 3014);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port');
  const origin = 'http://127.0.0.1:' + port;
  const schema = 'preview_' + crypto.randomBytes(10).toString('hex');
  process.env.PGOPTIONS = '-c search_path=' + schema;
  Object.assign(process.env, {
    NODE_ENV:'development', EYEKART_MODE:'demo', PRELAUNCH:'false', DATABASE_URL:url.href, DB_SSL:'false', CORS_ORIGIN:origin,
    COOKIE_SECRET:crypto.randomBytes(32).toString('base64'), GOOGLE_MODE:'sandbox', GOOGLE_WORKER_ENABLED:'false',
    GOOGLE_GMAIL_ENABLED:'false',
    GOOGLE_BUSINESS_CLIENT_ID:'', GOOGLE_BUSINESS_CLIENT_SECRET:'', GOOGLE_TOKEN_ENCRYPTION_KEY:'',
    GOOGLE_BUSINESS_REDIRECT_URI:'', MPESA_ENVIRONMENT:'DISABLED',MPESA_CONSUMER_KEY:'',MPESA_CONSUMER_SECRET:'',MPESA_PASSKEY:'',
    STORAGE_PROVIDER:'DISABLED',COURIER_PROVIDER:'TEST',TAX_PROVIDER:'TEST', NOTIFICATION_PROVIDER:'TEST'
  });
  const db = require('../src/db/pool');
  const { hashPassword } = require('../src/services/authService');
  const worker = require('../src/services/google/worker');
  await db.query('CREATE SCHEMA ' + schema);
  await require('../src/db/schema').runMigrations();
  const password = crypto.randomBytes(20).toString('base64url');
  const email = 'hub-demo@example.invalid';
  process.env.STAFF_MFA_KEY = crypto.randomBytes(32).toString('hex');
  const client = await db.getClient();
  try {
    await client.query("INSERT INTO users(email,password_hash,full_name,role) VALUES($1,$2,'Demo operator','ADMIN')",
      [email,await hashPassword(password)]);
    await client.query(`INSERT INTO users(email,password_hash,full_name) VALUES ('order@example.invalid','disabled','Synthetic');
      INSERT INTO orders(order_number,user_id,subtotal,vat,total,delivery_address,customer_snapshot)
        SELECT 'DEMO-GO04-001',id,5800,0,5800,'Synthetic','{}' FROM users WHERE role='CUSTOMER';
      INSERT INTO products(sku,name,stock,base_price,shape,material,dimensions)
        VALUES ('DEMO-001','Nairobi Demo',2,5800,'round','metal','50-18');
      INSERT INTO order_items(order_id,sku,name,variant,qty,frame_price,total_price,product_snapshot)
        SELECT id,'DEMO-001','Nairobi Demo','Silver',1,5800,5800,'{}' FROM orders;
      UPDATE google_services SET enabled=true WHERE service='drive'`);
    process.env.GOOGLE_WORKER_ENABLED = 'true';
    await worker.work(client, async () => { throw Object.assign(new Error('Synthetic quota failure'),{status:429}); });
    await client.query('UPDATE google_services SET enabled=false');
  } finally {
    process.env.GOOGLE_WORKER_ENABLED = 'false';
    client.release();
  }
  const { recoveryCodes } = await require('../src/services/staffMfaService').provisionStaffMfa(email);
  const app = require('../src/app').buildApp({logger:false});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'spexlens-'));
  const file = path.join(dir,'preview.txt');
  fs.writeFileSync(file, email + '\n' + password + '\n' + recoveryCodes.join('\n') + '\n', {mode:0o600});
  try { await app.listen({host:'127.0.0.1',port}); }
  catch (error) { fs.unlinkSync(file); throw error; }
  console.log('Synthetic local preview at ' + origin + '/admin/google-integrations.html');
  console.log('Local sign-in file',file,'Disposable schema',schema);
  async function stop() {
    await app.close();
    await db.closePool();
    fs.unlinkSync(file);
  }
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}
main().catch(() => { console.error('Local preview failed. Check the disposable database and selected port.'); process.exit(1); });
