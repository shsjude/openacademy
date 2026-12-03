import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
import fs from 'node:fs';import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));const db=new PGlite();
for(const name of fs.readdirSync(root+'server/db/migrations').sort())await db.exec(fs.readFileSync(root+'server/db/migrations/'+name,'utf8'));
await db.exec('BEGIN;'+fs.readFileSync(root+'server/db/seeds/001_naiba.sql','utf8')+'COMMIT;');
let checked=0;const errors=[];
for(const name of fs.readdirSync(root+'server/routes').filter(n=>n.endsWith('.js'))){
 const s=fs.readFileSync(root+'server/routes/'+name,'utf8');
 for(const m of s.matchAll(/`([^`]+)`/gs)) {
  const sql=m[1].trim();if(!/^(SELECT|WITH|INSERT|UPDATE|DELETE)\b/i.test(sql)||sql.includes('${'))continue;
  const n=Math.max(0,...Array.from(sql.matchAll(/\$(\d+)/g),m=>Number(m[1])));
  try{await db.query('EXPLAIN '+sql,Array(n).fill(null));checked++;}catch(e){errors.push({file:name,line:s.slice(0,m.index).split('\n').length,code:e.code,message:e.message});}
 }
}
console.log(JSON.stringify({checked,errors},null,2));await db.close();
