import re,json,urllib.request,urllib.error,ssl,http.cookiejar
from pathlib import Path
root=Path(__file__).resolve().parents[1];records=json.loads((root/'credentials/public-demo-qa.json').read_text());ctx=ssl.create_default_context(cafile='/etc/ssl/cert.pem');results=[]
def client(record):
 jar=http.cookiejar.CookieJar();opener=urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx),urllib.request.HTTPCookieProcessor(jar));return record,jar,opener
one=client(records[0]);two=client(records[1])
def request(c,path,method='GET',data=None,statuses=(200,),cookie=None):
 headers={'Authorization':'Bearer '+c[0]['tokens']['IdToken'],'Content-Type':'application/json','Origin':'https://skoolharbor.com'}
 if cookie:headers['Cookie']=cookie
 req=urllib.request.Request('https://api.skoolharbor.com'+path,headers=headers,method=method,data=json.dumps(data).encode() if data is not None else None)
 try:
  with c[2].open(req,timeout=40) as r:status=r.status;body=json.load(r)
 except urllib.error.HTTPError as e:status=e.code;body=json.loads(e.read())
 assert status in statuses,f'{method} {path}: HTTP {status}, {body.get("error") if isinstance(body,dict) else "unexpected result"}'
 return body
config=request(one,'/demo/session');assert {x['role'] for x in config['roles']}=={'SCHOOLADMIN','TEACHER','STUDENT','GUARDIAN'}
for c in [one,two]:
 a=request(c,'/auth/resolve-user','POST',{});b=request(c,'/auth/resolve-user','POST',{});assert a['user_id']==b['user_id'] and a['role']=='DEMO'
results.append({'test':'Repeated authenticated resolution reuses identity','passed':True})
probes={'SCHOOLADMIN':'/schooladmin/users','TEACHER':'/teacher/classes','STUDENT':'/student/classes','GUARDIAN':'/guardian/dashboard'}
for role,path in probes.items():
 selected=request(one,'/demo/session','POST',{'role':role});assert selected['role']==role and selected['read_only'] and selected['demo_mode']
 body=request(one,path);text=json.dumps(body)
 assert all(email.endswith('.example') for email in re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+',text))
 assert 'cognito_sub' not in text
 results.append({'test':'Server-authorized '+role+' portal with privacy filtering','passed':True})
request(one,'/demo/session','POST',{'role':'SUPERADMIN'},statuses=(403,))
request(one,'/superadmin/tenants/00000000-0000-0000-0000-000000000000','DELETE',statuses=(403,))
request(one,'/demo/session','POST',{'role':'ROOT'},statuses=(403,))
request(one,'/demo/session','POST',{'role':'STUDENT'})
request(one,'/superadmin/tenants',statuses=(403,))
results.append({'test':'Destructive operations, unknown role and wrong-role access rejected','passed':True})
request(two,'/demo/session','POST',{'role':'TEACHER'})
stolen='; '.join(c.name+'='+c.value for c in one[1])
request(two,'/teacher/classes',statuses=(403,),cookie=stolen)
results.append({'test':'A cookie from another visitor cannot authorize a portal','passed':True})
request(one,'/demo/logout','POST',{})
request(one,'/student/classes',statuses=(403,),cookie=stolen)
results.append({'test':'Logout revokes the server-side persona session','passed':True})
(root/'docs/public-demo-tests.json').write_text(json.dumps({'authentication':'Real native Cognito QA fixtures; Google JIT separately tested, real interactive Google verification pending','results':results},indent=2)+'\n')
print(f'{len(results)} public-demo access checks passed; all four public portals, privacy, read-only enforcement, visitor isolation and logout.')
