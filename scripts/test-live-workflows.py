"""Live synthetic workflows; no passwords, tokens or signed URLs in the report."""
import json,uuid,hashlib,ssl,urllib.request,urllib.error,urllib.parse,time
from pathlib import Path
root=Path(__file__).resolve().parents[1];ctx=ssl.create_default_context(cafile='/etc/ssl/cert.pem');sessions=json.loads((root/'credentials/tokens.json').read_text());results=[]
def uid(k):return str(uuid.UUID(hashlib.md5(('skoolharbor-demo:'+k).encode()).hexdigest()))
student=uid('student-record0');section=uid('sectionMATH');unit=uid('unitMATH');task=uid('taskMATH0');marker='Synthetic presentation workflow: clear reasoning and supporting evidence.'
def call(role,path,method='GET',data=None,expected=(200,201),raw=None,ctype=None):
 headers={'Content-Type':ctype or 'application/json'}
 if role:headers['Authorization']='Bearer '+sessions[role]['tokens']['IdToken']
 req=urllib.request.Request('https://api.skoolharbor.com'+path,data=raw if raw is not None else json.dumps(data).encode() if data is not None else None,headers=headers,method=method)
 try:
  with urllib.request.urlopen(req,context=ctx,timeout=60) as r:status=r.status;body=r.read()
 except urllib.error.HTTPError as e:status=e.code;body=e.read()
 try:value=json.loads(body)
 except Exception:value=body
 if status not in expected:
  error={k:value[k] for k in ['error','message','detail'] if isinstance(value,dict) and k in value}
  raise AssertionError(f'{method} {path}: HTTP {status} {error}')
 return value

def check(name,fn):
 try:fn();results.append({'test':name,'passed':True});print('PASS',name,flush=True)
 except Exception as e:results.append({'test':name,'passed':False,'error':str(e)});print('FAIL',name,str(e),flush=True)
def contains(data,text):return text in json.dumps(data)
def recursive(data,key):
 if isinstance(data,dict):
  if key in data:return data[key]
  for value in data.values():
   found=recursive(value,key)
   if found is not None:return found
 if isinstance(data,list):
  for value in data:
   found=recursive(value,key)
   if found is not None:return found
 return None

def grade():
 call('teacher1',f'/teacher/grades/tasks/{task}/students/{student}','PUT',{'score_raw':87,'feedback':marker})
 for role,path in [('teacher1',f'/teacher/grades/tasks/{task}/gradebook'),('admin',f'/schooladmin/tasks/{task}/submissions/all'),('student0',f'/student/tasks/{task}/feedback'),('guardian0',f'/guardian/tasks/{task}?student_id={student}')]:
  value=call(role,path);assert contains(value,marker),role+' cannot see persisted teacher feedback'
check('Teacher grade persists and is visible to administrator, student and linked guardian',grade)

def attendance():
 call('teacher1',f'/teacher/classes/{section}/attendance','POST',{'date':'2026-12-03','records':[{'student_id':student,'status':'LATE','remark':'Synthetic presentation attendance check'}]})
 value=call('teacher1',f'/teacher/classes/{section}/attendance?date=2026-12-03');assert contains(value,'LATE')
 value=call('guardian0',f'/guardian/students/{student}/attendance?from=2026-12-01&to=2026-12-31');assert contains(value,'LATE')
check('Attendance update persists across teacher and guardian portals',attendance)

def calendar():
 title='Synthetic presentation calendar check'
 payload={'title':title,'description':'Fictional workflow validation','location':'Naiba demonstration hall','start_at':'2026-12-10T10:00:00Z','end_at':'2026-12-10T11:00:00Z','audience_type':'ALL_SCHOOL'}
 value=call('admin','/schooladmin/calendar/events','POST',payload);event=recursive(value,'event_id');assert event
 try:
  for role,path in [('student0','/student/events?month=2026-12'),('guardian0','/guardian/calendar?month=2026-12')]:assert contains(call(role,path),title),role
  payload['title']=title+' updated';call('admin',f'/schooladmin/calendar/events/{event}','PUT',payload)
 finally:call('admin',f'/schooladmin/calendar/events/{event}','DELETE',expected=(200,204))
check('School calendar create/read/update/delete reaches student and guardian',calendar)

