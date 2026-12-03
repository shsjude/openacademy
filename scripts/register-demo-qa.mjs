import fs from 'node:fs';import {createRequire} from 'node:module';
const require=createRequire(new URL('../server/package.json',import.meta.url));const pg=require('pg');const root=new URL('../',import.meta.url);
const runtime=JSON.parse(fs.readFileSync(new URL('credentials/runtime.json',root),'utf8'));const owner={username:runtime.DB_USER,password:runtime.DB_PASSWORD};const records=JSON.parse(fs.readFileSync(new URL('credentials/public-demo-qa.json',root),'utf8'));const config=JSON.parse(fs.readFileSync(new URL('server/db/demo-personas.json',root),'utf8'));
const db=new pg.Client({host:'127.0.0.1',port:15432,database:'skoolharbor',user:owner.username,password:owner.password,connectionTimeoutMillis:10000,ssl:{rejectUnauthorized:true,servername:'skoolharbor-demo.c4tk6gmein5l.us-east-1.rds.amazonaws.com',ca:fs.readFileSync(new URL('credentials/rds-ca.pem',root),'utf8')}});
await db.connect();try{
 await db.query('BEGIN');
 for(const a of records){
  const issuer='https://cognito-idp.us-east-1.amazonaws.com/us-east-1_mWPEZPfJ5';
  const r=await db.query(`INSERT INTO users(tenant_id,role,email,first_name,last_name,full_name,cognito_sub,is_active) VALUES($1,'DEMO',$2,'Demo','Visitor','Demo Visitor QA',$3,true) ON CONFLICT(cognito_sub) DO UPDATE SET cognito_sub=EXCLUDED.cognito_sub RETURNING user_id`,[config.school_tenant_id,a.email,a.sub]);
  await db.query(`INSERT INTO demo_visitors(user_id,issuer,subject,provider) VALUES($1,$2,$3,'TEST_FIXTURE') ON CONFLICT(issuer,subject) DO NOTHING`,[r.rows[0].user_id,issuer,a.sub]);
 }
 await db.query('COMMIT');console.log('Registered two explicitly synthetic native TEST_FIXTURE visitors; no Google activity fabricated.');
} catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();}
