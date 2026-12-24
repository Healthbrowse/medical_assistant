import test from 'node:test';
import assert from 'node:assert/strict';
import {oncoReference} from '../server/oncoatlas.mjs';
import {retrieveEvidence,retrieveLiteraturePacket,clearRetrievalCache} from '../server/live-evidence.mjs';

test('OncoAtlas routes explicit public labels to fixed PDQ pages',()=>{
 for(const [query,path] of Object.entries({
  'non-small cell lung cancer':'lung','C50.9':'breast','colorectal cancer screening':'colorectal',
  'prostate cancer':'prostate','GBM':'brain','C22.0':'liver','PDAC':'pancreatic',
  'melanoma':'skin','acute myeloid leukaemia':'leukemia','DLBCL':'lymphoma'
 })){
  const {url}=oncoReference(query);
  assert.ok(url.startsWith('https://www.cancer.gov/types/'+path+'/')&&url.endsWith('-pdq'));
 }
 for(const q of ['scabies','Hodgkin lymphoma','small cell lung cancer','C34','NHL playoffs','breast cancer vs melanoma','childhood AML','rectal cancer treatment'])
  assert.equal(oncoReference(q),null,q);
 assert.match(oncoReference('NSCLC','General reader').url,/\/patient\//);
 assert.match(oncoReference('NSCLC','Clinician').url,/\/hp\//);
});

const input={question:'DLBCL treatment',role:'General reader',mode:'chat'};
const url=oncoReference(input.question).url;
const sentence='Diffuse large B-cell lymphoma was discussed in this synthetic treatment example.[ 5 ][ Level of evidence A1 ]';
const page='<main><h1>Non-Hodgkin Lymphoma Treatment</h1><h2>Treatment</h2><p>General background about lymphoma appears on this page.</p><p>'+sentence+'</p></main>';
function fixture(calls,html=page){
 return async (address,options)=>{
  if(address.startsWith('https://www.cancer.gov/')){
   calls.push([address,options.redirect]);
   return new Response(html);
  }
  return Response.json({resultList:{result:[]}});
 };
}
test('standard and literature retrieval preserve exact subtype text and source URL',async()=>{
 clearRetrievalCache();
 const calls=[],fetcher=fixture(calls);
 const data=await retrieveEvidence(input,{sources:[]},{},undefined,fetcher);
 assert.ok(data.sources.some(s=>s.url===url&&s.text===sentence&&s.live));
 const packet=await retrieveLiteraturePacket({...input,browserModel:'test'},{},undefined,fetcher);
 assert.deepEqual(packet.retrieved_sources.flatMap(s=>s.extracted_findings.map(f=>f.text)),[sentence]);
 assert.deepEqual(calls,[[url,'manual'],[url,'manual']]);
});
test('unverified, unrelated, private and disabled lookups do not supply atlas passages',async()=>{
 const calls=[],fetcher=fixture(calls,page.replace('Non-Hodgkin Lymphoma','Diabetes'));
 const run=(question,env={})=>retrieveLiteraturePacket({...input,topic:'Breast cancer',question,browserModel:'test'},env,undefined,fetcher);
 assert.equal((await run(input.question)).retrieved_sources.length,0);
 await run('What is scabies?');
 await run('MRN: 12345678 breast cancer');
 await run(input.question,{RETRIEVAL_LIVE:'off'});
 assert.deepEqual(calls,[[url,'manual']]);
});
