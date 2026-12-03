"""Generate deterministic, reviewed synthetic fixtures and vector avatars; no real photos."""
from pathlib import Path
import hashlib,json,html
root=Path(__file__).resolve().parents[1]
def uid(key):return str(__import__('uuid').UUID(hashlib.md5(('skoolharbor-demo:'+key).encode()).hexdigest()))
def q(v):
 if v is None:return 'NULL'
 if isinstance(v,bool):return 'true' if v else 'false'
 if isinstance(v,(int,float)):return str(v)
 return "'"+str(v).replace("'","''")+"'"
lines=['-- Clearly identified synthetic fixtures for International School of Ninja.', '-- No production audit history or external integration activity is fabricated.', "SELECT set_config('app.synthetic_fixture','true',true);"]
def insert(table,**cols):lines.append('INSERT INTO '+table+' ('+','.join(cols)+') VALUES ('+','.join(q(v) for v in cols.values())+') ON CONFLICT DO NOTHING;')
T=uid('naiba');P=uid('platform')
insert('tenants',tenant_id=T,name='International School of Ninja',code='NINJA-DEMO')
insert('tenants',tenant_id=P,name='SkoolHarbor Demonstration Administration',code='SUPERADMIN')
lines.append("SELECT set_config('app.current_tenant_id',"+q(T)+",true);")
people=[('admin','Jude','Adenuga','SCHOOLADMIN','admin@naiba.example'),('platform-admin','Amara','Okonkwo','SUPERADMIN','platform.admin@naiba.example'),('teacher1','Amina','Bello','TEACHER','amina.bello@naiba.example'),('teacher2','Daniel','Mensah','TEACHER','daniel.mensah@naiba.example'),('teacher3','Linh','Tran','TEACHER','linh.tran@naiba.example'),('teacher4','Sofia','Alvarez','TEACHER','sofia.alvarez@naiba.example')]
names=[('Jude','Adenuga'),('Zara','Okafor'),('Kwame','Boateng'),('Mei','Chen'),('Aisha','Diallo'),('Noah','Williams'),('Anika','Patel'),('Mateo','Silva'),('Chiamaka','Obi'),('Yusuf','Hassan'),('Lena','Schmidt'),('Arjun','Rao'),('Sade','Adebayo'),('Kojo','Owusu'),('Hana','Kim'),('Leila','Abbas'),('Tariro','Moyo'),('Emmanuel','Nwosu'),('Fatima','Sow'),('Isabella','Costa'),('Oluwaseun','Balogun'),('Maya','Singh'),('Tenzin','Dorji'),('Nadia','Ibrahim')]
parents=['Jude','Ngozi','Akosua','Wei','Mariam','Grace','Priya','Ana','Ifeoma','Salma','Clara','Dev','Bisi','Abena','Min','Rania','Rudo','Ada','Aminata','Lucia','Tola','Kavita','Pema','Samira']
for i,(first,last) in enumerate(names):
 people.append((f'student{i}',first,last,'STUDENT','student@naiba.example' if i==0 else f'{first.lower()}.{last.lower()}@students.naiba.example'))
 people.append((f'guardian{i}',parents[i],last,'GUARDIAN','guardian@naiba.example' if i==0 else f'guardian.{i+1:02}@naiba.example'))
avatars=root/'client/public/demo/avatars';avatars.mkdir(parents=True,exist_ok=True)
for key,first,last,role,email in people:
 tenant=P if role=='SUPERADMIN' else T
 insert('users',user_id=uid(key),tenant_id=tenant,role=role,email=email.lower(),first_name=first,last_name=last,full_name=first+' '+last,avatar_url='/demo/avatars/'+key+'.svg')
 color=['#1e40af','#065f46','#7c2d12','#5b21b6'][int(hashlib.md5(key.encode()).hexdigest()[:2],16)%4]
 (avatars/(key+'.svg')).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" role="img" aria-label="Synthetic avatar for {html.escape(first+" "+last)}"><rect width="128" height="128" rx="64" fill="{color}"/><text x="64" y="79" text-anchor="middle" font-family="Arial,sans-serif" font-size="45" fill="white">{first[0]+last[0]}</text></svg>\n')
 if role=='TEACHER':insert('teachers',teacher_id=uid('teacher-record:'+key),tenant_id=T,user_id=uid(key))
