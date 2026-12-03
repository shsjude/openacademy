import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(path.join(root,'server/package.json'));
const PDFDocument=require('pdfkit');
const dir=path.join(root,'client/public/demo');
fs.mkdirSync(dir,{recursive:true});
for(const [file,title,text] of [
 ['learning-guide.pdf','Learning guide','Observe an everyday pattern. Describe it in words, create a diagram and explain what evidence supports your conclusions. Compare your explanation with a classmate and write a reflection.'],
 ['sample-submission.pdf','Learning reflection','This is a synthetic student submission. I investigated how daily water use changes across a week. I used a table to compare my observations and explained why collecting more evidence would improve the conclusion.']
]) {
 const pdf=new PDFDocument({info:{Title:title,Author:'International School of Ninja (fictional)'},size:'A4',margin:56});
 const output=fs.createWriteStream(path.join(dir,file));pdf.pipe(output);
 pdf.fontSize(12).fillColor('#2563eb').text('SKOOLHARBOR / INTERNATIONAL SCHOOL OF NAIBA');
 pdf.moveDown(2).fontSize(28).fillColor('#172b45').text(title);
 pdf.moveDown().fontSize(12).text('SYNTHETIC DEMONSTRATION DOCUMENT');
 pdf.moveDown().fontSize(14).text(text,{lineGap:7});
 pdf.moveDown(2).fontSize(10).text('Fictional institution and records. No real student information. Original demonstration content created for SkoolHarbor.');pdf.end();
 await new Promise((resolve,reject)=>{output.on('finish',resolve);output.on('error',reject);});
}
console.log('Generated two original synthetic PDF documents.');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/demo-identities.json'),'utf8'));
fs.mkdirSync(path.join(dir,'reports'),{recursive:true});
let studentIndex=0;
for(const a of manifest.accounts.filter(a=>a.role==='STUDENT')) {
 const index=studentIndex++;
 const pdf=new PDFDocument({info:{Title:'Synthetic academic report',Author:'International School of Ninja (fictional)'},size:'A4',margin:56});
 const target=path.join(dir,'reports',a.user_id+'.pdf');
 const output=fs.createWriteStream(target);pdf.pipe(output);
 pdf.fontSize(18).text('International School of Ninja');pdf.moveDown().fontSize(10).text('FICTIONAL SCHOOL / SYNTHETIC DEMONSTRATION REPORT');
 pdf.moveDown().fontSize(16).text(a.full_name);pdf.fontSize(12).text('Grade 7 / Academic year 2026–2027 / Term 1');
 pdf.moveDown();
 for(const [j,subject] of ['Mathematics','English','Science','Humanities'].entries()) {
  const p=60+(index*7+j*3)%38;
  pdf.text(subject+': '+p+'% — Steady progress (synthetic)',{lineGap:8});
 }
 pdf.moveDown().text('Demonstration comment: contributes thoughtfully and is developing clear explanations.');
 pdf.moveDown().fontSize(10).text('This document represents fictional academic information only.');pdf.end();
 await new Promise((resolve,reject)=>{output.on('finish',resolve);output.on('error',reject);});
}
console.log('Generated 24 internally consistent synthetic report PDFs.');
