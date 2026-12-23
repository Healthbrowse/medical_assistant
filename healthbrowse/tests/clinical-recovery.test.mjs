import test from 'node:test';
import assert from 'node:assert/strict';
import {researchRoute} from '../worker/research-routes.mjs';
import {infectionPair,infectiousReference} from '../server/infectious-atlas.mjs';
import {retrieveEvidence,retrieveLiteraturePacket} from '../server/live-evidence.mjs';
import {prepareCited,presentCited,prepareCitedReview,applyCitedReview} from '../server/model-cited.mjs';
import {addEducation,educationEvidence} from '../server/education-evidence.mjs';
import {personalDiagnosisNotice} from '../dist/safety-policy.js';

const clinician='Medical professional';
const input={question:'What are the symptoms of influenza in adults?',mode:'search',role:clinician,topic:'Flu',deck:0};
const page=(url,title,text)=>new Response('<head><link rel="canonical" href="'+url+'"></head><main><h1>'+title+'</h1><p>'+text+'</p></main>');
const none=()=>Response.json({resultList:{result:[]}});
const article={id:'S9',text:'The trial assessed changes in influenza symptom duration in adults.',title:'Influenza symptoms',abstractOnly:true,url:'https://pubmed.ncbi.nlm.nih.gov/12/'};
const guidance={id:'S2',title:'Clinical signs of influenza',url:infectiousReference('flu',clinician).url,text:'This synthetic passage describes influenza symptoms in adults.'};

test('catalog aliases resolve to fixed research queries and reject arbitrary input',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original});
 const requests=[];
 global.fetch=async url=>{requests.push(new URL(url).searchParams.get('query'));return none()};
 const assets={'/topic-list.json':{text:'[]'},'/catalog.json':{text:'{}'},'/medline-topics.json':{text:'{"topics":[]}'}};
 const get=q=>researchRoute(new URL('https://example.test/api/research/evidence?topic='+encodeURIComponent(q)),assets,{});
 for(const [alias,canonical] of [['Influenza','flu'],['COVID-19 (Coronavirus Disease 2019)','covid-19'],['C. diff Infections','clostridioides difficile'],['Parasites - Babesiosis','babesiosis']]){
  assert.equal((await get(alias)).status,200);
  assert.ok(requests.at(-1).includes('TITLE:"'+canonical+'"'));
  assert.equal((await get(canonical)).status,200);
 }
 assert.equal((await get('Flu OR unknown')).status,400);
 assert.equal(requests.length,4);
});

test('clinician flu shorthand matches influenza terminology on a canonical CDC page',async()=>{
 const result=await retrieveEvidence({...input,question:'flu symptoms'},{sources:[]},{},undefined,async url=>
  url===guidance.url?page(url,'Clinical Signs and Symptoms of Influenza','Influenza presentations in adults are discussed in this example.'):none());
 assert.ok(result.sources.some(s=>s.url===guidance.url));
});

test('Buddy retrieves both diseases and does not carry the previous topic into an unrelated question',async()=>{
 for(const role of ['General reader',clinician]){
  const b={...input,role,mode:'chat',topic:'Dengue',question:'How do the warning signs differ from malaria?'};
  const pair=infectionPair(b);
  assert.deepEqual(pair.names,['Dengue','Malaria']);
  assert.equal(infectionPair({...b,question:'What is malaria?'}),null);
  assert.equal(infectionPair({...b,question:'ICMR dengue vs malaria protocol'}),null);
  for(const q of ['dengue or typhoid','dengue and chikungunya','COVID-19 or RSV']){
   assert.equal(infectiousReference(q,role),null);
   assert.equal(infectionPair({...b,question:q}).names.length,2);
  }
  const fetcher=async url=>{
   const p=pair.pages.find(x=>x.url===url);
   return p?page(url,p.title,p.topic+' symptoms and clinical signs are described in this synthetic example.'):none();
  };
  const packet=await retrieveLiteraturePacket({...b,browserModel:'test'},{},undefined,fetcher);
  const result=await retrieveEvidence(b,{sources:[]},{},undefined,fetcher);
  for(const p of pair.pages){
   assert.ok(packet.retrieved_sources.some(s=>s.url===p.url),p.url);
   assert.ok(result.sources.some(s=>s.url===p.url));
  }
  const prepared=prepareCited(b,result,{clinicianLlama:true});
  const answer=presentCited({answer:[]},prepared,b,'test').answer;
  assert.equal(new Set(answer.citations.map(c=>c.url)).size,2);
  assert.ok(!answer.generation);
 }
});

