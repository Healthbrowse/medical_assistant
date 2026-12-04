import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {modelAPI} from '../server/model-api.mjs';
import {prepareCited,prepareCitedReview} from '../server/model-cited.mjs';
import {browserModelRoutes,buddyEndpoint,modelEndpoint} from '../server/model-provider.mjs';
import {buddyModelNames} from '../server/public-config.mjs';
import {llamaPilotModel as model} from '../dist/llama-pilot.js';

const assets=Object.fromEntries(['medline-topics','clinical-passages','grounded-sources'].map(name=>[
 '/'+name+'.json',{text:readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8')}
]));
const base={HEALTHBROWSE_ENV:'staging',MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'fixture-only',
 RETRIEVAL_LIVE:'off',SUPABASE_URL:'https://auth.example',SUPABASE_ANON_KEY:'sb_publishable_fixture',
 DB:{prepare:()=>({bind:()=>({first:async()=>null,run:async()=>({meta:{changes:1}})})})}};

test('Llama is an opt-in General choice scoped to staging and its dedicated binding',()=>{
 const env={...base,LLAMA_SERVICE:{fetch(){}}};
 assert.equal(buddyEndpoint(env,model,'general').model,model);
 assert.equal(buddyEndpoint(env,model,'professional'),null);
 assert.ok(browserModelRoutes(env).has(model));
 assert.ok(!browserModelRoutes(env,'professional').has(model));
 assert.equal(buddyModelNames(env).llamaPilot.general,model);
 assert.equal(buddyModelNames(env).preferred,'sarvam');
 assert.notEqual(modelEndpoint(env,'general').model,model);
 for(const unavailable of [base,{...env,HEALTHBROWSE_ENV:'production'},{...env,HEALTHBROWSE_ENV:'preview'},
  {...env,MODEL_DISABLED_MODELS:model},{...base,MONAI_SERVICE:env.LLAMA_SERVICE}]){
  assert.equal(buddyModelNames(unavailable).llamaPilot,undefined);
  assert.ok(!browserModelRoutes(unavailable).has(model));
 }
});

test('production offers General users only the dedicated production Ollama binding',()=>{
 const production={fetch(){}},staging={fetch(){}};
 const env={...base,HEALTHBROWSE_ENV:'production',PRODUCTION_LLAMA_SERVICE:production,LLAMA_SERVICE:staging};
 assert.equal(buddyEndpoint(env,model,'general').service,production);
 assert.equal(browserModelRoutes(env).get(model).service,production);
 assert.deepEqual(buddyModelNames(env).llamaPilot,{general:model,professional:null,label:'Llama 3.2 3B'});
 assert.equal(buddyEndpoint(env,model,'professional'),null);
 assert.ok(!browserModelRoutes(env,'professional').has(model));
 assert.notEqual(modelEndpoint(env,'general').model,model);
 for(const unavailable of [{...env,MODEL_DISABLED_MODELS:model},{...env,PRODUCTION_LLAMA_SERVICE:undefined},
  {...env,HEALTHBROWSE_ENV:'preview'},{...base,PRODUCTION_LLAMA_SERVICE:production}]){
  assert.equal(buddyModelNames(unavailable).llamaPilot,undefined);
  assert.ok(!browserModelRoutes(unavailable).has(model));
 }
 assert.equal(buddyEndpoint({...env,HEALTHBROWSE_ENV:'staging'},model,'general').service,staging);
});

for(const [environment,binding] of [['staging','LLAMA_SERVICE'],['production','PRODUCTION_LLAMA_SERVICE']]){
test(`selected General Browser and Buddy generate and review via the ${environment} Ollama service`,async t=>{
 const calls=[];
 let draftContext;
 let reported=model,approve=true;
 const env={...base,HEALTHBROWSE_ENV:environment,[binding]:{async fetch(request){
  calls.push(request.url);
  assert.equal(request.url,'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(request.redirect,'manual');
  assert.equal(request.headers.has('authorization'),false);
  assert.equal(request.headers.has('cookie'),false);
  const body=await request.json(),packet=JSON.parse(body.messages[1].content);
  assert.equal(body.model,model);assert.equal(body.response_format.type,'json_schema');
  assert.ok(body.max_tokens<=384);
  const schema=body.response_format.json_schema.schema.properties;
  if(packet.claims){
   const {task,claims,...reviewContext}=packet;
   assert.deepEqual(reviewContext,draftContext.packet);
   assert.equal(body.messages[0].content,draftContext.system);
   assert.match(task,/Reject/);
   assert.equal(schema.checks.minItems,claims.length);
   assert.equal(schema.checks.maxItems,packet.claims.length);
   assert.deepEqual(schema.checks.items.properties.sources.items.enum,packet.evidence.map(s=>s.id));
   assert.deepEqual(schema.checks.items.properties.id.enum,packet.claims.map(c=>c.id));
  }else{
   const {task,...context}=packet;
   draftContext={packet:context,system:body.messages[0].content};
   assert.equal(schema.answer.maxItems,1);
   assert.ok(packet.evidence.length>0&&packet.evidence.length<=2);
   assert.deepEqual(schema.answer.items.properties.sources.items.enum,packet.evidence.map(s=>s.id));
   assert.equal(packet.deckEvidence,undefined);
  }
  const source=packet.evidence?.[0];
  const output=packet.claims?{checks:packet.claims.map(c=>({id:c.id,verdict:approve?'supported':'unsupported',sources:c.sources}))}
   :{answer:[{text:source.text.split(/(?<=[.!?])\s+/)[0],sources:[source.id]}],...(packet.deckEvidence?{deckClaims:[]}:{})};
  return Response.json({model:reported,choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
 }}};
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'https://auth.example/auth/v1/user');
  return Response.json({id:'11111111-1111-4111-8111-111111111111'});
 });
 const run=async(mode,role='General')=>{
  const req=new Request('https://desk.test/api/ai/answer',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer synthetic-session'},
   body:JSON.stringify({mode,role,topic:'Asthma',question:'What is asthma?',deck:0,[mode==='chat'?'buddyModel':'browserModel']:model})});
  return modelAPI(req,env,assets).then(r=>r.json());
 };
 for(const mode of ['search','chat']){
  let data=await run(mode);
  assert.equal(data.status,'generated',JSON.stringify([data.code,data.message]));
  assert.equal(data.model,model);assert.equal(data.reviewModel,model);
  for(const phase of ['retrievalAndPreparation','generation','supportReview'])assert.ok(data.timingsMs[phase]>=0);
  assert.ok(data.answer.blocks.some(b=>b.references?.some(r=>r.quote&&r.url)));
  assert.equal(calls.length,2);calls.length=0;
  data=await run(mode,'Clinicians');assert.equal(data.code,mode==='chat'?'buddy_model_unavailable':'browser_model_unavailable');
  assert.equal(calls.length,0);
 }
 approve=false;
 const withheld=await run('chat');
 assert.equal(withheld.status,'sourced');assert.equal(withheld.model,null);assert.equal(withheld.draftModel,model);
 reported='llama3.2:1b';calls.length=0;
 assert.equal((await run('chat')).code,'provider_model_mismatch');assert.equal(calls.length,1);
});
}

test('the Llama reviewer keeps other evidence and qualifiers for a broader question',()=>{
 const input={mode:'search',role:'General reader',topic:'Asthma',question:'What symptoms can asthma cause?'};
 const evidence={sources:[
  {id:'S1',text:'Asthma can cause coughing.',heading:'Asthma',scopeTerms:['asthma']},
  {id:'S2',text:'Symptoms may vary among people with asthma.',heading:'Asthma',scopeTerms:['asthma']},
  {id:'S3',text:'Asthma can cause shortness of breath.',heading:'Asthma',scopeTerms:['asthma']}
 ]};
 const prepared=prepareCited(input,evidence,{briefGeneral:true});
 assert.equal(prepared.schema.properties.answer.maxItems,2);
 const check=prepareCitedReview({answer:[{text:'Asthma can cause coughing.',sources:['S1']}]},prepared,input);
 const packet=JSON.parse(check.messages[1].content);
 assert.equal(packet.evidence.length,3);
 assert.deepEqual(packet.evidence.find(s=>s.id==='S2').scopeTerms,['asthma']);
 assert.equal(packet.claims.length,1);
});
