import json,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
p=root/'credentials/runtime.json';env=json.loads(p.read_text());env.update(DEMO_AUTH_ENABLED='true',GOOGLE_SSO_ENABLED='true');p.write_text(json.dumps(env));p.chmod(0o600)
request=root/'credentials/runtime-request.json';request.write_text(json.dumps({'Name':'/skoolharbor/demo/runtime-env','Type':'SecureString','Value':json.dumps(env),'Overwrite':True}));request.chmod(0o600)
r=subprocess.run([str(root/'scripts/aws-role.sh'),'aws','ssm','put-parameter','--cli-input-json','file://'+str(request),'--profile','silverlens','--region','us-east-1','--query','Version','--output','text'],capture_output=True,text=True)
request.unlink(missing_ok=True)
if r.returncode:raise RuntimeError('Runtime parameter update failed without exposing its payload')
print('Enabled demo-only runtime flags in the existing SecureString. Institutional templates remain disabled by default.')
