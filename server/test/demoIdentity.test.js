import test from 'node:test';import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';import {readFileSync,readdirSync} from 'node:fs';
import {identityForClaims,selectDemoPersona,loadDemoPersona,redactPublicDemo,isGoogleIdentity} from '../security/demoIdentity.js';
test('federated JIT is idempotent, never email-links privilege, and binds role cookies to one visitor',async()=>{
 process.env.DEMO_AUTH_ENABLED='true';const engine=new PGlite();
 const db={query:async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};}};
 try{
  const dir=new URL('../db/migrations/',import.meta.url);
  for(const name of readdirSync(dir).filter(n=>/^\d+_.+\.sql$/.test(n)).sort())await engine.exec(readFileSync(new URL(name,dir),'utf8'));
  await engine.exec('BEGIN;'+readFileSync(new URL('../db/seeds/001_naiba.sql',import.meta.url),'utf8')+'COMMIT;');
  const claims={iss:'https://test-issuer.example',sub:'stable-google-subject',email:'admin@naiba.example',identities:JSON.stringify([{providerName:'Google',userId:'google-stable-id'}])};
  assert.equal(isGoogleIdentity(claims),true);
  const first=await identityForClaims(db,claims,{provision:true});const second=await identityForClaims(db,claims,{provision:true});
  assert.equal(first.user_id,second.user_id);assert.equal(first.role,'DEMO');assert.notEqual(first.email,claims.email);
  assert.equal((await db.query('SELECT count(*)::int n FROM demo_visitors')).rows[0].n,1);
  assert.equal((await db.query("SELECT role FROM users WHERE email='admin@naiba.example'")).rows[0].role,'SCHOOLADMIN');
  const headers={};const req={db,headers:{}};const res={setHeader:(k,v)=>headers[k]=v};
  const persona=await selectDemoPersona(req,res,second,'SCHOOLADMIN');assert.equal(persona.role,'SCHOOLADMIN');
  assert.match(headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await db.query('SELECT role FROM users WHERE user_id=$1',[second.user_id])).rows[0].role,'DEMO');
  const other=await identityForClaims(db,{...claims,sub:'another-stable-subject'},{provision:true});
  assert.equal(await loadDemoPersona(req,other),null);
  await assert.rejects(selectDemoPersona(req,res,second,'ROOT'),{statusCode:403});
  await assert.rejects(selectDemoPersona(req,res,second,'SUPERADMIN'),{statusCode:403});
  await db.query("UPDATE demo_sessions SET selected_role='SUPERADMIN'");
  assert.equal(await loadDemoPersona(req,second),null);
 }finally{delete process.env.DEMO_AUTH_ENABLED;await engine.close();}
});
test('public responses remove authentication metadata and personal email addresses',()=>{
 const d=redactPublicDemo({email:'private@real-domain.test',cognito_sub:'hidden',nested:{teacher_email:'amina@naiba.example'},when:new Date('2026-12-03')});
 assert.match(d.email,/@ninja.example$/);assert.equal(d.cognito_sub,undefined);assert.equal(d.nested.teacher_email,'amina@ninja.example');assert.ok(d.when instanceof Date);
});