for i,(first,last) in enumerate(names):
 insert('students',student_id=uid(f'student-record{i}'),tenant_id=T,user_id=uid(f'student{i}'),student_no=f'NAI-2026-{i+1:03}',year_level='Grade 7',entry_year=2026,active=True)
 insert('guardians',guardian_id=uid(f'guardian-record{i}'),tenant_id=T,user_id=uid(f'guardian{i}'),phone=f'+1-202-555-{100+i:04}',occupation=['Architect','Librarian','Engineer','Designer'][i%4],address=f'{i+1} Fictional Harbour Road, Naiba (synthetic)')
 insert('student_guardians',tenant_id=T,student_id=uid(f'student-record{i}'),guardian_id=uid(f'guardian-record{i}'))
 insert('student_health_profiles',tenant_id=T,student_id=uid(f'student-record{i}'),notes='Synthetic demonstration profile; no real medical data.',allergies='None recorded (synthetic fixture)')
for n,start,end in [(1,'2026-09-01','2026-12-18'),(2,'2027-01-11','2027-04-02'),(3,'2027-04-19','2027-07-09')]:
 insert('school_terms',tenant_id=T,academic_year='2026-2027',term_number=n,name=f'Term {n}',start_date=start,end_date=end,is_current=n==1)
for n in range(1,7):insert('school_period_templates',period_template_id=uid(f'period{n}'),tenant_id=T,academic_year='2026-2027',name=f'Period {n}',display_order=n,start_time=f'{7+n:02}:00',end_time=f'{7+n:02}:50',is_break=False)
insert('curriculums',curriculum_id=uid('curriculum'),tenant_id=T,name='Ninja Demonstration Curriculum',version='2026')
for j,(code,subject,unit_title) in enumerate([('MATH','Mathematics','Patterns and proportional reasoning'),('ENG','English','Stories across cultures'),('SCI','Science','Water and living systems'),('HUM','Humanities','Communities and place')]):
 subjectid=uid('subject'+code);sectionid=uid('section'+code);unitid=uid('unit'+code);teacher=uid(f'teacher{j+1}')
 insert('subjects',subject_id=subjectid,tenant_id=T,curriculum_id=uid('curriculum'),code=code,name=subject)
 insert('classes',class_id=uid('class'+code),tenant_id=T,name='Grade 7 '+subject,year_level='Grade 7',subject_id=subjectid)
 insert('sections',section_id=sectionid,tenant_id=T,class_id=uid('class'+code),teacher_user_id=teacher,code='G7A-'+code,academic_year='2026-2027')
 insert('standards',standard_id=uid('standard'+code),tenant_id=T,subject_id=subjectid,code=code+'-7.1',title='Apply knowledge to practical questions',description='Original synthetic curriculum standard for demonstration.')
 insert('strands',strand_id=uid('strand'+code),tenant_id=T,standard_id=uid('standard'+code),code=code+'-7.1a',title='Explain and evaluate',description='Explain reasoning using examples and evidence.')
 insert('units',unit_id=unitid,tenant_id=T,section_id=sectionid,title=unit_title,academic_year='2026-2027',term_number=1,start_date='2026-11-02',end_date='2026-12-18',overview='An original synthetic unit connecting classroom learning to everyday questions.',unit_objectives=json.dumps(['Explain key ideas','Apply knowledge','Reflect on progress']),key_concepts=json.dumps(['Connections','Evidence']),related_concepts=json.dumps(['Perspective']),global_context='Local and global communities',statement_of_inquiry='Evidence helps us understand the communities and systems around us.',inquiry_questions=json.dumps(['What evidence supports our explanation?']),learning_experiences=json.dumps(['Discuss examples','Collaborative investigation','Independent reflection']),resources=json.dumps([{'title':'Naiba demonstration learning guide','url':'/demo/learning-guide.pdf'}]),differentiation='Offer worked examples and extension questions.',planned_assessments=json.dumps(['Practical investigation','Written reflection']),reflections=json.dumps({'note':'Synthetic planning fixture'}))
 insert('unit_standards',tenant_id=T,unit_id=unitid,standard_id=uid('standard'+code),strand_id=uid('strand'+code),standard_code=code+'-7.1',strand_code=code+'-7.1a')
 insert('unit_plan_documents',tenant_id=T,unit_id=unitid,s3_key=f'unit-plans/{T}/{unitid}/latest.pdf',version=1,byte_size=0)
 for day in range(1,6):
  insert('section_timetables',tenant_id=T,section_id=sectionid,day_of_week=day,block_number=j+1)
  insert('section_timetable_slots',slot_id=uid(f'slot{code}{day}'),tenant_id=T,section_id=sectionid,weekday=day,period_template_id=uid(f'period{j+1}'))
 for k in range(3):
  taskid=uid(f'task{code}{k}')
  insert('tasks',task_id=taskid,tenant_id=T,unit_id=unitid,section_id=sectionid,standard_id=uid('standard'+code),strand_id=uid('strand'+code),title=['Investigate and explain','Evidence journal','End-of-unit reflection'][k],description='Use the demonstration learning guide. Explain your reasoning and include supporting examples.',type=('FORMATIVE' if k==0 else 'SUMMATIVE'),due_at=['2026-11-20T14:00:00Z','2026-12-04T14:00:00Z','2026-12-15T14:00:00Z'][k],weight=[30,30,40][k])
  for i in range(len(names)):
   st=uid(f'student-record{i}')
   if k<2:
    grade=uid(f'grade{code}{k}{i}')
    insert('grades',grade_id=grade,tenant_id=T,task_id=taskid,student_id=st,score_raw=60+(i*7+j*3+k*5)%38,score_scaled=round((60+(i*7+j*3+k*5)%38)*[30,30,40][k]/100,2),feedback='Synthetic result: clear explanation; develop the supporting evidence.',graded_at='2026-12-02T14:00:00Z')
    insert('task_submissions',submission_id=uid(f'submission{code}{k}{i}'),tenant_id=T,task_id=taskid,student_id=st,file_key=f'demo/{T}/submissions/sample.pdf',file_name='synthetic-learning-reflection.pdf',content_type='application/pdf',file_size=0,grade_id=grade,graded=True,created_at='2026-12-01T13:00:00Z')
 for i in range(len(names)):
  st=uid(f'student-record{i}')
  insert('enrollments',enrollment_id=uid(f'enroll{code}{i}'),tenant_id=T,section_id=sectionid,student_id=st,status='ACTIVE')
  insert('section_term_gradebook',tenant_id=T,section_id=sectionid,student_id=st,academic_year='2026-2027',term_number=1,teacher_comment='Shows steady progress and contributes thoughtfully (synthetic fixture).',last_edited_by_user_id=teacher)
  for offset in range(32):
   import datetime
   date=datetime.date(2026,11,2)+datetime.timedelta(days=offset)
   day=offset+2
   if date.weekday()<5:insert('attendance',tenant_id=T,section_id=sectionid,student_id=st,date=str(date),status='ABSENT' if (i+day+j)%31==0 else 'PRESENT',remark='Synthetic demonstration attendance',entered_by=teacher)
