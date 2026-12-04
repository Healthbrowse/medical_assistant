import test from 'node:test';
import assert from 'node:assert/strict';
import {clearRetrievalCache,retrieveEvidence,retrieveLiteraturePacket} from '../server/live-evidence.mjs';
import {DEEPSEEK_MODELS,HF_CHAT_URL} from '../server/model-provider.mjs';

const env={MODEL_PROVIDER:'deepseek',HF_TOKEN:'test-planner-token'};
const assets={'/medline-topics.json':{text:JSON.stringify({topics:[{title:'Asthma',aliases:[],mesh:[{id:'D001249',label:'Asthma'}]}]})}};
const input={role:'Medical professional',question:'What were the outcomes in asthma trials?',topic:'Asthma',mode:'search',deck:0};
const publication=(id,title,type,abstractText)=>({id,title,source:'MED',pubYear:'2024',pubTypeList:{pubType:[type]},abstractText});
const review=publication('400','Outcomes in asthma trials: a systematic review','Systematic Review',
 '<h4>Results</h4>The asthma trials reported different completion rates across study visits. A cited trial was indexed as PMID: 401.');
const trial=publication('401','Outcomes in asthma trials: a randomized trial','Randomized Controlled Trial',
 '<h4>Methods</h4>The asthma trial enrolled 120 adult participants. <h4>Results</h4>The primary endpoint was study visit completion at eight weeks.');
const outcome='The primary endpoint was study visit completion at eight weeks.';

// All documents and results in this fixture are synthetic. The trace lets us
// check what left the retrieval service, including each canonical URL lookup.
function network({summaries, pageStatus=200}={}){
 const trace=[];
 async function fetcher(address,options){
  const url=new URL(address),body=options.body?JSON.parse(options.body):null;
  trace.push({url:url.href,body});
  assert.equal(options.redirect,'manual');
  if(address===HF_CHAT_URL){
   assert.equal(options.headers.Authorization,'Bearer '+env.HF_TOKEN);
   assert.equal(body.model,DEEPSEEK_MODELS.agent);
   assert.equal(body.tools[0].function.name,'plan_literature_search');
   return Response.json({model:DEEPSEEK_MODELS.agent,choices:[{finish_reason:'tool_calls',message:{tool_calls:[
    {type:'function',function:{name:'plan_literature_search',arguments:JSON.stringify({searches:[]})}}
   ]}}]});
  }
  assert.equal(options.credentials,'omit');
  assert.equal(new Headers(options.headers).has('Authorization'),false);
  if(url.hostname==='www.ebi.ac.uk'&&url.pathname.endsWith('/search')){
   const primary=url.searchParams.get('query')==='EXT_ID:401 AND SRC:MED';
   return Response.json({resultList:{result:[primary?trial:review]}});
  }
  if(url.hostname==='eutils.ncbi.nlm.nih.gov'){
   assert.equal(url.pathname,'/entrez/eutils/esummary.fcgi');
   if(!summaries)return new Response('',{status:503});
   return Response.json(summaries);
  }
  if(url.hostname==='pubmed.ncbi.nlm.nih.gov'){
   if(pageStatus!==200)return new Response('',{status:pageStatus});
   const row=[trial,review].find(p=>url.pathname==='/'+p.id+'/');
   assert.ok(row);
   return new Response('<head><title>'+row.title+' - PubMed</title><link rel="canonical" href="'+url.href+'"></head>');
  }
  throw Error('Unexpected fixture URL');
 }
 return {trace,fetcher};
}
const summaryRecord=row=>({uid:row.id,title:row.title,pubtype:row.pubTypeList.pubType});
const batch=(tr=summaryRecord(trial),rev=summaryRecord(review))=>({
 result:{uids:[trial.id,review.id],[trial.id]:tr,[review.id]:rev}
});

