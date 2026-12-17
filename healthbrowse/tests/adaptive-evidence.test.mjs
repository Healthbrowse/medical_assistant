import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptiveEnabled,publicSearchPlan,selectLabel,parseLabel,adaptiveSources,adaptiveRanks} from '../server/adaptive-evidence.mjs';
const eligible=s=>typeof s==='string'&&/^[a-z0-9 -]+$/i.test(s)&&!/\d{5,}/.test(s);
const setid='fdbfe194-b845-42c5-bb87-a48118bc72e7';
const label={setid,title:'METFORMIN HYDROCHLORIDE TABLET',published_date:'Jan 01, 2026',spl_version:'5'};
const plainText=s=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const sourcePassages=(text,meta)=>[{...meta,text,deck:0}];
const fixture=(id=setid)=>'<document><code code="34391-3"/><title>METFORMIN TABLET</title><setId root="'+id+'"/><component><section><code code="34084-4"/><title>Adverse reactions</title><text><paragraph>This synthetic fixture contains a product-specific adverse reaction statement.</paragraph></text></section><section><code code="34068-7"/><title>Dosage</title><text><paragraph>This synthetic fixture contains an administration instruction that must be excluded.</paragraph></text></section></component></document>';
test('flag is explicit and production defaults off',()=>{
 assert.equal(adaptiveEnabled({}),false);
 assert.equal(adaptiveEnabled({ADAPTIVE_MEDICAL_RETRIEVAL:'on'}),true);
});
test('compound query reserves disease and nutrition without reusing stale topic',()=>{
 const p=publicSearchPlan({terms:'scabies treatment diet',subject:'Scabies',intents:['treatment','nutrition']},eligible);
 assert.deepEqual(p.queries,['scabies treatment diet','scabies','nutrition']);
 const next=publicSearchPlan({terms:'healthy sleep',subject:'Leukemia',intents:['wellness']},eligible);
 assert.ok(!next.queries.some(q=>q.includes('leukemia')));
 assert.ok(next.queries.some(q=>q.includes('sleep')));
});
test('public alias and medication resolution are bounded; invalid terms fail closed',()=>{
 assert.ok(publicSearchPlan({terms:'high blood pressure',intents:[]},eligible).queries.includes('hypertension'));
 assert.equal(publicSearchPlan({terms:'metformin side effects'},eligible).drug,'metformin');
 assert.equal(publicSearchPlan({terms:'paracetamol'},eligible).drug,'acetaminophen');
 assert.equal(publicSearchPlan({terms:'metformin and aspirin'},eligible).drug,null);
 assert.deepEqual(publicSearchPlan({terms:'patient 123456'},eligible),{queries:[],drug:null});
});
test('DailyMed requires a matching product, human label type, SET ID and permitted section',()=>{
 assert.equal(selectLabel({data:[{...label,title:'OTHER PRODUCT'},label]},'metformin'),label);
 assert.equal(selectLabel({data:[{...label,title:'METFORMIN VETERINARY'}]},'metformin'),null);
 const deps={plainText,sourcePassages,now:'2026-12-07'};
 const rows=parseLabel(fixture(),label,'metformin',deps);
 assert.equal(rows.length,1);
 assert.equal(rows[0].heading,'Adverse reactions');
 assert.ok(rows[0].url.endsWith(setid));
 assert.ok(rows[0].sourceType.includes('US product-specific'));
 assert.deepEqual(parseLabel(fixture('00000000-0000-0000-0000-000000000000'),label,'metformin',deps),[]);
 assert.deepEqual(parseLabel('<!DOCTYPE document>'+fixture(),label,'metformin',deps),[]);
 assert.deepEqual(parseLabel(fixture().replace('34391-3','other'),label,'metformin',deps),[]);
});
test('an independent provider failure does not erase a successful source group',async()=>{
 const result=await adaptiveSources({plan:{queries:['scabies','nutrition'],drug:'metformin'},
  request:async(name,url)=>{
   if(name==='DailyMed'||url.includes('scabies'))throw Error('synthetic provider failure');
   return 'fixture';
  },parseMedline:(xml,terms)=>[{id:'fixture',text:terms,url:'https://medlineplus.gov/nutrition.html'}],plainText,sourcePassages});
 assert.deepEqual(result.sources.map(s=>s.text),['nutrition']);
 assert.equal(result.providers.find(p=>p.name==='MedlinePlus').status,'available');
 assert.equal(result.providers.find(p=>p.name==='DailyMed').status,'unavailable');
});
test('an already-aborted deadline never starts an outbound request',async()=>{
 const c=new AbortController();c.abort();
 let requests=0;
 const result=await adaptiveSources({plan:{queries:['sleep'],drug:'metformin'},signal:c.signal,
  request:async()=>{requests++;return '';},parseMedline:()=>[],plainText,sourcePassages});
 assert.equal(requests,0);assert.deepEqual(result.sources,[]);
});
test('BM25 improves lexical relevance without using diagnostic probability',()=>{
 const rows=[{id:'S1',title:'Leukemia',text:'A blood cancer.'},
  {id:'S2',title:'Scabies',text:'Scabies treatment and prevention.'},
  {id:'S3',title:'Nutrition',text:'Healthy eating and balanced meals.'}];
 const scores=adaptiveRanks('Treatment of scabies',rows);
 assert.ok(scores.get('S2')>scores.get('S1'));
 assert.ok(scores.get('S2')>scores.get('S3'));
});
