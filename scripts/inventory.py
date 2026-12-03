"""Repeatable source inventory; SQL candidates require review, not a schema."""
import json, re
from pathlib import Path
root = Path(__file__).resolve().parents[1]
files = list((root/'server').rglob('*.js'))
files = [p for p in files if 'node_modules' not in p.parts]
refs, routes, env = {}, [], set()
for p in files:
    s=p.read_text(); rel=str(p.relative_to(root))
    env.update(re.findall(r'process\.env\.([A-Z][A-Z_0-9]*)', s))
    for m in re.finditer(r'\b(?:FROM|JOIN|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z_0-9.]*)',s,re.I):
        name=m.group(1)
        if name != name.lower() or name in {'the','a','set','if','of','to','this'}: continue
        refs.setdefault(name,[]).append(f'{rel}:{s[:m.start()].count(chr(10))+1}')
    for m in re.finditer(r'router\.(get|post|put|patch|delete)\(\s*["\']([^"\']+)',s):
        routes.append({'file':rel,'method':m.group(1).upper(),'path':m.group(2),'line':s[:m.start()].count('\n')+1})
result={'warning':'Static candidate inventory includes SQL CTE aliases and comments; not verified database definitions.','sql_relation_candidates':dict(sorted((k,sorted(set(v))) for k,v in refs.items())),'routes':routes,'backend_environment_variables':sorted(env)}
(root/'docs/source-inventory.json').write_text(json.dumps(result,indent=2)+'\n')
print(f'{len(files)} source files; {len(routes)} route handlers; {len(refs)} relation candidates')
