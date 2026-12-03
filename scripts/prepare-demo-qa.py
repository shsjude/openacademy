"""Clearly identified native Cognito test fixtures, never pretend to be Google sign-ins."""
import json,subprocess,secrets
from pathlib import Path
root=Path(__file__).resolve().parents[1];p=root/'credentials/public-demo-qa.json'
records=json.loads(p.read_text()) if p.exists() else []
def aws(op,payload):
 q=root/'credentials/qa-request.json';q.write_text(json.dumps(payload));q.chmod(0o600)
 r=subprocess.run([str(root/'scripts/aws-role.sh'),'aws','cognito-idp',op,'--cli-input-json','file://'+str(q),'--profile','silverlens','--region','us-east-1','--output','json'],capture_output=True,text=True)
 if r.returncode:raise RuntimeError(op+' failed without logging credentials')
 return json.loads(r.stdout) if r.stdout.strip() else {}
for i in range(len(records),2):
 email=f'public-demo-qa{i+1}@ninja.example';password=secrets.token_urlsafe(30)+'aA7!'
 user=aws('admin-create-user',{'UserPoolId':'us-east-1_mWPEZPfJ5','Username':email,'MessageAction':'SUPPRESS','UserAttributes':[{'Name':'email','Value':email},{'Name':'email_verified','Value':'true'}]})['User']
 sub=next(a['Value'] for a in user['Attributes'] if a['Name']=='sub')
 records.append({'email':email,'password':password,'sub':sub});p.write_text(json.dumps(records));p.chmod(0o600)
 aws('admin-set-user-password',{'UserPoolId':'us-east-1_mWPEZPfJ5','Username':email,'Password':password,'Permanent':True})
for record in records:
 r=aws('admin-initiate-auth',{'UserPoolId':'us-east-1_mWPEZPfJ5','ClientId':'6omqbr26isgmkr8u2seeasdusl','AuthFlow':'ADMIN_USER_PASSWORD_AUTH','AuthParameters':{'USERNAME':record['email'],'PASSWORD':record['password']}})
 record['tokens']=r['AuthenticationResult']
p.write_text(json.dumps(records));p.chmod(0o600);(root/'credentials/qa-request.json').unlink(missing_ok=True)
print('Two restricted native Cognito QA identities authenticated; explicitly TEST_FIXTURE, not Google activity.')