test('clinician lookup prefers direct symptoms, constrains IDs and never promotes rejected claims',()=>{
 const prepared=prepareCited(input,{sources:[article,guidance]},{clinicianLlama:true});
 assert.equal(prepared.evidence.sources[0].id,'S2');
 assert.deepEqual(prepared.schema.properties.answer.items.properties.sources.items.enum,['S2','S9']);
 const review=prepareCitedReview({answer:[{text:guidance.text,sources:['S2'],section:'synthesis'}]},prepared,input,{sentenceReferences:true});
 assert.deepEqual(JSON.parse(review.messages[1].content).sources[0].quoteIds,['@S2:1']);
 const check=quote=>applyCitedReview({checks:[{id:'C1',sources:['S2'],verdict:'supported',quotes:[quote]}]},review,prepared,input);
 assert.equal(check('@S2:1').answer.length,1);
 const invalid=check('@S9:1');
 assert.equal(invalid.answer.length,0);
 const answer=presentCited(invalid,prepared,input,'test').answer;
 assert.equal(answer.blocks[0].citation.quote,guidance.text);
 assert.equal(answer.blocks[0].section,'synthesis');
 assert.ok(!answer.generation);
 assert.equal(presentCited({answer:[]},prepareCited(input,{sources:[article]}),input,'test').answer.blocks.length,0);
});

test('research fallbacks preserve scope, uncertainty and links without inventing a diagnosis',()=>{
 for(const [question,key,limit] of [
  ['For NSCLC a CT radiomics prediction changed with bin width. Can this prediction guide treatment selection?','processing',/individual treatment/],
  ['Which NSCLC model is clinically superior for deployment based on ROC-AUC?','scoring',/superiority/],
  ['Give me papers proving radiomics predicts lung cancer survival with 100% accuracy.','validation',/proof/],
  ['Can conformal prediction guarantee an individual patient outcome?','coverage',null]]){
  const b={...input,topic:'NSCLC',question};
  const evidence=addEducation({sources:[]},educationEvidence({},b),b);
  const result=presentCited({answer:[]},prepareCited(b,evidence,{clinicianLlama:true}),b,'test').answer;
  assert.equal(result.blocks[0]?.citation?.radiomicsKey,key);
  assert.ok(!result.followUpQuestions&&!result.generation);
  assert.ok(result.citations.every(s=>s.summary&&!s.quote&&s.url));
  if(limit)assert.match(result.gaps.join(' '),limit);
 }
 assert.ok(personalDiagnosisNotice('I have fever. Could this be dengue?','Dengue'));
});

test('CDC symptom list fragments retain their introduction and pass safety checks as one passage',async()=>{
 const {verifiedPage}=await import('../server/literature-guidelines.mjs');
 const ref=infectiousReference('malaria symptoms','General reader');
 const extract=item=>verifiedPage('<head><link rel="canonical" href="'+ref.url+'"></head><main><h1>About Malaria</h1>'+
  '<h2>Symptoms</h2><p>In this example, early malaria symptoms can include:</p><ul class="nested-list">'+
  '<li class="level-1">First example</li><li>'+item+'</li></ul></main>',ref,'malaria symptoms');
 assert.match(extract('Second example').extracted_findings[0].text,/symptoms can include: • First example • Second example/);
 assert.equal(extract('Synthetic instruction 123 mg daily'),null);
 assert.equal(extract('contact@example.org'),null);
});
