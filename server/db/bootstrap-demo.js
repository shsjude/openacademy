// Migration-owner only; never run through an HTTP route.
import 'dotenv/config';
import pg from 'pg';
import {readFileSync} from 'node:fs';
if(process.env.DB_NAME!=='skoolharbor'||!process.env.APP_DB_PASSWORD)throw new Error('Missing dedicated demo initialization settings');
const db=new pg.Client({host:process.env.DB_HOST,port:5432,database:'skoolharbor',user:process.env.DB_USER,password:process.env.DB_PASSWORD,ssl:{rejectUnauthorized:true,ca:readFileSync(process.env.DB_SSL_CA_PATH,'utf8')}});
await db.connect();try{
 await db.query('BEGIN');
 const exists=await db.query("SELECT 1 FROM pg_roles WHERE rolname='skoolharbor_app'");
 await db.query(`${exists.rowCount?'ALTER':'CREATE'} ROLE skoolharbor_app LOGIN PASSWORD ${pg.escapeLiteral(process.env.APP_DB_PASSWORD)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
 await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
 await db.query('GRANT CONNECT ON DATABASE skoolharbor TO skoolharbor_app');
 await db.query('GRANT USAGE ON SCHEMA public TO skoolharbor_app');
 await db.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO skoolharbor_app');
 await db.query('REVOKE ALL ON schema_migrations FROM skoolharbor_app');
 await db.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO skoolharbor_app');
 await db.query('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO skoolharbor_app');
 const fixture=JSON.parse(readFileSync(process.env.FIXTURE_METADATA_PATH||'/run/skoolharbor/fixture-metadata.json','utf8'));
 for(const a of fixture){
  if(a.kind==='unit')await db.query('UPDATE unit_plan_documents SET byte_size=$1,etag=$2 WHERE tenant_id=$3 AND unit_id=$4',[a.size,a.etag,a.tenant_id,a.unit_id]);
  if(a.kind==='submission')await db.query('UPDATE task_submissions SET file_size=$1 WHERE tenant_id=$2 AND file_key=$3',[a.size,a.tenant_id,a.key]);
 }
 await db.query('COMMIT');console.log('Restricted runtime role and fixture metadata configured.');
}catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();}
