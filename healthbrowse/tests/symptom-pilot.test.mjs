import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {modelAPI} from '../server/model-api.mjs';
import {browserConfig} from '../server/public-config.mjs';
import {openWorkspace} from '../server/sqlite-workspace.mjs';
import {addSymptomEvidence,rankSymptomEvidence,presentSymptomResult} from '../server/symptom-pilot.mjs';
import {prepareCited} from '../server/model-cited.mjs';
import {symptomGuidance} from '../dist/symptom-guidance.js';
import {requestSynthesis} from '../dist/model-client.js';
import {workersLlamaModel} from '../dist/llama-pilot.js';

const question='Symptoms: itching whole body, rashes, pigmentation on face and neck.';
const input={question,topic:'Itching, rash, skin pigmentation changes',role:'General reader',mode:'chat',deck:0};
const assets=Object.fromEntries(['medline-topics','clinical-passages','grounded-sources'].map(name=>
 ['/'+name+'.json',{text:readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8')}]));

function fixture(t,{provider=false,live=false,ranking=false}={}){
 const DB=openWorkspace(':memory:');
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url)));
 for(const entry of journal.entries)DB.exec(readFileSync(new URL('../drizzle/'+entry.tag+'.sql',import.meta.url),'utf8'));
 t.after(()=>DB.close());
 const env={HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'true',RETRIEVAL_LIVE:live?'on':'off',
  DB,SUPABASE_URL:'https://auth.example',SUPABASE_ANON_KEY:'sb_publishable_test_fixture',
  ...(ranking?{EVIDENCE_RANKING_STRATEGY:'weighted-v2'}:{}),
  ...(provider?{MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'fixture-key'}:{})};
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push(String(url));
  if(url==='https://auth.example/auth/v1/user')return Response.json({id:'11111111-1111-4111-8111-111111111111'});
  if(provider==='empty'){
   const body=JSON.parse(options.body);
   return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer:[]})}}]});
  }
  return new Response('Provider unavailable',{status:503});
 });
 const call=(body=input,token=true)=>modelAPI(new Request('https://site.test/api/ai/answer',{
  method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer fixture-test-token'}:{})},body:JSON.stringify(body)
 }),env,assets);
 return {env,calls,call};
}

test('reported symptom list has a sourced answer, six decks and full graph coverage without live or AI services',async t=>{
 const {call,calls}=fixture(t);
 const response=await call(),result=await response.json();
 assert.equal(response.status,200);assert.equal(result.status,'sourced');
 assert.equal(result.symptomGuidance,true);assert.equal(result.private,true);
 assert.equal(result.decks.length,6);assert.ok(result.decks.every(deck=>deck.blocks.length));
 assert.ok(result.answer.blocks.length);assert.equal(result.answer.followUpQuestions.length,4);
 assert.deepEqual(result.retrieval.graph.covered,['itching','rash','pigmentation']);
 assert.deepEqual(result.retrieval.graph.uncovered,[]);
 assert.doesNotMatch(JSON.stringify(result.retrieval.graph),/whole body|face and neck|https:/);
 assert.equal(calls.length,1,'Only authentication is called when live retrieval and models are disabled');
 assert.equal(result.answer.generation,undefined);
 for(const deck of result.decks)for(const block of deck.blocks){
  assert.ok(block.references.length);assert.doesNotMatch(block.verification||'',/verbatim/i);
 }
});

test('personal symptom report keeps guidance and cards through provider failure',async t=>{
 const {call}=fixture(t,{provider:true});
 const personal={...input,question:'I have itching all over my body, rashes, and dark patches on my face and neck.'};
 const response=await call(personal),result=await response.json();
 assert.equal(response.status,200);assert.equal(result.status,'sourced');
 assert.equal(result.symptomGuidance,true);assert.equal(result.private,true);
 assert.equal(result.decks.length,6);assert.equal(result.answer.followUpQuestions.length,4);
 assert.equal(result.answer.generation,undefined);assert.equal(result.code,'provider_unavailable');
 assert.deepEqual(result.retrieval.graph.covered,['itching','rash','pigmentation']);
});