def messages():
 value=call('teacher1','/teacher/messages/threads','POST',{'section_id':section,'mode':'PM','target':'STUDENTS','student_ids':[student],'body':'Synthetic demonstration: please review your mathematics feedback.','body_format':'PLAIN'})
 thread=recursive(value,'thread_id');assert thread
 assert contains(call('student0',f'/student/messages/threads/{thread}'),'Synthetic demonstration')
 reply='Synthetic student reply: I reviewed the feedback and will add examples.'
 call('student0',f'/student/messages/threads/{thread}/messages','POST',{'body':reply,'body_format':'PLAIN'})
 assert contains(call('teacher1',f'/teacher/messages/threads/{thread}'),reply)
check('Teacher and student exchange persistent messages',messages)

def taskcrud():
 body={'title':'Synthetic temporary workflow assessment','type':'FORMATIVE','weight':1,'due_at':'2026-12-09T12:00:00Z','description':'Temporary CRUD test fixture','allow_dropbox_submission':True}
 value=call('teacher1',f'/teacher/units/{unit}/tasks','POST',body);id=recursive(value,'task_id');assert id
 try:
  body['title']='Synthetic temporary workflow assessment updated'
  call('teacher1',f'/teacher/units/{unit}/tasks/{id}','PUT',body)
  assert contains(call('student0',f'/student/tasks/{id}'),'updated')
 finally:call('teacher1',f'/teacher/units/{unit}/tasks/{id}','DELETE',expected=(200,204))
check('Teacher assessment create/update/delete persists and reaches enrolled student',taskcrud)

def upload():
 target=uid('taskMATH1');boundary='Naiba'+uuid.uuid4().hex;pdf=(root/'client/public/demo/sample-submission.pdf').read_bytes()
 body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="synthetic-presentation-reflection.pdf"\r\nContent-Type: application/pdf\r\n\r\n').encode()+pdf+f'\r\n--{boundary}--\r\n'.encode()
 value=call('student0',f'/student/tasks/{target}/submission','POST',raw=body,ctype='multipart/form-data; boundary='+boundary)
 submission=recursive(value,'submission_id');assert submission
 links=call('admin',f'/schooladmin/submissions/{submission}/signed-urls')
 url=recursive(links,'view_url') or recursive(links,'url') or recursive(links,'file_url')
 if not url:
  def urls(v):
   if isinstance(v,str) and v.startswith('https://'):return [v]
   if isinstance(v,dict):return sum([urls(x) for x in v.values()],[])
   if isinstance(v,list):return sum([urls(x) for x in v],[])
   return []
  choices=urls(links);url=choices[0] if choices else None
 assert url,'No authorized signed download returned'
 with urllib.request.urlopen(url,context=ctx,timeout=45) as r:assert r.read().startswith(b'%PDF')
 call('teacher1',f'/teacher/grades/submissions/{submission}','PUT',{'score_raw':88,'feedback':'Synthetic submission reviewed through the deployed workflow.','is_locked':True})
 call('student0',f'/student/tasks/{target}/submission/{submission}','DELETE',expected=(400,403,409,423))
check('Student PDF upload, administrator private download, teacher grading and locked-delete rejection',upload)

def reports():
 value=call('student0',f'/student/reports/{uid("report0")}/signed-url');url=recursive(value,'url') or recursive(value,'signed_url')
 assert url,'Student report download missing'
 with urllib.request.urlopen(url,context=ctx,timeout=45) as r:assert r.read().startswith(b'%PDF')
 value=call('guardian0',f'/guardian/grades/admin-reports/{uid("report0")}/signed-url');assert recursive(value,'url') or recursive(value,'signed_url')
check('Student and guardian report downloads use authorized private S3 access',reports)

def deny():
 for role,path in [(None,'/schooladmin/users'),('student0','/superadmin/tenants'),('guardian0','/schooladmin/users'),('teacher1',f'/teacher/classes/{uid("sectionSCI")}'),('guardian0',f'/guardian/students/{uid("student-record1")}/profile')]:call(role,path,expected=(401,403,404))
 values=call('admin',f'/schooladmin/users?tenant_id={uid("platform")}');assert not contains(values,'platform.admin@naiba.example')
check('Missing token, wrong roles, another teacher class, another guardian child and tenant override are rejected',deny)
(root/'docs/deployed-workflow-results.json').write_text(json.dumps({'environment':'Deployed AWS application, genuine Cognito authentication','results':results},indent=2)+'\n')
print(sum(x['passed'] for x in results),'/',len(results),'workflow groups passed')
