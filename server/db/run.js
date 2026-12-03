import 'dotenv/config';
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const action = process.argv[2];
if (!['migrate', 'seed'].includes(action)) throw new Error('Usage: node db/run.js migrate|seed');
if (process.env.DB_NAME !== 'skoolharbor') throw new Error('Refusing database other than skoolharbor');
if (action === 'seed' && process.env.ALLOW_SYNTHETIC_SEED !== 'true') throw new Error('Set ALLOW_SYNTHETIC_SEED=true only for a dedicated demo database');
const client = new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT||5432),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,
 ssl: process.env.DB_SSL === 'false' ? false : {rejectUnauthorized:true,...(process.env.DB_SSL_SERVERNAME ? {servername:process.env.DB_SSL_SERVERNAME}:{}),...(process.env.DB_SSL_CA_PATH ? {ca:readFileSync(process.env.DB_SSL_CA_PATH,'utf8')}:{})}});
await client.connect();
try {
 await client.query("SELECT pg_advisory_lock(hashtext('skoolharbor-migrations'))");
 await client.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz DEFAULT now())');
 const dir=fileURLToPath(new URL(action==='migrate'?'./migrations/':'./seeds/',import.meta.url));
 for (const name of readdirSync(dir).filter(n=>/^\d+_.+\.sql$/.test(n)).sort()) {
  const sql=readFileSync(dir+name,'utf8'); const checksum=createHash('sha256').update(sql).digest('hex');
  if(action==='migrate') {
   const old=await client.query('SELECT checksum FROM schema_migrations WHERE name=$1',[name]);
   if(old.rowCount) {if(old.rows[0].checksum!==checksum) throw new Error(`Migration changed: ${name}`);continue;}
  }
  await client.query('BEGIN');
  try {
   await client.query(sql);
   if(action==='migrate') await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[name,checksum]);
   await client.query('COMMIT'); console.log(`Applied ${name}`);
  } catch(e) {await client.query('ROLLBACK');throw e;}
 }
} finally {await client.end();}