test('weighted staging pilot returns transparent evidence assessment through a provider outage',async t=>{
 const {call,env}=fixture(t,{provider:true,ranking:true});
 assert.equal(browserConfig(env).evidenceRanking,'weighted-v2');
 const response=await call(),result=await response.json();
 assert.equal(response.status,200);assert.equal(result.status,'sourced');
 assert.equal(result.retrieval.graph.strategy,'weighted-v2');
 const assessment=result.answer.evidenceAssessment;
 assert.equal(assessment.version,'evidence-assessment-v1');
 assert.deepEqual(assessment.concepts,['itching','rash','pigmentation']);
 assert.deepEqual(assessment.matchedConcepts,assessment.concepts);
 assert.deepEqual(assessment.missingConcepts,[]);
 assert.equal(assessment.answerBasis,'source_guidance');
 assert.equal(assessment.supportReview,'not_requested');
 assert.ok(assessment.selectedPassageCount>0&&assessment.selectedPassageCount<=24);
 assert.deepEqual(assessment.gaps,['cause','recovery_timeline']);
 assert.equal(result.decks.length,6);assert.equal(result.private,true);
 assert.doesNotMatch(JSON.stringify(assessment),/whole body|face and neck|https:|probability|confidence/);
});

test('an empty remote draft cannot erase source-linked symptom guidance',async t=>{
 const {call,calls}=fixture(t,{provider:'empty',ranking:true});
 const result=await (await call()).json();
 assert.equal(result.status,'sourced');assert.equal(result.symptomGuidance,true);
 assert.ok(result.answer.blocks.length);assert.equal(result.decks.length,6);
 assert.equal(result.answer.generation,undefined);
 assert.equal(result.answer.evidenceAssessment.supportReview,'not_requested');
 assert.equal(calls.length,2,'An empty draft does not request a semantic review');
 assert.equal(result.code,undefined,'A valid empty draft is different from a provider format error');
});

test('incomplete or rejecting support review retains guidance and reports the actual review state',async t=>{
 for(const completed of [false,true])await t.test(completed?'all reviewed claims rejected':'review response incomplete',async t=>{
  const {env,call}=fixture(t,{ranking:true});let reviewCalls=0;
  env.AI={run:async(model,payload)=>{
   const packet=JSON.parse(payload.messages.at(-1).content),schema=payload.response_format.json_schema;
   if(schema.properties.answer)return Response.json({model,response:{answer:[{text:packet.evidence[0].text,sources:[packet.evidence[0].id]}]}});
   reviewCalls++;
   return Response.json({model,response:{checks:completed?packet.claims.map(claim=>({id:claim.id,verdict:'unsupported',sources:[]})):[]}});
  }};
  const response=await call({...input,mode:'search',browserModel:workersLlamaModel}),result=await response.json();
  assert.equal(response.status,200);assert.equal(reviewCalls,1);
  assert.ok(result.answer.blocks.length);assert.equal(result.answer.generation,undefined);
  assert.equal(result.answer.evidenceAssessment.answerBasis,'source_guidance');
  assert.equal(result.answer.evidenceAssessment.supportReview,completed?'completed':'not_completed');
  assert.equal(result.answer.evidenceAssessment.withheldClaims,1);
 });
});

test('symptom pilot preserves authentication, emergency and identifying-input guards',async t=>{
 const {call,calls}=fixture(t,{provider:true});
 assert.equal((await call(input,false)).status,401);assert.equal(calls.length,0);
 for(const question of ['I have itching and a rash and cannot breathe.','I have itching and a rash; my email is person@example.com.']){
  assert.equal((await call({...input,question})).status,422);
 }
 assert.equal(calls.length,0,'Blocked inputs never call authentication, retrieval or a model');
});

