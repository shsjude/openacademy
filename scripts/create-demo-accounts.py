"""Approved deployment only: Cognito users without invitations, private credential output.
Required env: COGNITO_USER_POOL_ID, DEMO_ADMIN_EMAIL, DEMO_GUARDIAN_EMAIL,
DEMO_STUDENT_EMAIL. Uses the explicitly authorized silverlens CLI profile.
"""
import json,os,secrets,string,subprocess,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def aws(service,operation,payload=None):
 args=['aws',service,operation,'--profile','silverlens','--region','us-east-1','--output','json']
 if payload is None:return json.loads(subprocess.check_output(args))
 with tempfile.NamedTemporaryFile(mode='w',prefix='skoolharbor-',suffix='.json') as f:
  os.chmod(f.name,0o600);json.dump(payload,f);f.flush()
  result=subprocess.run(args+['--cli-input-json','file://'+f.name],capture_output=True,text=True)
  if result.returncode:raise RuntimeError(f'{service} {operation} failed; inspect AWS session/permissions without logging payloads')
  return json.loads(result.stdout) if result.stdout.strip() else {}
if aws('sts','get-caller-identity')['Account']!='460047018384':raise RuntimeError('Unexpected AWS account')
pool=os.environ['COGNITO_USER_POOL_ID']
if not pool.startswith('us-east-1_'):raise RuntimeError('Unexpected Cognito region')
# Confirm pool belongs to the dedicated application before modifying users.
pool_info=aws('cognito-idp','describe-user-pool',{'UserPoolId':pool})['UserPool']
if pool_info['Name']!='skoolharbor-demo':raise RuntimeError('Refusing non-SkoolHarbor pool')
identities=json.loads((root/'docs/demo-identities.json').read_text())['accounts']
private=root/'credentials';private.mkdir(mode=0o700,exist_ok=True);os.chmod(private,0o700)
out=private/'demo-accounts.json'
if out.exists():raise RuntimeError('Private account file already exists; refusing automatic password rotation. Use the existing access file.')
replacements={'admin':os.environ['DEMO_ADMIN_EMAIL'],'guardian0':os.environ['DEMO_GUARDIAN_EMAIL'],'student0':os.environ['DEMO_STUDENT_EMAIL']}
records=[]
# Persist each completed account atomically so interrupted runs retain credentials.
def save():
 tmp=private/'demo-accounts.json.tmp'
 fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
 with os.fdopen(fd,'w') as f:json.dump({'synthetic':True,'accounts':records},f,indent=2)
 os.replace(tmp,out)
for record in identities:
 email=replacements.get(record['key'],record['email']).strip().lower()
 password=''.join(secrets.choice(string.ascii_letters+string.digits+'!@#%_-') for _ in range(28))+'aA7!'
 created=aws('cognito-idp','admin-create-user',{'UserPoolId':pool,'Username':email,'MessageAction':'SUPPRESS','UserAttributes':[{'Name':'email','Value':email},{'Name':'email_verified','Value':'true'}]})
 sub=next(a['Value'] for a in created['User']['Attributes'] if a['Name']=='sub')
 record.update(email=email,cognito_sub=sub,password=password);records.append(record);save()
 aws('cognito-idp','admin-set-user-password',{'UserPoolId':pool,'Username':email,'Password':password,'Permanent':True})
 aws('cognito-idp','admin-add-user-to-group',{'UserPoolId':pool,'Username':email,'GroupName':record['role']})
print(f'Created {len(records)} Cognito identities. Access file: credentials/demo-accounts.json (private, ignored by Git). No invitations sent.')
