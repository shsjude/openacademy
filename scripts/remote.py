"""Run an approved shell file on the dedicated SkoolHarbor EC2 instance through SSM.
No command payload or credentials are printed. Saves command IDs for subsequent polls.
"""
import json,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def aws(args,payload=None):
 cmd=[str(root/'scripts/aws-role.sh'),'aws']+args+['--profile','silverlens','--region','us-east-1','--output','json']
 if payload is not None:
  p=root/'credentials/ssm-request.json';p.write_text(json.dumps(payload));p.chmod(0o600);cmd+=['--cli-input-json','file://'+str(p)]
 r=subprocess.run(cmd,capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr)
 return json.loads(r.stdout)
if sys.argv[1]=='run':
 outputs=json.loads(subprocess.check_output([str(root/'scripts/aws-role.sh'),'terraform','-chdir='+str(root/'infra'),'output','-json']))
 instance=outputs['instance_id']['value']
 # Resource tag validation prevents accidental command execution on another project.
 info=aws(['ec2','describe-instances','--instance-ids',instance])['Reservations'][0]['Instances'][0]
 assert any(t['Key']=='Project' and t['Value']=='SkoolHarbor' for t in info['Tags'])
 body=Path(sys.argv[2]).read_text()
 r=aws(['ssm','send-command'],{'InstanceIds':[instance],'DocumentName':'AWS-RunShellScript','TimeoutSeconds':3600,'Parameters':{'commands':[body],'executionTimeout':['3600']},'Comment':'SkoolHarbor approved deployment'})
 id=r['Command']['CommandId'];(root/'credentials/last-command').write_text(id);print(id)
else:
 id=sys.argv[2] if len(sys.argv)>2 else (root/'credentials/last-command').read_text()
 outputs=json.loads(subprocess.check_output([str(root/'scripts/aws-role.sh'),'terraform','-chdir='+str(root/'infra'),'output','-json']))
 r=aws(['ssm','get-command-invocation','--command-id',id,'--instance-id',outputs['instance_id']['value']])
 print(json.dumps({k:r.get(k) for k in ['Status','ResponseCode','StandardOutputContent','StandardErrorContent']},indent=2))
