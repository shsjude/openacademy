// Apply only to a dedicated SkoolHarbor database, using migration-owner credentials.
import 'dotenv/config';
import pg from 'pg';
import {readFileSync} from 'node:fs';
if(process.env.DB_NAME!=='skoolharbor')throw new Error('Unexpected database');
const data=JSON.parse(readFileSync(process.env.DEMO_IDENTITIES_PATH || new URL('../../credentials/demo-accounts.json',import.meta.url),'utf8'));
const c=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT||5432),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,
 ssl:process.env.DB_SSL==='false'?false:{rejectUnauthorized:true,ca:readFileSync(process.env.DB_SSL_CA_PATH,'utf8')}});
await c.connect();try{
 await c.query('BEGIN');
 for(const a of data.accounts){
  const r=await c.query('UPDATE users SET email=$1,cognito_sub=$2 WHERE user_id=$3 AND tenant_id=$4 AND role=$5',[a.email,a.cognito_sub,a.user_id,a.tenant_id,a.role]);
  if(r.rowCount!==1)throw new Error('Missing or mismatched seeded identity');
 }
 await c.query('COMMIT');console.log(`Linked ${data.accounts.length} identities.`);
}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}
