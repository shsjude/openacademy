"""Scan reachable Git blobs and current tracked/untracked source; never print matches."""
import json,re,subprocess,argparse
from pathlib import Path
root=Path(__file__).resolve().parents[1]
patterns={
 'aws_access_key':re.compile(rb'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b'),
 'google_client_secret':re.compile(rb'GOCSPX-[A-Za-z0-9_-]{20,}'),
 'jwt':re.compile(rb'eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}'),
 'private_key':re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
 'github_token':re.compile(rb'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})'),
 'assigned_credential':re.compile(rb'''(?im)^\s*(?:export\s+)?(?:AWS_SECRET_ACCESS_KEY|DB_PASSWORD|SMTP_PASS|DATABASE_URL)[ \t]*=[ \t]*["']?([^\s"']{8,})'''),
}
parser=argparse.ArgumentParser();parser.add_argument("--revision",default="--all");args=parser.parse_args()
findings=[]
references=0
def matched(rule,rx,data):
 global references
 match=rx.search(data)
 if match and rule=="assigned_credential" and match.group(1).startswith(b"arn:aws:ssm:"):
  references+=1
  return False
 return bool(match)
objects=subprocess.check_output(['git','rev-list','--objects',args.revision],cwd=root).splitlines()
for item in objects:
 oid,_,path=item.partition(b' ')
 if not path:continue
 kind=subprocess.check_output(['git','cat-file','-t',oid],cwd=root).strip()
 if kind!=b'blob':continue
 data=subprocess.check_output(['git','cat-file','blob',oid],cwd=root)
 for rule,rx in patterns.items():
  if matched(rule,rx,data):findings.append({'scope':'git-history','object':oid.decode(),'path':path.decode(errors='replace'),'rule':rule})
for p in subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard'],cwd=root).decode().splitlines():
 path=root/p
 if not path.is_file() or p.startswith('.git/'):continue
 data=path.read_bytes()
 for rule,rx in patterns.items():
  if matched(rule,rx,data):findings.append({'scope':'working-tree','path':p,'rule':rule})
report={'scope':'Reachable history and nonignored worktree; heuristic scan, not proof of absence. No values recorded.','nonsecret_parameter_references':references,'findings':findings}
(root/'docs/secret-scan.json').write_text(json.dumps(report,indent=2)+'\n')
print(f'Scan complete: {len(objects)} reachable objects; {len(findings)} candidate findings. See docs/secret-scan.json (values redacted).')
