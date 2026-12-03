import json,subprocess,os
from pathlib import Path
root=Path(__file__).resolve().parents[1]
accounts=json.loads((root/'credentials/demo-accounts.json').read_text())['accounts']
result={}
for key in ['admin','platform-admin','teacher1','student0','guardian0']:
 a=next(x for x in accounts if x['key']==key)
 payload={'UserPoolId':'us-east-1_mWPEZPfJ5','ClientId':'6omqbr26isgmkr8u2seeasdusl','AuthFlow':'ADMIN_USER_PASSWORD_AUTH','AuthParameters':{'USERNAME':a['email'],'PASSWORD':a['password']}}
 p=root/'credentials/auth-request.json';p.write_text(json.dumps(payload));p.chmod(0o600)
 r=subprocess.run([str(root/'scripts/aws-role.sh'),'aws','cognito-idp','admin-initiate-auth','--cli-input-json','file://'+str(p),'--profile','silverlens','--region','us-east-1','--output','json'],capture_output=True,text=True)
 if r.returncode:raise RuntimeError('Cognito authentication failed for role '+a['role']+': '+r.stderr)
 result[key]={'account':{k:v for k,v in a.items() if k!='password'},'tokens':json.loads(r.stdout)['AuthenticationResult']}
p=root/'credentials/tokens.json';p.write_text(json.dumps(result));p.chmod(0o600)
(root/'credentials/auth-request.json').unlink(missing_ok=True)
print('Cognito password authentication passed for all five roles; tokens saved privately.')