test('one PubMed summary batch supplies both verified papers to Browser and Buddy when landing pages are unavailable',async()=>{
 for(const mode of ['search','chat']){
  clearRetrievalCache();
  const summaries=batch({...summaryRecord(trial),title:trial.title.toUpperCase()+'.'});
  const {trace,fetcher}=network({summaries,pageStatus:503});
  const evidence=await retrieveEvidence({...input,mode},null,env,undefined,fetcher,assets);
  const packet=evidence.retrieval.evidencePacket;
  assert.deepEqual(packet.retrieved_sources.map(s=>s.source_id).sort(),['PMID: 400','PMID: 401']);
  const requests=trace.map(c=>new URL(c.url)).filter(url=>url.hostname==='eutils.ncbi.nlm.nih.gov');
  assert.equal(requests.length,1);
  assert.deepEqual(requests[0].searchParams.get('id').split(',').sort(),['400','401']);
  assert.deepEqual([...requests[0].searchParams.keys()].sort(),['db','id','retmode','tool']);
  assert.ok(!trace.some(c=>new URL(c.url).hostname==='pubmed.ncbi.nlm.nih.gov'));
  assert.ok(evidence.sources.some(s=>s.text===outcome&&s.url==='https://pubmed.ncbi.nlm.nih.gov/401/'));
 }
});

test('an explicit PubMed record conflict or missing identifier withholds only that paper, even if its landing page would pass',async()=>{
 for(const bad of [{...summaryRecord(trial),uid:'402'},{...summaryRecord(trial),title:'Outcomes in asthma trials: a nonrandomized trial'},
   {...summaryRecord(trial),pubtype:['Retracted Publication']},{...summaryRecord(trial),pubtype:['Expression of Concern']},
   {error:'cannot get document summary'},null]){
  clearRetrievalCache();
  const response=batch(bad);
  if(bad===null){response.result.uids=[review.id];delete response.result[trial.id];}
  const {trace,fetcher}=network({summaries:response});
  const evidence=await retrieveEvidence(input,null,env,undefined,fetcher,assets);
  assert.deepEqual(evidence.retrieval.evidencePacket.retrieved_sources.map(s=>s.source_id),['PMID: 400']);
  assert.ok(evidence.retrieval.evidencePacket.evidence_gaps.some(g=>g.includes('401')));
  assert.ok(!evidence.sources.some(s=>s.text===outcome));
  assert.ok(!trace.some(c=>new URL(c.url).hostname==='pubmed.ncbi.nlm.nih.gov'));
 }
});

test('a verified trial keeps its own findings without attributing them to an unverified review',async()=>{
 clearRetrievalCache();
 const {fetcher}=network({summaries:batch(summaryRecord(trial),{...summaryRecord(review),pubtype:['Retracted Publication']})});
 const packet=await retrieveLiteraturePacket(input,env,undefined,fetcher,assets);
 assert.deepEqual(packet.retrieved_sources.map(s=>s.source_id),['PMID: 401']);
 assert.equal(packet.retrieved_sources[0].cited_by,undefined);
 assert.ok(packet.retrieved_sources[0].extracted_findings.some(f=>f.text===outcome));
});
test('V3.2 plan, indexed primary follow-up, and matching PubMed pages supply traceable passages to synthesis',async()=>{
 clearRetrievalCache();
 const {trace,fetcher}=network();
 const packet=await retrieveLiteraturePacket(input,env,undefined,fetcher,assets);
 const planner=trace.filter(x=>x.url===HF_CHAT_URL);
 assert.equal(planner.length,1);
 const vocabulary=JSON.parse(planner[0].body.messages[1].content);
 assert.ok(vocabulary.words.includes('asthma'));assert.deepEqual(vocabulary.mesh,['asthma']);
 const indexQueries=trace.filter(x=>new URL(x.url).pathname.endsWith('/search')).map(x=>new URL(x.url).searchParams.get('query'));
 assert.ok(indexQueries.some(q=>q.includes('Systematic Review')));
 assert.ok(indexQueries.includes('EXT_ID:401 AND SRC:MED'));
 assert.ok(indexQueries.every(q=>packet.query_decomposition.includes(q)));
 for(const row of [review,trial])assert.ok(trace.some(c=>c.url==='https://pubmed.ncbi.nlm.nih.gov/'+row.id+'/'));
 const source=packet.retrieved_sources.find(s=>s.source_id==='PMID: 401');
 assert.equal(source.cited_by,'PMID: 400');assert.ok(source.extracted_findings.some(f=>f.text===outcome));
 assert.ok(!packet.evidence_gaps.some(g=>g.includes('planner was unavailable')));
 const count=trace.length;
 const evidence=await retrieveEvidence(input,null,env,undefined,fetcher,assets);
 assert.equal(trace.length,count,'A verified public packet is reused between export and the browser');
 assert.deepEqual(evidence.retrieval.evidencePacket,packet);
 const passage=evidence.sources.find(s=>s.text===outcome);
 assert.equal(passage.url,source.url);assert.equal(passage.sourceIdentifier,source.source_id);
 assert.equal(passage.evidenceTier,1);assert.match(passage.id,/^S\d+$/);
});

