'use strict';
// Local testing only, on a disposable PostgreSQL 18 restore. No TCP connections.
const assert = require('node:assert/strict');
const { Client } = require('../../server/node_modules/pg');
const { plan, access } = require('./plan.cjs');
const socket = process.argv[2];
assert(socket?.startsWith('/') && !process.env.PGSERVICE);
const db = new Client({host:socket, port:55419, database:'neondb', user:'postgres', ssl:false});
const branch = 'br-local-only';
const {stmts, rows} = plan(branch);
async function attempt(steps, expected) {
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL ROLE neondb_owner');
    await db.query("SET LOCAL neon.branch_id='br-local-only'");
    let result;
    for (const sql of steps) result = await db.query(sql);
    assert(!expected, 'Failure expected');
    assert.deepEqual(result.rows,rows);
    console.table((await db.query(access)).rows);
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK');
    if (!expected || !expected.test(err.message)) throw err;
    assert.equal((await db.query("SELECT to_regclass('public.eyekart_schema_migrations') AS ledger")).rows[0].ledger,null);
    console.log('Rollback verified:',err.message);
  }
}
(async () => {
  await db.connect();
  assert.equal((await db.query('SELECT inet_server_addr() AS addr')).rows[0].addr,null);
  await attempt(plan('br-wrong-target').stmts,/Unexpected target/);
  const unsafe = [...stmts];
  unsafe.splice(-2,0,'GRANT SELECT (email) ON public.users TO anonymous');
  await attempt(unsafe,/Unsafe grants/);
  await attempt(stmts.filter(sql=>!sql.startsWith('REVOKE EXECUTE')),/Unsafe grants/);
  await attempt(stmts);
  console.log('Committed all 14 exact checksums with hardening locally.');
})().catch(err=>{console.error(err.code,err.message);process.exitCode=1;}).finally(()=>db.end());