# Shared synthetic catalog used by existing teacher and administrator selectors.
lines.append("SELECT set_config('app.current_tenant_id',"+q(P)+",true);")
insert('curriculums',curriculum_id=uid('global-curriculum'),tenant_id=P,name='Ninja Demonstration Curriculum',version='2026')
for code,name in [('MATH','Mathematics'),('ENG','English'),('SCI','Science'),('HUM','Humanities')]:
 insert('subjects',subject_id=uid('global-subject'+code),tenant_id=P,curriculum_id=uid('global-curriculum'),code=code,name=name)
 insert('standards',standard_id=uid('global-standard'+code),tenant_id=P,subject_id=uid('global-subject'+code),code=code+'-7.1',title='Apply knowledge to practical questions',description='Original synthetic demonstration standard.')
 insert('strands',strand_id=uid('global-strand'+code),tenant_id=P,standard_id=uid('global-standard'+code),code=code+'-7.1a',title='Explain and evaluate',description='Support reasoning with examples and evidence.')
lines.append("SELECT set_config('app.current_tenant_id',"+q(T)+",true);")
for i in range(len(names)):
 insert('student_academic_reports',report_id=uid(f'report{i}'),tenant_id=T,student_id=uid(f'student-record{i}'),academic_year='2026-2027',term='TERM_1_TERM',data=json.dumps({'synthetic':True,'school_name':'International School of Ninja','student_name':' '.join(names[i]),'academic_year':'2026-2027','key':f'demo/{T}/reports/{uid(f"student-record{i}")}.pdf','subjects':[{'subject_name':n,'term_percent':60+(i*7+j*3)%38,'teacher_comment':'Steady progress (synthetic)'} for j,n in enumerate(['Mathematics','English','Science','Humanities'])]}),generated_by_user_id=uid('admin'),overall_grade='B',principal_comment='Synthetic report for demonstration only.')
 insert('notifications',notification_id=uid(f'notification{i}'),tenant_id=T,recipient_user_id=uid(f'student{i}'),recipient_role='STUDENT',actor_user_id=uid('teacher1'),event_type='DEMO_FIXTURE',title='Your learning journal',body='Synthetic reminder: review your teacher feedback before the next lesson.',link_path='/student',payload_json=json.dumps({'synthetic':True}))
