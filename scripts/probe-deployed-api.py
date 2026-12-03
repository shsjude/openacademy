"""Exercise deployed GET routes with real role JWTs; logs statuses, never tokens."""
import json,re,ssl,urllib.request,urllib.error,urllib.parse,hashlib,uuid,concurrent.futures
from pathlib import Path
root=Path(__file__).resolve().parents[1];ctx=ssl.create_default_context(cafile='/etc/ssl/cert.pem')
accounts=json.loads((root/'credentials/tokens.json').read_text())
def uid(k):return str(uuid.UUID(hashlib.md5(('skoolharbor-demo:'+k).encode()).hexdigest()))
params={'sectionid':uid('sectionMATH'),'section_id':uid('sectionMATH'),'studentid':uid('student-record0'),'student_id':uid('student-record0'),'userid':uid('student0'),'user_id':uid('student0'),'unitid':uid('unitMATH'),'taskid':uid('taskMATH0'),'submissionid':uid('submissionMATH00'),'reportid':uid('report0'),'threadid':uid('thread'),'messageid':uid('message1'),'notificationid':uid('notification0'),'eventid':uid('event'),'incidentid':uid('incident'),'tenantid':uid('naiba'),'classid':uid('classMATH'),'termnumber':'1'}
queries={'tenant_id':uid('naiba'),'academic_year':'2026-2027','academicYear':'2026-2027','month':'2026-12','date':'2026-12-03','from':'2026-11-01T00:00:00Z','to':'2026-12-31T23:59:59Z','student_id':uid('student-record0'),'year_level':'Grade 7','section_id':uid('sectionMATH'),'sectionId':uid('sectionMATH'),'term_number':'1','termNumber':'1','term':'TERM_1_TERM','q':'Jude','scope':'SECTION','reportType':'TERM','report_type':'TERM'}
files={
'superadmin.js':('platform-admin','/superadmin'),'schooladmin.js':('admin','/schooladmin'),'schooladminSections.js':('admin','/schooladmin'),'schooladminCalendar.js':('admin','/schooladmin'),'schoolAdminUnitPlanning.js':('admin','/schooladmin'),'schooladminTaskSubmissions.js':('admin','/schooladmin'),'schooladminreport.js':('admin','/schooladmin/reports'),
 'teacherAttendance.js':('teacher1','/teacher'),'teacherTimetable.js':('teacher1','/teacher'),'teacherCalendar.js':('teacher1','/teacher'),'teacherGrades.js':('teacher1','/teacher/grades'),'teacherCatalog.js':('teacher1','/teacher'),'teacherMessages.js':('teacher1','/teacher/messages'),
 'student.js':('student0','/student'),'studentTimetable.js':('student0','/student'),'studentreport.js':('student0','/student/reports'),'studentMessages.js':('student0','/student/messages'),
 'guardian.js':('guardian0','/guardian'),'guardianMessages.js':('guardian0','/guardian/messages')}
def request(role,path,method='GET',body=None):
 req=urllib.request.Request('https://api.skoolharbor.com'+path,data=json.dumps(body).encode() if body is not None else None,method=method,headers={'Authorization':'Bearer '+accounts[role]['tokens']['IdToken'],'Content-Type':'application/json'})
 try:
  with urllib.request.urlopen(req,context=ctx,timeout=45) as r:return r.status,r.read()
 except urllib.error.HTTPError as e:return e.code,e.read()
 except Exception as e:return 0,str(e).encode()
def probe(item):
 role,path=item;status,body=request(role,path+'?'+urllib.parse.urlencode(queries))
 result={'role':role,'path':path,'status':status}
 if role=='student0' and path=='/student/messages/threads/'+uid('thread'):
  result['expected_status']=403
 if status>=400 or not status:
  try:
   d=json.loads(body);result['error']={k:d[k] for k in ['error','message','detail'] if k in d}
  except Exception:result['error']=body.decode(errors='replace')[:180]
 return result
items=set()
for r in json.loads((root/'docs/source-inventory.json').read_text())['routes']:
 f=Path(r['file']).name
 if r['method']!='GET' or f not in files or '__ping' in r['path']:continue
 role,prefix=files[f];p=r['path'];unknown=False
 def repl(m):
  global unknown
  v=params.get(m[1].lower())
  if not v:unknown=True;return m[0]
  return v
 p=re.sub(r':([A-Za-z_]+)',repl,p)
 if not unknown:items.add((role,prefix+p))
for role,prefix in [('teacher1','teacher'),('student0','student'),('guardian0','guardian')]:
 for suffix in ['unread-count','latest']:items.add((role,f'/{prefix}/notifications/{suffix}'))
results=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for result in pool.map(probe,sorted(items)):results.append(result)
(root/'docs/deployed-api-probes.json').write_text(json.dumps({'environment':'Deployed AWS API, genuine Cognito JWTs','results':results},indent=2)+'\n')
errors=[x for x in results if (x['status']>=400 and x['status']!=x.get('expected_status')) or not x['status']]
print(f'{len(results)} deployed GET probes; {len(results)-len(errors)} successful; {len(errors)} require review')
for e in errors:print(json.dumps(e))
