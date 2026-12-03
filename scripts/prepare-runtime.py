import json,subprocess,secrets,os
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def aws(args,payload=None):
 cmd=[str(root/'scripts/aws-role.sh'),'aws']+args+['--profile','silverlens','--region','us-east-1','--output','json']
 if payload:
  p=root/'credentials/parameter-request.json';p.write_text(json.dumps(payload));p.chmod(0o600);cmd+=['--cli-input-json','file://'+str(p)]
 r=subprocess.run(cmd,capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr)
 return json.loads(r.stdout) if r.stdout.strip() else {}
db=aws(['rds','describe-db-instances','--db-instance-identifier','skoolharbor-demo'])['DBInstances'][0]
if not db.get('Endpoint'):raise RuntimeError('RDS endpoint is not assigned yet')
manifest=json.loads((root/'docs/demo-identities.json').read_text());p=root/'credentials/runtime.json'
password=json.loads(p.read_text())['DB_PASSWORD'] if p.exists() else secrets.token_urlsafe(32)
env={'NODE_ENV':'production','PORT':'3001','DB_HOST':db['Endpoint']['Address'],'DB_PORT':'5432','DB_NAME':'skoolharbor','DB_USER':'skoolharbor_app','DB_PASSWORD':password,'DB_SSL':'true','DB_SSL_CA_PATH':'/app/rds-ca.pem','PG_POOL_MAX':'5','AWS_REGION':'us-east-1','AWS_AVATAR_REGION':'us-east-1','AWS_AVATAR_BUCKET':'skoolharbor-demo-460047018384-us-east-1','COGNITO_REGION':'us-east-1','COGNITO_USER_POOL_ID':'us-east-1_mWPEZPfJ5','COGNITO_CLIENT_ID':'6omqbr26isgmkr8u2seeasdusl','COGNITO_JWKS_URL':'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_mWPEZPfJ5/.well-known/jwks.json','SUPERADMIN_TENANT_ID':manifest['platform_tenant_id'],'GLOBAL_SUBJECTS_TENANT_ID':manifest['platform_tenant_id'],'CORS_ORIGINS':'https://skoolharbor.com,https://www.skoolharbor.com,https://demo.d2s1gy950w7hjc.amplifyapp.com','APP_URL':'https://skoolharbor.com','EMAIL_DELIVERY_ENABLED':'false','AUTH_DEBUG':'false'}
p.write_text(json.dumps(env));p.chmod(0o600)
aws(['ssm','put-parameter'],{'Name':'/skoolharbor/demo/runtime-env','Type':'SecureString','Value':json.dumps(env),'Overwrite':True})
aws(['ssm','add-tags-to-resource'],{'ResourceType':'Parameter','ResourceId':'/skoolharbor/demo/runtime-env','Tags':[{'Key':'Project','Value':'SkoolHarbor'}]})
(root/'credentials/db-metadata.json').write_text(json.dumps({'host':env['DB_HOST'],'secret_arn':db['MasterUserSecret']['SecretArn'],'status':db['DBInstanceStatus']}))
(root/'credentials/parameter-request.json').unlink(missing_ok=True)
print('Stored runtime settings in project-scoped SecureString; no secret values printed. RDS status:',db['DBInstanceStatus'])
