// Deployment identity only: verified TLS through the scoped SSM tunnel.
import fs from 'node:fs';import {createRequire} from 'node:module';import {spawnSync} from 'node:child_process';
const root=new URL('../',import.meta.url);const require=createRequire(new URL('../server/package.json',import.meta.url));const pg=require('pg');
const owner=JSON.parse(fs.readFileSync(new URL('credentials/deployment-owner.json',root),'utf8'));
const env={...process.env,DB_HOST:'127.0.0.1',DB_PORT:'15432',DB_NAME:'skoolharbor',DB_USER:owner.username,DB_PASSWORD:owner.password,DB_SSL:'true',DB_SSL_SERVERNAME:'skoolharbor-demo.c4tk6gmein5l.us-east-1.rds.amazonaws.com',DB_SSL_CA_PATH:new URL('credentials/rds-ca.pem',root).pathname};
const result=spawnSync(process.execPath,['db/run.js','migrate'],{cwd:new URL('server/',root),env,stdio:['ignore','pipe','pipe'],encoding:'utf8'});
if(result.status!==0){console.error(result.stderr);process.exitCode=1;}else{
 console.log(result.stdout.trim());
 const db=new pg.Client({host:env.DB_HOST,port:15432,database:env.DB_NAME,user:owner.username,password:owner.password,ssl:{rejectUnauthorized:true,servername:env.DB_SSL_SERVERNAME,ca:fs.readFileSync(env.DB_SSL_CA_PATH,'utf8')}});
 await db.connect();try{await db.query('GRANT SELECT,INSERT,UPDATE,DELETE ON demo_visitors,demo_sessions TO skoolharbor_app');console.log('Granted only required authentication-table DML to the runtime role.');}finally{await db.end();}
}
