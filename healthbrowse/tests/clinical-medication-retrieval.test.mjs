import test from 'node:test';
import assert from 'node:assert/strict';
import {clinicalMedicationTitle} from '../dist/clinical-medication-plan.js';
import {clinicalMedicationPlan,parseLabel} from '../server/adaptive-evidence.mjs';
import {retrieveEvidence,clearRetrievalCache} from '../server/live-evidence.mjs';
import {prepareCited,prepareCitedReview,applyCitedReview,presentCited} from '../server/model-cited.mjs';
import {clinicianValidationCases} from '../dist/clinician-validation-cases.js';

const question=clinicianValidationCases.find(c=>c.id==='CV-02').question;
const input={question,topic:'Hfref ef ckd stage 3 egfr ml min persistent afib on apixaban',role:'Medical professional',mode:'search',deck:0};
const keys=['colchicine','indomethacin','apixaban'];
const ids=Object.fromEntries(keys.map((drug,i)=>[drug,'00000000-0000-4000-8000-00000000000'+(i+1)]));
// Deliberately synthetic label text, not medical advice or a real label.
const passages=Object.fromEntries(keys.map(drug=>[drug,'Synthetic '+drug+' renal impairment and bleeding risk assessment passage for this retrieval test.']));
function labelXml(drug,id=ids[drug]){
 return '<document><code code="34391-3"/><title>'+drug+' TABLET</title><setId root="'+id+'"/><component><section><code code="34081-0"/><title>Use in specific populations</title><text><paragraph>General synthetic context for the label section.</paragraph></text><component><section><code code="99999-9"/><title>8.6 Renal Impairment</title><text><paragraph>'+passages[drug]+'</paragraph></text></section></component></section></component></document>';
}

test('CV-02 retrieves the actual comparison and risk facets, not truncated case tokens',()=>{
 const plan=clinicalMedicationPlan(question);
 assert.deepEqual(plan.comparators,keys.slice(0,2));
 assert.equal(clinicalMedicationTitle(plan),'Gout: colchicine vs. indomethacin');
 assert.deepEqual(plan.drugs,keys);
 assert.deepEqual(plan.queries,['gout chronic kidney disease','colchicine renal impairment','indomethacin heart failure']);
 assert.doesNotMatch(JSON.stringify(plan),/76M|34|30%|5 mg|spironolactone|torsemide/i);
 assert.equal(clinicalMedicationPlan('Medication history: apixaban, aspirin and warfarin.'),null);
 assert.deepEqual(clinicalMedicationPlan('CKD with pain: ibuprofen versus naproxen?').comparators,['ibuprofen','naproxen']);
});

test('nested organ-impairment source requires the clinical comparison and matching verified label',()=>{
 const deps={plainText:s=>s.replace(/<[^>]+>/g,' ').trim(),sourcePassages:(text,meta)=>[{text,...meta}]};
 const label={title:'COLCHICINE TABLET',setid:ids.colchicine};
 assert.ok(parseLabel(labelXml('colchicine'),label,'colchicine',{...deps,clinicalComparison:true}).some(s=>s.text===passages.colchicine));
 assert.ok(!parseLabel(labelXml('colchicine'),label,'colchicine',deps).some(s=>s.text===passages.colchicine));
 assert.deepEqual(parseLabel(labelXml('colchicine',ids.apixaban),label,'colchicine',{...deps,clinicalComparison:true}),[]);
});

test('CV-02 Browser retrieval sends only public concepts, reserves each label and keeps quote checks',async()=>{
 clearRetrievalCache();
 const requests=[];
 const fetcher=async address=>{
  const url=new URL(address);requests.push(url);
  if(url.host==='dailymed.nlm.nih.gov'){
   if(url.pathname.endsWith('spls.json')){
    const drug=url.searchParams.get('drug_name');
    assert.ok(keys.includes(drug));
    return Response.json({data:[{title:drug+' TABLET',setid:ids[drug]}]});
   }
   const drug=keys.find(d=>url.pathname.endsWith(ids[d]+'.xml'));
   assert.ok(drug);
   return new Response(labelXml(drug));
  }
  if(url.host==='www.ebi.ac.uk')return Response.json({resultList:{result:[]}});
  if(url.host==='wsearch.nlm.nih.gov')return new Response('<results/>');
  return new Response('',{status:404});
 };
 const evidence=await retrieveEvidence(input,null,{MODEL_PROVIDER:'sarvam',ADAPTIVE_MEDICAL_RETRIEVAL:'on'},undefined,fetcher,{});
 assert.deepEqual(evidence.clinicalMedication.drugs,keys);
 for(const drug of keys)assert.ok(evidence.sources.some(s=>s.focus===drug&&s.text===passages[drug]));
 const searches=requests.filter(u=>u.host==='www.ebi.ac.uk').map(u=>u.searchParams.get('query'));
 assert.ok(searches.some(s=>s.includes('"gout"')&&s.includes('"kidney"')));
 assert.ok(searches.some(s=>s.includes('"colchicine"')));
 assert.ok(searches.some(s=>s.includes('"indomethacin"')));
 assert.doesNotMatch(requests.map(u=>decodeURIComponent(u.href)).join(' '),/76m|egfr|spironolactone|torsemide|%|5 mg/i);
 // Add repeated high-overlap material to ensure comparison labels cannot be crowded out.
 evidence.sources.push(...Array.from({length:20},(_,i)=>({id:'X'+i,text:question+' (synthetic unrelated passage).',url:'https://example.org/'+i,title:'Synthetic distractor',deck:0})));
 const prepared=prepareCited(input,evidence);
 for(const drug of keys)assert.ok(prepared.evidence.sources.some(s=>s.focus===drug),'Missing selected label '+drug);
 const source=prepared.evidence.sources.find(s=>s.focus==='colchicine'&&s.text===passages.colchicine);
 const draft={answer:[{text:source.text,sources:[source.id],section:'evidence'}]};
 const check=prepareCitedReview(draft,prepared,input);
 const rejected=applyCitedReview({checks:[{id:'C1',verdict:'supported',sources:[source.id],quotes:['Invented unsupported quotation.']}]},check,prepared,input);
 assert.equal(rejected.answer.length,0);
 const fallback=presentCited(rejected,prepared,input,'fixture');
 assert.equal(fallback.answer.generation,undefined);
 assert.equal(fallback.answer.supported,false);
 assert.ok(fallback.answer.blocks.some(b=>b.references?.[0]?.focus==='colchicine'));
 assert.ok(fallback.answer.blocks.every(b=>b.verification.includes('not a reviewed comparison')));

 const accepted=applyCitedReview({checks:[{id:'C1',verdict:'supported',sources:[source.id],quotes:[source.text]}]},check,prepared,input);
 assert.equal(accepted.answer.length,1);
 const result=presentCited(accepted,prepared,input,'fixture');
 assert.ok(result.answer.generation);
 assert.equal(result.answer.blocks[0].references[0].quote,source.text);
 const dose=prepareCitedReview({answer:[{text:'You should take 50 mg of colchicine.',sources:[source.id],section:'synthesis'}]},prepared,input);
 assert.equal(dose.claims.length,0);
});

test('identifier-bearing clinical cases never initiate retrieval',async()=>{
 let calls=0;
 const result=await retrieveEvidence({...input,question:question+' Patient ID: 123456789'},null,
  {MODEL_PROVIDER:'sarvam',ADAPTIVE_MEDICAL_RETRIEVAL:'on'},undefined,async()=>{calls++;throw Error('must not fetch');},{});
 assert.equal(calls,0);
 assert.equal(result.sources.length,0);
});
