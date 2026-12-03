"""Configure only SkoolHarbor Cognito; preserve all Google Cloud client settings."""
import json,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1];pool='us-east-1_mWPEZPfJ5'
source=json.loads((root/'credentials/google-oauth.json').read_text());google=source.get('web',source)
assert 'https://skoolharbor-demo-460047018384.auth.us-east-1.amazoncognito.com/oauth2/idpresponse' in google.get('redirect_uris',[])
def call(args,payload=None,optional=False):
 cmd=[str(root/'scripts/aws-role.sh'),'aws']+args+['--profile','silverlens','--region','us-east-1','--output','json']
 if payload:
  p=root/'credentials/google-request.json';p.write_text(json.dumps(payload));p.chmod(0o600);cmd+=['--cli-input-json','file://'+str(p)]
 r=subprocess.run(cmd,capture_output=True,text=True)
 if r.returncode:
  if optional and 'ResourceNotFoundException' in r.stderr:return None
  raise RuntimeError('Google-provider operation failed; credential payload withheld. '+r.stderr.split('when calling')[0][-100:])
 return json.loads(r.stdout) if r.stdout.strip() else {}
assert call(['sts','get-caller-identity'])['Account']=='460047018384'
assert call(['cognito-idp','describe-user-pool','--user-pool-id',pool])['UserPool']['Name']=='skoolharbor-demo'
call(['ssm','put-parameter'],{'Name':'/skoolharbor/deployment/google-oauth','Type':'SecureString','Value':json.dumps({'client_id':google['client_id'],'client_secret':google['client_secret']}),'Overwrite':True})
call(['ssm','add-tags-to-resource'],{'ResourceType':'Parameter','ResourceId':'/skoolharbor/deployment/google-oauth','Tags':[{'Key':'Project','Value':'SkoolHarbor'}]})
prior=call(['cognito-idp','describe-identity-provider','--user-pool-id',pool,'--provider-name','Google'],optional=True)
payload={'UserPoolId':pool,'ProviderName':'Google','ProviderDetails':{'client_id':google['client_id'],'client_secret':google['client_secret'],'authorize_scopes':'openid email profile'},'AttributeMapping':{'email':'email','name':'name','given_name':'given_name','family_name':'family_name'}}
if prior:call(['cognito-idp','update-identity-provider'],payload)
else:call(['cognito-idp','create-identity-provider'],dict(payload,ProviderType='Google'))
(root/'credentials/google-request.json').unlink(missing_ok=True)
print('SkoolHarbor Google provider configured. Secret stored in deployment-only SecureString. Other applications and Google Cloud settings unchanged.')
