"""Bootstrap only the named deployment role, then write private temporary role credentials.
No application resources are provisioned with the source/root identity.
"""
import json,os,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]; private=root/'credentials';private.mkdir(mode=0o700,exist_ok=True)
def call(args,payload=None):
 if payload is not None:
  path=private/'bootstrap-request.json';path.write_text(json.dumps(payload));os.chmod(path,0o600)
  args=args+['--cli-input-json','file://'+str(path)]
 r=subprocess.run(['aws']+args+['--profile','silverlens','--region','us-east-1','--output','json'],capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr)
 return json.loads(r.stdout) if r.stdout.strip() else {}
assert call(['sts','get-caller-identity'])['Account']=='460047018384'
trust={'Version':'2012-10-17','Statement':[{'Effect':'Allow','Principal':{'AWS':'arn:aws:iam::460047018384:root'},'Action':'sts:AssumeRole'}]}
stat=[]
def allow(actions,resource='*',condition=None):
 d={'Effect':'Allow','Action':actions,'Resource':resource}
 if condition:d['Condition']=condition
 stat.append(d)
allow(['sts:GetCallerIdentity','route53:ListHostedZones','route53:ListHostedZonesByName'])
allow(['ec2:Describe*','rds:Describe*','rds:ListTagsForResource','cognito-idp:ListUserPools','s3:ListAllMyBuckets','cloudwatch:DescribeAlarms','logs:DescribeLogGroups','amplify:ListApps','ce:ListCostAllocationTags','ce:GetCostAndUsage','iam:ListRoles','iam:GetRole','iam:GetInstanceProfile','iam:ListRolePolicies','iam:ListAttachedRolePolicies','iam:GetRolePolicy','iam:ListInstanceProfilesForRole'])
allow(['ec2:CreateVpc','ec2:CreateSubnet','ec2:CreateInternetGateway','ec2:CreateRouteTable','ec2:CreateSecurityGroup','ec2:AllocateAddress','ec2:CreateVolume'],condition={'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'}})
allow(['ec2:RunInstances'],['arn:aws:ec2:us-east-1:460047018384:instance/*','arn:aws:ec2:us-east-1:460047018384:volume/*'],{'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'}})
allow(['ec2:CreateSubnet','ec2:CreateRouteTable','ec2:CreateSecurityGroup'],['arn:aws:ec2:us-east-1:460047018384:vpc/*'],{'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['ec2:RunInstances'],['arn:aws:ec2:us-east-1::image/*','arn:aws:ec2:us-east-1:460047018384:network-interface/*'])
allow(['ec2:RunInstances'],['arn:aws:ec2:us-east-1:460047018384:subnet/*','arn:aws:ec2:us-east-1:460047018384:security-group/*'],{'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['ec2:CreateTags'],condition={'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'},'ForAnyValue:StringEquals':{'ec2:CreateAction':['CreateVpc','CreateSubnet','CreateInternetGateway','CreateRouteTable','CreateSecurityGroup','AllocateAddress','RunInstances','CreateVolume']}})
allow(['ec2:CreateTags','ec2:DeleteTags','ec2:ModifyVpcAttribute','ec2:AttachInternetGateway','ec2:DetachInternetGateway','ec2:CreateRoute','ec2:DeleteRoute','ec2:AssociateRouteTable','ec2:DisassociateRouteTable','ec2:AuthorizeSecurityGroupIngress','ec2:AuthorizeSecurityGroupEgress','ec2:RevokeSecurityGroupIngress','ec2:RevokeSecurityGroupEgress','ec2:ModifyInstanceAttribute','ec2:ModifyInstanceCreditSpecification','ec2:AssociateAddress','ec2:DisassociateAddress','ec2:TerminateInstances','ec2:StopInstances','ec2:StartInstances','ec2:RebootInstances','ec2:DeleteVpc','ec2:DeleteSubnet','ec2:DeleteInternetGateway','ec2:DeleteRouteTable','ec2:DeleteSecurityGroup','ec2:ReleaseAddress'],condition={'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['rds:CreateDBInstance','rds:ModifyDBInstance','rds:AddTagsToResource','rds:RemoveTagsFromResource','rds:CreateDBSubnetGroup','rds:ModifyDBSubnetGroup','rds:CreateDBSnapshot'],['arn:aws:rds:us-east-1:460047018384:db:skoolharbor-*','arn:aws:rds:us-east-1:460047018384:subgrp:skoolharbor-*','arn:aws:rds:us-east-1:460047018384:snapshot:skoolharbor-*'])
allow(['iam:CreateRole','iam:DeleteRole','iam:PutRolePolicy','iam:DeleteRolePolicy','iam:AttachRolePolicy','iam:DetachRolePolicy','iam:TagRole','iam:UntagRole','iam:UpdateAssumeRolePolicy','iam:CreateInstanceProfile','iam:DeleteInstanceProfile','iam:AddRoleToInstanceProfile','iam:RemoveRoleFromInstanceProfile','iam:TagInstanceProfile','iam:UntagInstanceProfile','iam:PassRole'],['arn:aws:iam::460047018384:role/skoolharbor-demo-*','arn:aws:iam::460047018384:instance-profile/skoolharbor-demo-*'])
allow(['iam:CreateServiceLinkedRole'],'*',{'StringEquals':{'iam:AWSServiceName':['rds.amazonaws.com','amplify.amazonaws.com']}})
allow(['ssm:GetParameter','ssm:GetParameters'],['arn:aws:ssm:us-east-1::parameter/aws/service/canonical/*','arn:aws:ssm:us-east-1:460047018384:parameter/skoolharbor/*'])
allow(['ssm:PutParameter','ssm:AddTagsToResource','ssm:ListTagsForResource','ssm:GetParameterHistory'],['arn:aws:ssm:us-east-1:460047018384:parameter/skoolharbor/*'])
allow(['ssm:DescribeInstanceInformation','ssm:GetCommandInvocation','ssm:ListCommandInvocations','ssm:ListCommands'])
allow(['ssm:SendCommand'],['arn:aws:ssm:us-east-1::document/AWS-RunShellScript'])
allow(['ssm:SendCommand'],['arn:aws:ec2:us-east-1:460047018384:instance/*'],{'StringEquals':{'ssm:resourceTag/Project':'SkoolHarbor'}})
allow(['s3:*'],['arn:aws:s3:::skoolharbor-demo-460047018384-us-east-1','arn:aws:s3:::skoolharbor-demo-460047018384-us-east-1/*'])
allow(['cognito-idp:CreateUserPool'],'*',{'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'}})
allow(['cognito-idp:*'],['arn:aws:cognito-idp:us-east-1:460047018384:userpool/*'],{'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['cognito-idp:DescribeUserPoolDomain'])
allow(['amplify:CreateApp'],'*',{'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'}})
allow(['amplify:*'],['arn:aws:amplify:us-east-1:460047018384:apps/*'],{'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['route53:GetHostedZone','route53:ListResourceRecordSets','route53:ChangeResourceRecordSets'],['arn:aws:route53:::hostedzone/Z06881581YRTG4ALWAR6T'])
allow(['route53:GetChange'],['arn:aws:route53:::change/*'])
allow(['logs:*'],['arn:aws:logs:us-east-1:460047018384:log-group:/skoolharbor/*','arn:aws:logs:us-east-1:460047018384:log-group:/aws/rds/instance/skoolharbor-demo/*'])
allow(['cloudwatch:PutMetricAlarm','cloudwatch:DeleteAlarms','cloudwatch:ListTagsForResource','cloudwatch:TagResource'],['arn:aws:cloudwatch:us-east-1:460047018384:alarm:skoolharbor-*'])
allow(['budgets:ViewBudget','budgets:ModifyBudget','budgets:TagResource','budgets:ListTagsForResource'],['arn:aws:budgets::460047018384:budget/skoolharbor-demo-monthly'])
allow(['ce:UpdateCostAllocationTagsStatus'])
allow(['secretsmanager:CreateSecret','secretsmanager:TagResource'],'*',{'StringEquals':{'aws:RequestTag/Project':'SkoolHarbor'}})
allow(['secretsmanager:GetSecretValue','secretsmanager:DescribeSecret'],['arn:aws:secretsmanager:us-east-1:460047018384:secret:rds!db-*'],{'StringEquals':{'aws:ResourceTag/Project':'SkoolHarbor'}})
allow(['kms:DescribeKey','kms:CreateGrant','kms:Decrypt','kms:GenerateDataKey'],['arn:aws:kms:us-east-1:460047018384:key/*'],{'StringEquals':{'kms:ViaService':['rds.us-east-1.amazonaws.com','secretsmanager.us-east-1.amazonaws.com'],'kms:CallerAccount':'460047018384'}})
allow(['secretsmanager:CreateSecret','secretsmanager:TagResource'],['arn:aws:secretsmanager:us-east-1:460047018384:secret:rds!db-*'])
allow(['amplify:*'],['arn:aws:amplify:us-east-1:460047018384:apps/d2s1gy950w7hjc','arn:aws:amplify:us-east-1:460047018384:apps/d2s1gy950w7hjc/*'])
allow(['ssm:StartSession'],['arn:aws:ec2:us-east-1:460047018384:instance/i-045ca9e1129ce97b8','arn:aws:ssm:us-east-1::document/AWS-StartPortForwardingSessionToRemoteHost'])
allow(['ssm:TerminateSession'],['arn:aws:ssm:us-east-1:460047018384:session/skoolharbor-deployment-*'])
policy={'Version':'2012-10-17','Statement':stat}
(root/'infra/deployment-policy.json').write_text(json.dumps(policy,indent=2)+'\n')
existing=subprocess.run(['aws','iam','get-role','--role-name','skoolharbor-deployment','--profile','silverlens','--region','us-east-1'],capture_output=True)
if existing.returncode:call(['iam','create-role'],{'RoleName':'skoolharbor-deployment','AssumeRolePolicyDocument':json.dumps(trust),'MaxSessionDuration':43200,'Tags':[{'Key':'Project','Value':'SkoolHarbor'}]})
call(['iam','put-role-policy'],{'RoleName':'skoolharbor-deployment','PolicyName':'SkoolHarborDeployment','PolicyDocument':json.dumps(policy)})
# AWS prohibits root from assuming a role. Bootstrap a user that can only assume
# this one deployment role; its key stays in a private local file.
username='skoolharbor-deploy-bootstrap'
r=subprocess.run(['aws','iam','get-user','--user-name',username,'--profile','silverlens','--region','us-east-1'],capture_output=True)
if r.returncode:call(['iam','create-user'],{'UserName':username,'Tags':[{'Key':'Project','Value':'SkoolHarbor'}]})
call(['iam','put-user-policy'],{'UserName':username,'PolicyName':'AssumeSkoolHarborDeploymentOnly','PolicyDocument':json.dumps({'Version':'2012-10-17','Statement':[{'Effect':'Allow','Action':'sts:AssumeRole','Resource':'arn:aws:iam::460047018384:role/skoolharbor-deployment'}]})})
bootstrap=private/'bootstrap-credentials'
if not bootstrap.exists():
 key=call(['iam','create-access-key'],{'UserName':username})['AccessKey']
 bootstrap.write_text('[silverlens]\naws_access_key_id='+key['AccessKeyId']+'\naws_secret_access_key='+key['SecretAccessKey']+'\n');os.chmod(bootstrap,0o600)
config=private/'aws-config';config.write_text('[profile silverlens]\nregion=us-east-1\n');os.chmod(config,0o600)
env=dict(os.environ,AWS_CONFIG_FILE=str(config),AWS_SHARED_CREDENTIALS_FILE=str(bootstrap))
result=json.loads(subprocess.check_output(['aws','sts','assume-role','--role-arn','arn:aws:iam::460047018384:role/skoolharbor-deployment','--role-session-name','skoolharbor-deployment','--duration-seconds','43200','--profile','silverlens','--region','us-east-1','--output','json'],env=env))
c=result['Credentials'];dest=private/'aws-credentials';dest.write_text('[silverlens]\naws_access_key_id='+c['AccessKeyId']+'\naws_secret_access_key='+c['SecretAccessKey']+'\naws_session_token='+c['SessionToken']+'\n');os.chmod(dest,0o600)
(private/'aws-config').write_text('[profile silverlens]\nregion=us-east-1\n');os.chmod(private/'aws-config',0o600)
(private/'bootstrap-request.json').unlink(missing_ok=True)
print('Dedicated role ready; temporary credentials saved privately. All further provisioning must use the role credential files.')
