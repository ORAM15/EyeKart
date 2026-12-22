'use strict';
// Offline plan only. Submit the complete array to ONE atomic transaction.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { compileFunction } = require('node:vm');
const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => readFileSync(path.resolve(__dirname, file), 'utf8').trimEnd();
const access = read('access.sql');
const prices = `SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_array(kind,option_key,price_minor)
  ORDER BY kind COLLATE "C",option_key COLLATE "C")::text,'UTF8')),'hex') FROM public.lens_prices`;

function source() {
  // Extract the original definitions without importing the pool or running application startup.
  const file = require.resolve('../../server/src/db/schema');
  const js = readFileSync(file, 'utf8');
  assert.equal(sha(js),'19e46b34839346b149de2ae1ed8d396a9bdd9ba4691203412e2b0f9352c31770');
  const body = js.slice(js.indexOf('const APPOINTMENT_IDEMPOTENCY_INDEX_SQL'), js.indexOf('async function runMigrations()'));
  const migrations = compileFunction(body + '\nreturn MIGRATIONS;', ['require','__dirname'])(createRequire(file), path.dirname(file));
  const ledger = js.match(/CREATE TABLE IF NOT EXISTS eyekart_schema_migrations \([\s\S]*?\n      \)/)[0];
  return { migrations, ledger };
}

function plan(branch) {
  assert.match(branch, /^br-[a-z0-9-]{5,80}$/);
  const { migrations, ledger } = source();
  const rows = migrations.map(({version, sql}) => ({version, checksum: sha(sql)}));
  assert.equal(rows.length, 14);
  assert.equal(sha(JSON.stringify(rows)), '54870fbe0a2bb962fd091bfcd06f31bd3e845ebc3fdc4f389785c689587ce166');
  const guard = `IF current_setting('neon.branch_id') IS DISTINCT FROM '${branch}'
    OR current_database()<>'neondb' OR current_user<>'neondb_owner'
    OR current_schema() IS DISTINCT FROM 'public' OR current_setting('server_version_num')::int/10000<>18
    THEN RAISE EXCEPTION 'Unexpected target'; END IF;`;
  const stmts = [
    `DO $start$ DECLARE t record; populated boolean; BEGIN
      ${guard}
      PERFORM set_config('lock_timeout','5s',true);
      PERFORM pg_advisory_xact_lock(154577529, 1);
      IF to_regclass('public.eyekart_schema_migrations') IS NOT NULL OR
         (SELECT count(*) FROM pg_tables WHERE schemaname='public')<>29
        THEN RAISE EXCEPTION 'Unexpected starting schema'; END IF;
      FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename LOOP
        EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE',t.tablename);
        EXECUTE format('SELECT EXISTS (SELECT FROM public.%I)',t.tablename) INTO populated;
        IF populated THEN RAISE EXCEPTION 'Unexpected production rows'; END IF;
      END LOOP;
      PERFORM set_config('spexlens.cutover_xid',pg_current_xact_id()::text,true);
    END $start$`,
    ledger
  ];
  for (const [i,{sql}] of migrations.entries()) {
    const {version,checksum} = rows[i];
    assert(!sql.includes('$body$') && !sql.includes('$migration$'));
    stmts.push(`DO $migration$ BEGIN
      EXECUTE $body$${sql}$body$;
      INSERT INTO public.eyekart_schema_migrations(version,checksum) VALUES ('${version}','${checksum}');
    END $migration$`);
  }
  stmts.push(read('permissions.sql'));
  stmts.push(`DO $endcheck$ BEGIN
    ${guard}
    IF current_setting('spexlens.cutover_xid') IS DISTINCT FROM pg_current_xact_id()::text
      OR (SELECT count(*) FROM public.eyekart_schema_migrations)<>14
      OR EXISTS (SELECT * FROM (VALUES ${rows.map(r=>`('${r.version}','${r.checksum}')`).join(',')}) v
                 EXCEPT SELECT version,checksum::text FROM public.eyekart_schema_migrations)
      THEN RAISE EXCEPTION 'Invalid ledger or transaction'; END IF;
    IF (SELECT count(*) FROM (${access}) a WHERE NOT unsafe_role AND accessible_relations=0
      AND executable_routines=0 AND relation_total=53 AND routine_total=5)<>3
      THEN RAISE EXCEPTION 'Unsafe grants or unexpected objects'; END IF;
    IF (${prices}) IS DISTINCT FROM '7f0350fa7e1bd12893d2269ff7b8162aa86caaa70a0b445d6322448a74bef20f'
      OR EXISTS(SELECT FROM public.eyekart_demo_dataset) OR EXISTS(SELECT FROM public.users)
      OR EXISTS(SELECT FROM public.orders) OR EXISTS(SELECT FROM public.products)
      OR EXISTS(SELECT FROM public.google_environment)
      THEN RAISE EXCEPTION 'Unexpected post-migration data'; END IF;
  END $endcheck$`);
  stmts.push('SELECT version,checksum FROM public.eyekart_schema_migrations ORDER BY version');
  return {rows,stmts};
}
if (require.main === module) process.stdout.write(JSON.stringify(plan(process.argv[2])));
module.exports = {plan,access,prices};
