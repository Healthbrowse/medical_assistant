import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {classify,sensitive,gloss,preference} from '../dist/advisory.js';
import {total,scores} from '../dist/scores.js';
import {advised,courtesy,resident,procedure,patient,disrespect} from '../server/advisory-prompts.mjs';
import {project,hourIST,record,summarize} from '../server/pilot.mjs';

test('classify urgency first, independently of tone',()=>{
 for(const [q,clinical,intent,tone] of [
  ['scared of biopsy',false,'patient_procedure_explainer','anxious_patient'],
  ['quick drug check',true,'resident_ward_lookup','rushed_resident'],
  ['viva',true,'student_exam_prep','curious_student'],
  ['useless answer',false,'general_disease_info','frustrated'],
  ['unconscious',true,'emergency_red_flag','neutral']
 ])assert.deepEqual(classify(q,clinical),{intent,tone});
 assert.equal(classify('viva',true,true).intent,'emergency_red_flag');
});
test('block whole nested payload including multilingual identifiers',()=>{
 for(const value of ['U.H.I.D ABC-93','Bed #4','bed A12','patient name: Sample Person','MRN 123','Patient Ravi Kumar','+91 98765 43210','९८७६५४३२१०','u\u200bhid 42','नाम: उदाहरण','sample@example.org'])
  assert.ok(sensitive({history:['previous',{text:value}]}),value);
 for(const q of ['HEART score','MRI with contrast','dobutamine','eGFR 42, BP 100/60','What is a biopsy?'])assert.equal(sensitive(q),false,q);
});
test('prompts preserve safety contract and message structure',()=>{
 const m=[{role:'system',content:'JSON'},{role:'user',content:'case'}];
 for(const [role,choice] of [['Medical professional',resident],['General reader',patient]]){
  const [s,u]=advised(m,{role,question:'doctor recommended biopsy'});
  assert.ok(s.content.startsWith('JSON')&&s.content.includes(courtesy)&&s.content.includes(choice));
  assert.equal(s.content.includes(procedure),choice===patient);
  assert.equal(u,m[1]);assert.equal(m[0].content,'JSON');
 }
 assert.ok(disrespect({blocks:[{text:'Shut up.'}]}));
 assert.equal(disrespect('Let’s check together.'),false);
});
test('audience preference, domain boundary and glossary',()=>{
 const a={url:'https://www.icmr.gov.in/guide'},b={sourceType:'patient-education',text:'What to expect before a test and how to prepare.'};
 assert.ok(preference(a,true)>preference(b,true));
 assert.ok(preference(a,false)<preference(b,false));
 assert.equal(preference({url:'https://aiims.edu.fake.org'},true),0);
 assert.match(gloss('Ejection fraction, biopsy and stent'),/share.*sample.*tube/);
});
test('score totals require complete valid component points',()=>{
 for(const [i,name] of Object.keys(scores).entries()){
  const values=scores[name][1].map(([,v])=>String(v.at(-1)));
  assert.equal(total(name,values),[12.5,10,5,24][i]);
  assert.equal(total(name,values.map(()=>'0')),0);
  for(const value of ['','-1','NaN','100'])assert.equal(total(name,[value,...values.slice(1)]),null);
 }
});
const event={intent:'resident_ward_lookup',tone:'neutral',action:'lookup',clinical:true,ms:1500,guideline:true};
test('strict analytics projection excludes arbitrary fields and values',()=>{
 for(const invalid of [{query:'secret'},{tone:'secret'},{intent:'not allowed'},{ms:-1},{ms:Infinity},{clinical:1},{action:'name'},{guideline:'yes'}])
  assert.equal(project({...event,...invalid}),null);
 assert.equal(hourIST(Date.parse('2026-12-15T18:30Z')),'2026-12-16T00');
 assert.equal(summarize([]).screenPass,null);
});
test('SQLite executes migration, hourly upsert, expiry and KPI arithmetic',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('../drizzle/0010_advisory.sql',import.meta.url),'utf8'));
 const db={prepare:s=>({bind:(...args)=>()=>sql.prepare(s).run(...args)}),batch:ops=>ops.forEach(fn=>fn())};
 await record(db,project(event),0);
 for(const action of ['lookup','lookup','blocked','sheet','score'])await record(db,project({...event,action}),Date.parse('2026-12-16T04:15Z'));
 const rows=sql.prepare('SELECT * FROM hb_advisory_hour').all();
 assert.equal(rows.length,4);assert.equal(JSON.stringify(rows).includes('resident'),false);
 assert.deepEqual(summarize(rows),{lookups:2,blocked:1,checks:2,sheets:1,scores:1,completed:0,ward:2,meanMs:1500,screenPass:66.7,trends:{}});
 sql.close();
});
