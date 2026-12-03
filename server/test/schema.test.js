import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('schema, repeatable fixtures, tenant foreign keys and row isolation', async () => {
 const db = new PGlite();
 try {
  const dir = new URL('../db/migrations/', import.meta.url);
  for (const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(name, dir),'utf8'));
  const seed=readFileSync(new URL('../db/seeds/001_naiba.sql',import.meta.url),'utf8');
  const count=async()=>{
   const tables=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
   const out={};for(const {tablename} of tables)out[tablename]=Number((await db.query(`SELECT count(*) AS n FROM ${tablename}`)).rows[0].n);
   return out;
  };
  await db.exec('BEGIN;'+seed+'COMMIT;');const first=await count();
  await db.exec('BEGIN;'+seed+'COMMIT;');assert.deepEqual(await count(),first);
  assert.equal(first.users,54);assert.equal(first.students,24);assert.ok(first.attendance >= 1920);
  const tenants=(await db.query("SELECT tenant_id,code FROM tenants ORDER BY code")).rows;
  const school=tenants.find(t=>t.code==='NINJA-DEMO').tenant_id;
  const platform=tenants.find(t=>t.code==='SUPERADMIN').tenant_id;
  const student=(await db.query('SELECT student_id,user_id FROM students LIMIT 1')).rows[0];
  // A tenant mismatch must be rejected even by the database owner.
  await assert.rejects(db.query('INSERT INTO guardians(tenant_id,user_id) VALUES($1,$2)',[platform,student.user_id]),e=>e.code==='23503');
  await db.exec('CREATE ROLE demo_test_reader; GRANT USAGE ON SCHEMA public TO demo_test_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO demo_test_reader; SET ROLE demo_test_reader;');
  await db.query("SELECT set_config('app.current_tenant_id',$1,false)",[school]);
  assert.equal((await db.query('SELECT count(*)::int n FROM students')).rows[0].n,24);
  await db.query("SELECT set_config('app.current_tenant_id',$1,false)",[platform]);
  assert.equal((await db.query('SELECT count(*)::int n FROM students')).rows[0].n,0);
  await db.exec('RESET ROLE');
 } finally { await db.close(); }
});
