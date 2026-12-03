import json,subprocess,hashlib,uuid
from pathlib import Path
root=Path(__file__).resolve().parents[1];bucket='skoolharbor-demo-460047018384-us-east-1'
def uid(key):return str(uuid.UUID(hashlib.md5(('skoolharbor-demo:'+key).encode()).hexdigest()))
T=uid('naiba');rows=[]
def upload(file,key,kind=None,**meta):
 r=subprocess.run([str(root/'scripts/aws-role.sh'),'aws','s3api','put-object','--bucket',bucket,'--key',key,'--body',str(file),'--content-type','application/pdf','--metadata','synthetic=true','--profile','silverlens','--region','us-east-1','--output','json'],capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr)
 if kind:rows.append(dict(kind=kind,size=file.stat().st_size,etag=json.loads(r.stdout)['ETag'].strip('"'),tenant_id=T,key=key,**meta))
base=root/'client/public/demo'
upload(base/'learning-guide.pdf',f'demo/{T}/learning-guide.pdf')
upload(base/'sample-submission.pdf',f'demo/{T}/submissions/sample.pdf','submission')
for code in ['MATH','ENG','SCI','HUM']:
 u=uid('unit'+code);upload(base/'learning-guide.pdf',f'unit-plans/{T}/{u}/latest.pdf','unit',unit_id=u)
for a in json.loads((root/'docs/demo-identities.json').read_text())['accounts']:
 if a['role']=='STUDENT':
  i=int(a['key'].replace('student',''));student=uid('student-record'+str(i))
  upload(base/'reports'/(a['user_id']+'.pdf'),f'demo/{T}/reports/{student}.pdf')
p=root/'credentials/fixture-metadata.json';p.write_text(json.dumps(rows));p.chmod(0o600)
accounts=json.loads((root/'credentials/demo-accounts.json').read_text())
for a in accounts['accounts']:a.pop('password',None)
p=root/'credentials/account-links.json';p.write_text(json.dumps(accounts));p.chmod(0o600)
for name in ['fixture-metadata.json','account-links.json']:
 subprocess.run([str(root/'scripts/aws-role.sh'),'aws','s3','cp',str(root/'credentials'/name),f's3://{bucket}/deployment/{name}','--profile','silverlens','--region','us-east-1','--only-show-errors'],check=True)
print('Uploaded 30 synthetic documents plus private identity linkage and object metadata; no passwords uploaded.')
