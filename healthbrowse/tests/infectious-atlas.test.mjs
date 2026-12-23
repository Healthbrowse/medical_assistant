import test from 'node:test';
import assert from 'node:assert/strict';
import {infectiousReference} from '../server/infectious-atlas.mjs';
import {retrieveEvidence,retrieveLiteraturePacket,clearRetrievalCache} from '../server/live-evidence.mjs';

const general='General reader',clinician='Medical professional';
test('the eight profile anchors select fixed audience-specific CDC sources',()=>{
 for(const query of ['flu','COVID-19','Clostridioides difficile','community-acquired pneumonia in adults','dengue','Leptospirosis','Malaria','Babesiosis']){
  const patient=infectiousReference(query,general),professional=infectiousReference(query,clinician);
  for(const item of [patient,professional]){
   assert.equal(new URL(item.url).origin,'https://www.cdc.gov');
   assert.equal(new URL(item.url).search,'');
  }
  assert.doesNotMatch(patient.url,/\/hcp\//);
  if(patient.topic!=='Pneumonia')assert.match(professional.url,/\/hcp\//);
 }
 assert.equal(infectiousReference('C. diff','General').topic,'C. diff');
 assert.match(infectiousReference('treat influenza','Clinicians').url,/antivirals/);
 assert.equal(infectiousReference('severe malaria',clinician).url,infectiousReference('malaria',clinician).url);
});
test('symptoms, ambiguous aliases, comparisons and Indian protocols do not select an atlas page',()=>{
 for(const q of ['fever, rash and joint pain','flu-like illness','stomach flu','avian influenza','CAP','long COVID','malaria or dengue','ICMR dengue protocol','malaria treatment in India','C50','influenzae','chickenpox'])
  assert.equal(infectiousReference(q,clinician),null,q);
});
const quote='This test passage describes dengue symptoms and clinical assessment.';
function fixture(calls,wrong=false){
 return async (url,options)=>{
  if(!url.startsWith('https://www.cdc.gov/'))return Response.json({resultList:{result:[]}});
  calls.push([url,options.redirect]);
  const canonical=wrong?'https://www.cdc.gov/other/':url;
  return new Response('<head><link rel="canonical" href="'+canonical+'"></head><main><h1>Symptoms of Dengue and Testing</h1><h2>Symptoms</h2><p>'+quote+'</p><p>This synthetic dengue instruction specifies 123 mg every day.</p><li>is at higher risk of dengue complications.</li><p>For urgent dengue treatment call 911 now.</p><p>Dengue surveillance in the United States is discussed here.</p></main>');
 };
}
test('both retrieval paths retain evidence URLs and isolate audiences in cache',async()=>{
 clearRetrievalCache();
 const calls=[],fetcher=fixture(calls);
 const expected=[];
 for(const role of [general,clinician]){
  const input={role,mode:'search',question:'dengue symptoms'};
  const url=infectiousReference(input.question,role).url;
  const res=await retrieveEvidence(input,{sources:[]},{},undefined,fetcher);
  assert.ok(res.sources.some(s=>s.url===url&&s.text===quote));
  const packet=await retrieveLiteraturePacket({...input,browserModel:'test'},{},undefined,fetcher);
  const findings=packet.retrieved_sources.find(s=>s.url===url).extracted_findings;
  assert.ok(findings.some(f=>f.text===quote));
  if(role===general)assert.deepEqual(findings.map(f=>f.text),[quote]);
  expected.push([url,'manual'],[url,'manual']);
 }
 assert.deepEqual(calls,expected);
});
test('reject canonical mismatch and skip disabled, identifying or unrelated queries',async()=>{
 const calls=[];
 const run=(question,env={})=>retrieveLiteraturePacket({role:general,mode:'chat',topic:'Dengue',question,browserModel:'test'},env,undefined,fixture(calls,true));
 assert.deepEqual((await run('dengue symptoms')).retrieved_sources,[]);
 await run('dengue symptoms',{RETRIEVAL_LIVE:'off'});
 await run('MRN: 12345678 dengue');
 await run('what is asthma?');
 assert.equal(calls.length,1);
});
