import json,subprocess,urllib.request,zipfile,ssl
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def aws(args,payload=None):
 cmd=[str(root/'scripts/aws-role.sh'),'aws','amplify']+args+['--profile','silverlens','--region','us-east-1','--output','json']
 r=subprocess.run(cmd,capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr)
 return json.loads(r.stdout)
app='d2s1gy950w7hjc'; branch='demo'
archive=root/'credentials/frontend.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
 for p in (root/'client/build').rglob('*'):
  if p.is_file() and not p.name.endswith('.map'):z.write(p,p.relative_to(root/'client/build'))
d=aws(['create-deployment','--app-id',app,'--branch-name',branch])
(root/'credentials/amplify-upload.json').write_text(json.dumps(d))
request=urllib.request.Request(d['zipUploadUrl'],data=archive.read_bytes(),method='PUT',headers={'Content-Type':'application/zip'})
with urllib.request.urlopen(request,timeout=120,context=ssl.create_default_context(cafile='/etc/ssl/cert.pem')) as response:assert response.status==200
job=aws(['start-deployment','--app-id',app,'--branch-name',branch,'--job-id',d['jobId']])
(root/'credentials/amplify-job.json').write_text(json.dumps(job));print('Amplify deployment started, job',d['jobId'])