test('an explicit Browser model neither calls the automatic planner nor reuses its cached packet',async()=>{
 clearRetrievalCache();
 const {trace,fetcher}=network();
 const automatic=await retrieveLiteraturePacket(input,env,undefined,fetcher,assets);
 assert.equal(trace.filter(call=>call.url===HF_CHAT_URL).length,1);
 const before=trace.length;
 const pinned=await retrieveLiteraturePacket({...input,browserModel:DEEPSEEK_MODELS.general},env,undefined,fetcher,assets);
 assert.equal(trace.filter(call=>call.url===HF_CHAT_URL).length,1,'Explicit selection must not invoke the automatic planner');
 assert.ok(trace.length>before,'The automatic packet must not bypass the explicit planning policy');
 assert.ok(pinned.retrieved_sources.length);
 assert.ok(pinned.evidence_gaps.some(gap=>gap.includes('without an AI planner')));
 assert.ok(!pinned.evidence_gaps.some(gap=>gap.includes('planner was unavailable')));
 const after=trace.length;
 assert.equal(await retrieveLiteraturePacket(input,env,undefined,fetcher,assets),automatic);
 assert.equal(trace.length,after,'Automatic retrieval keeps its own reusable packet');
});

test('only public topic terms leave the app for a personal question, and personal lookups are uncached',async()=>{
 clearRetrievalCache();
 const {trace,fetcher}=network();
 const personal={...input,role:'General reader',question:'I have asthma after rehearsing with an orchestra for 11 nights.'};
 for(let i=0;i<2;i++){
  const packet=await retrieveLiteraturePacket(personal,env,undefined,fetcher,assets);
  assert.ok(packet.retrieved_sources.length);
 }
 const planners=trace.filter(x=>x.url===HF_CHAT_URL);
 assert.equal(planners.length,2);
 for(const plan of planners)assert.deepEqual(JSON.parse(plan.body.messages[1].content).words,['asthma']);
 assert.doesNotMatch(decodeURIComponent(JSON.stringify(trace)),/orchestra|rehearsing|11 nights|I have asthma/i);
});

test('blocked and offline questions report an evidence gap without making outbound requests',async()=>{
 clearRetrievalCache();
 let dispatches=0;
 const fetcher=async()=>{dispatches++;throw Error('Unexpected dispatch')};
 for(const question of ['My asthma case contact is test@example.invalid','How can I do the stitching myself?','I cannot breathe right now']){
  const packet=await retrieveLiteraturePacket({...input,question},env,undefined,fetcher,assets);
  assert.deepEqual(packet.query_decomposition,[]);assert.deepEqual(packet.retrieved_sources,[]);assert.ok(packet.evidence_gaps.length);
 }
 const offline={...env,RETRIEVAL_LIVE:'off'};
 const packet=await retrieveLiteraturePacket(input,offline,undefined,fetcher,assets);
 assert.deepEqual(packet.retrieved_sources,[]);assert.match(packet.evidence_gaps[0],/disabled/);
 const local={sources:[{id:'local'}]};
 assert.equal(await retrieveEvidence(input,local,offline,undefined,fetcher,assets),local);
 assert.equal(dispatches,0);
});