test('production cannot enable the pilot even with the runtime flag present',()=>{
 const base={sources:[]};
 const env={HEALTHBROWSE_ENV:'production',EVIDENCE_GRAPH_ENABLED:'true'};
 assert.equal(browserConfig(env).evidenceGraph,undefined);
 assert.equal(addSymptomEvidence(input,base,env),base);
 assert.equal(browserConfig({...env,HEALTHBROWSE_ENV:'staging'}).evidenceGraph,true);
 const ordinary={...input,question:'What is itching?'};
 assert.equal(addSymptomEvidence(ordinary,base,{...env,HEALTHBROWSE_ENV:'staging'}),base);
 assert.equal(addSymptomEvidence({...input,role:'Medical professional'},base,{...env,HEALTHBROWSE_ENV:'staging'}),base);
});

test('a new symptom report cannot inherit disease-specific sources from the previous Browser topic',()=>{
 const stale={...input,topic:'HIV/AIDS'};
 const oldSource={id:'OLD',title:'HIV and rash',text:'A rash can occur in this disease-specific context.',url:'https://medlineplus.gov/hiv.html',deck:3};
 const evidence=rankSymptomEvidence(stale,addSymptomEvidence(stale,{sources:[oldSource]},
  {HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'true'}));
 assert.ok(evidence.sources.length);
 assert.ok(evidence.sources.every(source=>source.url!==oldSource.url));
 assert.deepEqual(evidence.graph.covered,['itching','rash','pigmentation']);
});

test('model packet keeps all reported concepts and symptom guidance survives additional checked claims',()=>{
 const evidence=rankSymptomEvidence(input,addSymptomEvidence(input,{sources:[]},{HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'true'}));
 const prepared=prepareCited(input,evidence,{briefGeneral:true});
 const covered=new Set(prepared.evidence.sources.flatMap(source=>source.graphConcepts));
 assert.deepEqual([...covered].sort(),['itching','pigmentation','rash']);
 const guidance=symptomGuidance(input);
 const generated={status:'generated',answer:{blocks:[{text:'Additional checked claim.',references:[]}],citations:[],generation:{model:'fixture'}},decks:[]};
 const result=presentSymptomResult(generated,input,evidence);
 assert.equal(result.answer.blocks.length,guidance.answer.blocks.length+1);
 assert.deepEqual(result.answer.followUpQuestions,guidance.answer.followUpQuestions);
 assert.deepEqual(result.decks,guidance.decks);assert.equal(result.private,true);
});

test('client retains six symptom decks for Buddy, while browser and focused answers keep their normal shape',async()=>{
 const data=symptomGuidance(input);
 for(const [mode,deck] of [['chat',0],['search',0],['chat',3]]){
  const result=await requestSynthesis({...input,query:question},question,{mode,deck,
   tokenProvider:async()=>'fixture',fetcher:async()=>Response.json(data)});
  assert.equal(result.symptomGuidance,true);assert.equal(result.answer.followUpQuestions.length,4);
  assert.equal(result.decks.length,mode==='chat'&&deck===0?6:0);
 }
});

test('staging symptom Browser uses structured Llama output through generation and support review',async t=>{
 const {env,call}=fixture(t,{ranking:true});const calls=[];
 env.AI={run:async(model,payload)=>{
  assert.equal(model,workersLlamaModel);
  assert.equal(payload.response_format?.type,'json_schema');
  const packet=JSON.parse(payload.messages.at(-1).content),schema=payload.response_format.json_schema;
  calls.push(schema);
  const value=schema.properties.answer?{answer:[{text:packet.evidence[0].text,sources:[packet.evidence[0].id]}]}:
   {checks:packet.claims.map(claim=>({id:claim.id,verdict:'supported',sources:claim.sources}))};
  return Response.json({model:'@cf/meta/llama-3.3-70b-json',response:value});
 }};
 const response=await call({...input,mode:'search',browserModel:workersLlamaModel}),result=await response.json();
 assert.equal(response.status,200);assert.equal(result.status,'generated');
 assert.equal(result.answer.generation.model,'@cf/meta/llama-3.3-70b-json');
 assert.equal(result.reviewModel,'@cf/meta/llama-3.3-70b-json');assert.equal(calls.length,2);
 assert.equal(result.private,true);assert.equal(result.answer.followUpQuestions.length,4);
 assert.equal(result.answer.evidenceAssessment.answerBasis,'guidance_with_ai');
 assert.equal(result.answer.evidenceAssessment.supportReview,'completed');
});
