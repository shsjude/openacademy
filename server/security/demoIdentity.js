import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const config=JSON.parse(readFileSync(new URL('../db/demo-personas.json',import.meta.url),'utf8'));
export const demoEnabled=()=>process.env.DEMO_AUTH_ENABLED==='true';
export const roleLabels={SCHOOLADMIN:'School Administrator',TEACHER:'Teacher',STUDENT:'Student',GUARDIAN:'Parent / Guardian'};
export const dashboards={SUPERADMIN:'/superadmin/dashboard',SCHOOLADMIN:'/schooladmin/dashboard',TEACHER:'/teacher/dashboard',STUDENT:'/student/dashboard',GUARDIAN:'/guardian/dashboard'};
export function isGoogleIdentity(claims){
 let identities=claims?.identities;
 if(typeof identities==='string'){try{identities=JSON.parse(identities);}catch{identities=[];}}
 return Array.isArray(identities)&&identities.some(x=>x.providerName==='Google'&&x.userId);
}
export async function identityForClaims(db,claims,{provision=false}={}){
 // Identity binding always uses the validated Cognito subject, never email matching.
 let r=await db.query('SELECT u.*,t.name tenant_name FROM users u JOIN tenants t ON t.tenant_id=u.tenant_id WHERE u.cognito_sub=$1',[claims.sub]);
 // Native, administrator-created accounts may bind an unbound application row
 // only with a verified email AND an independently assigned matching Cognito group.
 // Federated identities are excluded from this compatibility path entirely.
 if(!r.rowCount&&!claims.identities&&claims.token_use==='id'&&claims.email_verified===true&&Array.isArray(claims['cognito:groups'])){
  const groups=claims['cognito:groups'].map(v=>String(v).toUpperCase().replaceAll('-','_'));
  if(groups.includes('SCHOOL_ADMIN'))groups.push('SCHOOLADMIN');
  const candidate=await db.query('SELECT user_id,role FROM users WHERE lower(email)=lower($1) AND cognito_sub IS NULL AND is_active=true',[claims.email||'']);
  if(candidate.rowCount===1&&groups.includes(candidate.rows[0].role)&&candidate.rows[0].role!=='DEMO'){
   await db.query('UPDATE users SET cognito_sub=$1 WHERE user_id=$2 AND cognito_sub IS NULL',[claims.sub,candidate.rows[0].user_id]);
   r=await db.query('SELECT u.*,t.name tenant_name FROM users u JOIN tenants t ON t.tenant_id=u.tenant_id WHERE u.cognito_sub=$1',[claims.sub]);
  }
 }
 if(!r.rowCount&&provision&&demoEnabled()&&isGoogleIdentity(claims)){
  const email='visitor-'+createHash('sha256').update(claims.iss+'|'+claims.sub).digest('hex').slice(0,32)+'@visitors.skoolharbor.example';
  r=await db.query(`INSERT INTO users(tenant_id,role,email,first_name,last_name,full_name,cognito_sub,is_active)
   VALUES($1,'DEMO',$2,'Demo','Visitor','Demo Visitor',$3,true)
   ON CONFLICT(cognito_sub) DO UPDATE SET cognito_sub=EXCLUDED.cognito_sub RETURNING *`,[config.school_tenant_id,email,claims.sub]);
  const user=r.rows[0];
  await db.query(`INSERT INTO demo_visitors(user_id,issuer,subject,provider) VALUES($1,$2,$3,'Google') ON CONFLICT(issuer,subject) DO UPDATE SET last_login_at=now()`,[user.user_id,claims.iss,claims.sub]);
  user.tenant_name='International School of Ninja';
 }
 if(!r.rowCount)return null;
 const user=r.rows[0];
 if(user.is_active===false)throw Object.assign(new Error('Account disabled'),{statusCode:403});
 if(demoEnabled()){
  const visitor=await db.query('SELECT visitor_id,provider FROM demo_visitors WHERE user_id=$1 AND issuer=$2 AND subject=$3',[user.user_id,claims.iss,claims.sub]);
  if(visitor.rowCount)user.demo_visitor=visitor.rows[0];
  // Recover safely after a process failure between the idempotent user/visitor inserts.
  else if(user.role==='DEMO'&&provision&&isGoogleIdentity(claims)){
   const created=await db.query(`INSERT INTO demo_visitors(user_id,issuer,subject,provider) VALUES($1,$2,$3,'Google') ON CONFLICT(issuer,subject) DO UPDATE SET last_login_at=now() RETURNING visitor_id,provider`,[user.user_id,claims.iss,claims.sub]);
   user.demo_visitor=created.rows[0];
  }
 }
 return user;
}
const cookieName='__Host-skoolharbor-demo';
export const digestToken=t=>createHash('sha256').update(t).digest('hex');
function cookieToken(req){
 const entry=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='));
 const token=entry?.slice(cookieName.length+1)||'';
 return /^[A-Za-z0-9_-]{43}$/.test(token)?token:null;
}
export async function loadDemoPersona(req,identity){
 const token=cookieToken(req);if(!token||!identity.demo_visitor)return null;
 const session=await req.db.query('SELECT selected_role FROM demo_sessions WHERE visitor_id=$1 AND token_hash=$2 AND expires_at>now()',[identity.demo_visitor.visitor_id,digestToken(token)]);
 if(!session.rowCount)return null;
 const role=session.rows[0].selected_role;if(!Object.hasOwn(roleLabels,role))return null;const id=config.personas[role];if(!id)return null;
 const persona=await req.db.query('SELECT u.*,t.name tenant_name FROM users u JOIN tenants t ON t.tenant_id=u.tenant_id WHERE u.user_id=$1 AND u.role=$2 AND u.is_active=true',[id,role]);
 const user=persona.rows[0]||null;
 if(user){
  await req.db.query("SELECT set_config('app.current_tenant_id',$1,false)",[user.tenant_id]);
  if(role==='GUARDIAN')user.guardian_id=(await req.db.query('SELECT guardian_id FROM guardians WHERE tenant_id=$1 AND user_id=$2',[user.tenant_id,user.user_id])).rows[0]?.guardian_id||null;
  if(role==='STUDENT')user.student_id=(await req.db.query('SELECT student_id FROM students WHERE tenant_id=$1 AND user_id=$2',[user.tenant_id,user.user_id])).rows[0]?.student_id||null;
 }
 return user;
}
export async function selectDemoPersona(req,res,identity,role){
 if(!identity.demo_visitor||!Object.hasOwn(roleLabels,role)||!Object.hasOwn(config.personas,role))throw Object.assign(new Error('Invalid demonstration portal'),{statusCode:403});
 const token=randomBytes(32).toString('base64url');
 await req.db.query('DELETE FROM demo_sessions WHERE expires_at<=now()');
 const prior=cookieToken(req);
 if(prior)await req.db.query('DELETE FROM demo_sessions WHERE visitor_id=$1 AND token_hash=$2',[identity.demo_visitor.visitor_id,digestToken(prior)]);
 await req.db.query(`DELETE FROM demo_sessions WHERE session_id IN (SELECT session_id FROM demo_sessions WHERE visitor_id=$1 ORDER BY created_at DESC OFFSET 7)`,[identity.demo_visitor.visitor_id]);
 await req.db.query(`INSERT INTO demo_sessions(visitor_id,token_hash,selected_role,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')`,[identity.demo_visitor.visitor_id,digestToken(token),role]);
 res.setHeader('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800`);
 req.headers.cookie=`${cookieName}=${token}`;
 return loadDemoPersona(req,identity);
}
export async function endDemoSession(req,res){
 const token=cookieToken(req);
 if(token&&req.authIdentity?.demo_visitor)await req.db.query('DELETE FROM demo_sessions WHERE visitor_id=$1 AND token_hash=$2',[req.authIdentity.demo_visitor.visitor_id,digestToken(token)]);
 res.setHeader('Set-Cookie',`${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}
export function publicUser(user,{demo=false}={}){
 return {user_id:user.user_id,tenant_id:user.tenant_id,role:user.role,full_name:user.full_name,school:user.tenant_name||'International School of Ninja',avatar_url:user.avatar_url||null,guardian_id:user.guardian_id||null,student_id:user.student_id||null,dashboard:demo?dashboards[user.role]:(dashboards[user.role]||'/demo'),demo_mode:demo,read_only:demo};
}
export function redactPublicDemo(value){
 if(Array.isArray(value))return value.filter(item=>!(item&&typeof item==='object'&&item.role==='DEMO')).map(redactPublicDemo);
 if(!value||typeof value!=='object'||value instanceof Date||Buffer.isBuffer(value))return value;
 const out={};
 for(const [k,v] of Object.entries(value)){
  if(/^(cognito_sub|oidc_sub|password|password_hash|access_token|refresh_token|client_secret|token_hash)$/i.test(k))continue;
  if(typeof v==='string'&&/email/i.test(k)&&v.includes('@')){
   out[k]=v.endsWith('.example')?v.replace(/naiba/gi,'ninja'):'demo-'+createHash('sha256').update(v.toLowerCase()).digest('hex').slice(0,8)+'@ninja.example';
  }else out[k]=redactPublicDemo(v);
 }
 return out;
}
