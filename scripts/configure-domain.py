import json,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
def aws(service,args):
 p=subprocess.run([str(root/'scripts/aws-role.sh'),'aws',service]+args+['--profile','silverlens','--region','us-east-1','--output','json'],capture_output=True,text=True)
 if p.returncode:raise RuntimeError(p.stderr)
 return json.loads(p.stdout)
try:
 x=aws('amplify',['get-domain-association','--app-id','d2s1gy950w7hjc','--domain-name','skoolharbor.com'])['domainAssociation']
except RuntimeError as e:
 if 'NotFoundException' not in str(e):raise
 x=aws('amplify',['create-domain-association','--app-id','d2s1gy950w7hjc','--domain-name','skoolharbor.com','--sub-domain-settings',json.dumps([{'prefix':'','branchName':'demo'},{'prefix':'www','branchName':'demo'}])])['domainAssociation']
changes=[]
cert=x.get('certificateVerificationDNSRecord')
if cert:
 name,kind,target=cert.split()
 assert name.endswith('.skoolharbor.com.') or name.endswith('.skoolharbor.com')
 assert kind=='CNAME'
 changes.append({'Action':'UPSERT','ResourceRecordSet':{'Name':name,'Type':'CNAME','TTL':300,'ResourceRecords':[{'Value':target}]}})
for item in x.get('subDomains',[]):
 record=item.get('dnsRecord','')
 if not record:continue
 target=record.split()[-1].rstrip('.')
 if not target.endswith('.cloudfront.net'):continue
 prefix=item['subDomainSetting'].get('prefix','');assert prefix in ['','www']
 name=(prefix+'.' if prefix else '')+'skoolharbor.com'
 for kind in ['A','AAAA']:
  changes.append({'Action':'UPSERT','ResourceRecordSet':{'Name':name,'Type':kind,'AliasTarget':{'HostedZoneId':'Z2FDTNDATAQYW2','DNSName':target,'EvaluateTargetHealth':False}}})
if changes:
 p=root/'credentials/dns-request.json';p.write_text(json.dumps({'Comment':'Approved SkoolHarbor HTTPS and frontend routing','Changes':changes}))
 result=aws('route53',['change-resource-record-sets','--hosted-zone-id','Z06881581YRTG4ALWAR6T','--change-batch','file://'+str(p)])
 (root/'docs/dns-change.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'domain_status':x.get('domainStatus'),'update_status':x.get('updateStatus'),'records_configured':len(changes)}))