for key,first,last,role,email in people:
 if role in ['TEACHER','GUARDIAN']:
  insert('notifications',notification_id=uid('welcome-notification'+key),tenant_id=T,recipient_user_id=uid(key),recipient_role=role,event_type='DEMO_FIXTURE',title='Welcome to Naiba',body='Synthetic school notice: the learning celebration takes place on 11 December.',link_path='/'+('teacher' if role=='TEACHER' else 'guardian'),payload_json=json.dumps({'synthetic':True}))
thread=uid('thread')
insert('message_threads',thread_id=thread,tenant_id=T,thread_type='DM',dm_key='demo-teacher-guardian',created_by_user_id=uid('teacher1'),title='Learning progress (synthetic)')
for key in ['teacher1','guardian0']:insert('message_thread_participants',participant_id=uid('participant'+key),tenant_id=T,thread_id=thread,user_id=uid(key))
insert('messages',message_id=uid('message1'),tenant_id=T,thread_id=thread,sender_user_id=uid('teacher1'),body='Demonstration message: Jude is making steady progress in mathematical reasoning.',body_format='plain')
insert('messages',message_id=uid('message2'),tenant_id=T,thread_id=thread,sender_user_id=uid('guardian0'),body='Demonstration reply: thank you. We will review the feedback together.',body_format='plain')
insert('student_incident_reports',incident_id=uid('incident'),tenant_id=T,student_id=uid('student-record0'),recorded_by_user_id=uid('teacher1'),incident_date='2026-11-23',incident_type='COMMENDATION',severity='LOW',title='Peer support (synthetic)',description='Helped a classmate explain a worked example.',actions_taken='Positive feedback provided.',follow_up='Continue collaborative activities.',location='Demonstration classroom')
insert('school_calendar_events',event_id=uid('event'),tenant_id=T,title='Learning celebration (synthetic)',description='Fictional school community event for demonstration.',location='Naiba school hall (fictional)',start_at='2026-12-11T10:00:00Z',end_at='2026-12-11T12:00:00Z',audience_type='ALL_SCHOOL',created_by_user_id=uid('admin'))
insert('school_calendar_event_year_levels',tenant_id=T,event_id=uid('event'),year_level='Grade 7')
insert('files',file_id=uid('file'),tenant_id=T,file_url=f'demo/{T}/learning-guide.pdf',type='RESOURCE')
(root/'server/db/seeds/001_naiba.sql').write_text('\n'.join(lines)+'\n')
(root/'docs/demo-identities.json').write_text(json.dumps({'synthetic':True,'tenant_id':T,'platform_tenant_id':P,'accounts':[{'key':k,'full_name':f+' '+l,'email':e.lower(),'role':r,'user_id':uid(k),'tenant_id':P if r=='SUPERADMIN' else T} for k,f,l,r,e in people]},indent=2)+'\n')
print(f'Generated {len(people)} fictional profiles, {len(lines)} SQL statements and synthetic avatars; no credentials.')
