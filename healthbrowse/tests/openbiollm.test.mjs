import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {respond} from '../worker/routes.mjs';
import {requestSynthesis} from '../dist/model-client.js';
import {openBioEndpoint,openBioModel,openBioPrompt,completeOpenBio} from '../server/openbiollm.mjs';
import {medicalTopicIndex} from '../server/live-evidence.mjs';
import {publicResearchInput,researchTimeouts,selectedResearchTimeouts} from '../dist/openbiollm-research.js';
import {openWorkspace} from '../server/sqlite-workspace.mjs';
import {workersModels} from '../server/workers-ai.mjs';
import {SARVAM_FLASH_MODEL} from '../server/sarvam-client.mjs';

const origin='https://asrivastav-healthbrowse-openbiollm.hf.space';
const call=origin+'/gradio_api/call/generate';
const staging={
 HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',CLINICIAN_MODEL_PROVIDER:'huggingface-space',
 CLINICIAN_SPACE_URL:origin,CLINICIAN_MODEL:openBioModel,HB_API_KEY:'synthetic-space-credential',
 MODEL_PROVIDER:'workers-ai',SUPABASE_URL:'https://auth.example',SUPABASE_ANON_KEY:'sb_publishable_fixture',
 RETRIEVAL_LIVE:'off',DB:{prepare:()=>({bind:()=>({first:async()=>null,run:async()=>({meta:{changes:1}})})})}
};
const assets=Object.fromEntries(['medline-topics','clinical-passages','grounded-sources','topic-list'].map(name=>
 ['/'+name+'.json',{text:readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8')}]));
const clinician={id:'11111111-1111-4111-8111-111111111111',app_metadata:{healthbrowse_clinician:true}};
const input={role:'Clinicians',topic:'Leukemia',question:'What is leukemia?',mode:'search',deck:0};
const signal=new AbortController().signal;
const passage={id:'S1',text:'This public source contains supporting evidence.'};
const evidenceMessages=[{role:'system',content:''},{role:'user',content:JSON.stringify({question:input.question,evidence:[passage]})}];
const testSchema={type:'object',properties:{answer:{type:'array',items:{type:'string'}}},required:['answer']};

function eventStream(content){
 const wire='event: heartbeat\r\ndata: null\r\n\r\nevent: generating\r\ndata: ["partial"]\r\n\r\nevent: complete\r\ndata: '+JSON.stringify([content])+'\r\n\r\n';
 const bytes=new TextEncoder().encode(wire);
 return new Response(new ReadableStream({start(controller){
  for(let i=0;i<bytes.length;i+=7)controller.enqueue(bytes.slice(i,i+7));
  controller.close();
 }}));
}
function gateway(t,{user=clinician,outcome='success',workerDown=false,settings={}}={}){
 const calls=[],draftClaim=s=>({text:s.text.split(/(?<=[.!?])\s+/)[0],sources:[s.id],section:'synthesis'});
 const env={...staging,...settings,AI:{async run(model,payload){
  const data=JSON.parse(payload.messages[1].content);
  calls.push({kind:data.claims?'review':'backup',model,data});
  if(data.claims&&outcome==='review-refusal')return Response.json({model,refusal:true});
  if(workerDown)return new Response(null,{status:503});
  if(outcome==='review-stall'&&data.claims)return new Promise(()=>{});
  const reply=data.claims?{checks:data.claims.map(claim=>({
   id:claim.id,verdict:'supported',sources:claim.sources,...(model===workersModels.professional?{quotes:[outcome==='unsupported'?'@'+claim.sources[0]+':1':claim.text]}:{})
  }))}:{answer:[draftClaim(data.evidence[0])],...(data.deckEvidence?{deckClaims:[]}:{})};
  if(model===workersModels.general)for(const claim of reply.answer||[])delete claim.section;
  return Response.json({model,response:reply});
 }}};
 let prompt;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  if(url==='https://auth.example/auth/v1/user'){calls.push({kind:'auth'});return Response.json(user)}
  if(url==='https://api.sarvam.ai/v2/chat/completions'&&env.MODEL_PROVIDER==='sarvam'){
   const body=JSON.parse(init.body),data=JSON.parse(body.messages[1].content);
   const reviewing=Array.isArray(data.claims);
   calls.push({kind:reviewing?'sarvam-review':'sarvam-backup'});
   assert.equal(body.reasoning_effort,'none');
   assert.ok(body.max_tokens<=1024);
   assert.doesNotMatch(init.body,/synthetic-space-credential|synthetic-session|Hidden Surname/);
   if(reviewing){assert.ok(data.claims.length);assert.ok(data.sources.length)}
   else assert.ok(data.evidence?.length);
   if(outcome==='alternate-review-down'&&reviewing)return new Response(null,{status:503});
   if(outcome==='review-refusal'&&reviewing)return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{refusal:'Synthetic refusal'}}]});
   const value=reviewing
     ?{checks:data.claims.map(c=>({id:c.id,verdict:'supported',sources:c.sources,quotes:[c.text]}))}
     :{answer:[draftClaim(data.evidence[0])],...(data.deckEvidence?{deckClaims:[]}:{})};
   return Response.json({model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
  }
  if(url!==call&&url!==call+'/bde123'){
   calls.push({kind:'live-lookup'});
   if(outcome==='slow-lookup')return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
   assert.fail('Unexpected network call');
  }
  assert.equal(init.redirect,'manual');
  if(url===call){
   const body=JSON.parse(init.body);
   calls.push({kind:'submit',body});
   assert.deepEqual(Object.keys(body),['data']);
   assert.equal(body.data[1],staging.HB_API_KEY);
   assert.equal(body.data.length,2);
   assert.equal(new Headers(init.headers).has('authorization'),false);
   prompt=body.data[0];
   if(outcome==='quota')return new Response(null,{status:429});
   if(outcome==='timeout')return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
   return Response.json({event_id:'bde123'});
  }
  assert.equal(url,call+'/bde123');assert.equal(init.body,undefined);
  calls.push({kind:'event'});
  if(outcome==='cold')await new Promise(resolve=>setTimeout(resolve,70));
  if(outcome==='event-stall'||outcome==='alternate-review-down')return new Response(new ReadableStream({cancel(){calls.push({kind:'cancelled'})}}));
  if(outcome==='queue-closed'||(outcome==='queue-recovers'&&calls.filter(c=>c.kind==='event').length===1))
   return new Response('event: error\ndata: "Connection closed by visitor on queue success"\n\n');
  if(outcome==='outage')return new Response('event: error\ndata: null\n\n');
  if(outcome==='invalid')return eventStream('{"answer":');
  if(outcome==='refusal')return eventStream('I cannot answer this request.');
  const packet=JSON.parse(prompt.split('\n').at(-1));
  const answer=[draftClaim(packet.passages[0])];
  if(outcome==='plain-json'){
   delete answer[0].section;
   return eventStream('Here is the requested JSON: '+JSON.stringify({answer}));
  }
  if(outcome==='unsupported')answer[0].text='The reported mortality was 987 percent.';
  return eventStream(JSON.stringify({answer,...(prompt.includes('"deckClaims"')?{deckClaims:[]}:{})}));
 });
 const request=(body,token='synthetic-session-123')=>respond(new Request('https://desk.example/api/ai/answer',{
  method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)
 }),env,assets);
 return {env,calls,request};
}

test('Space credential is bound to the research origin, checkpoint and feature switch',()=>{
 assert.equal(openBioEndpoint(staging).model,openBioModel);
 for(const change of [{HEALTHBROWSE_ENV:'development'},{HEALTHBROWSE_ENV:undefined},{OPENBIOLLM_ENABLED:'false'},{CLINICIAN_SPACE_URL:origin+'.example'},
  {CLINICIAN_MODEL:'other'},{HB_API_KEY:''},{CLINICIAN_MODEL_PROVIDER:'groq'},{MODEL_DISABLED_MODELS:openBioModel}])
  assert.equal(openBioEndpoint({...staging,...change}),null);
});

test('Wrangler branch Previews disable OpenBioLLM by default and preserve explicit research route isolation',async()=>{
 const {build}=await import('esbuild');
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
 const withKey=vars=>({...vars,HB_API_KEY:'fixture-worker-secret'});
 for(const branch of ['staging','feature/openbiollm-clinician-integration','feature/other','main','']){
  const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:
   "export {openBioEndpoint,openBioEnabled} from './server/openbiollm.mjs'"},
   define:{HEALTHBROWSE_BUILD_BRANCH:JSON.stringify(branch)},bundle:true,format:'esm',write:false});
  const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const eligible=branch==='staging'||branch==='feature/openbiollm-clinician-integration';
  assert.equal(api.openBioEnabled(config.previews.vars),false,branch);
  assert.equal(api.openBioEndpoint(withKey(config.previews.vars)),null,branch);
  const explicit={...config.previews.vars,OPENBIOLLM_ENABLED:'true'};
  assert.equal(api.openBioEnabled(explicit),eligible,branch);
  assert.equal(api.openBioEndpoint(withKey(explicit))?.model,eligible?openBioModel:undefined,branch);
  assert.equal(api.openBioEndpoint(config.previews.vars),null);
  assert.equal(api.openBioEnabled({...config.previews.vars,OPENBIOLLM_ENABLED:'false'}),false);
  assert.equal(api.openBioEndpoint(withKey(config.vars)).model,openBioModel);
  assert.equal(api.openBioEndpoint(config.vars),null);
  assert.equal(api.openBioEndpoint(withKey(config.env.staging.vars)),null);
 }
});

test('compact prompt retains whole passages and original IDs within the deployed token limit',()=>{
 const data={question:input.question,evidence:[{id:'S0',text:'🧬'.repeat(5000)},passage],history:['CONFIDENTIAL']};
 const prompt=openBioPrompt([{}, {content:JSON.stringify(data)}],testSchema);
 assert.ok(Buffer.byteLength(prompt)<=3600);assert.ok(prompt.includes(passage.text));
 assert.doesNotMatch(prompt,/S0|CONFIDENTIAL/);
 assert.throws(()=>openBioPrompt([{}, {content:JSON.stringify({question:'q',claims:[],sources:data.evidence})}],testSchema),{code:'provider_output_invalid',failureStage:'prompt_packet'});
});

test('adapter parses split SSE frames and a JSON code fence without accepting partial output',async t=>{
 const responses=[Response.json({event_id:'ticket_1'}),eventStream('```json\n{"answer":["évidence"]}\n```')];
 t.mock.method(globalThis,'fetch',async()=>responses.shift());
 const result=await completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal);
 assert.deepEqual(result.value,{answer:['évidence']});assert.equal(responses.length,0);
});

test('malformed tickets, truncated streams, wrong schema and oversized frames fail closed',async t=>{
 let queue=[];
 t.mock.method(globalThis,'fetch',async()=>queue.shift());
 for(const [stream,stage] of [
   [new Response('event: complete\ndata: ["unfinished'),'gradio_stream'],
   [new Response('x'.repeat(65537)),'gradio_stream'],
   [eventStream('{"answer":'),'output_json'],
   [eventStream('{"other":[]}'),'output_validation'],
   [eventStream('{"answer":[42]}'),'output_validation']
 ]){
  queue=[Response.json({event_id:'ok'}),stream];
  await assert.rejects(completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal),
   {code:'provider_output_invalid',failureStage:stage});
 }
 queue=[Response.json({event_id:'../something'})];
 await assert.rejects(completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal),
  {code:'provider_output_invalid',failureStage:'gradio_ticket'});
});

test('canonical public topics preserve intent and discard all auxiliary free text',()=>{
 const safe=publicResearchInput({...input,history:['Hidden Surname'],browserContext:'Unrecognized surname',clinicalContext:{goal:'Private surname'}},medicalTopicIndex(assets));
 assert.equal(safe.question,'What is Leukemia?');assert.doesNotMatch(JSON.stringify(safe),/surname|hidden|private/i);
 assert.match(publicResearchInput({...input,question:'What are the symptoms?'},medicalTopicIndex(assets)).question,/symptoms of Leukemia/);
 assert.equal(publicResearchInput({...input,question:'Explain leukemia for Testname Exampleson.'},medicalTopicIndex(assets)),null);
 const namedDecks=question=>publicResearchInput({...input,topic:'Heart',mode:'chat',question},medicalTopicIndex(assets));
 assert.equal(namedDecks('Show all six decks for leukemia').question,'What is Leukemia?');
 assert.equal(namedDecks('Show all six decks for leukemia for Testname Exampleson.'),null);
});

for(const mode of ['search','chat'])test(mode+' uses the verified clinician Space and shows the actual generation and review models',async t=>{
 const {request,calls}=gateway(t);
 const result=await requestSynthesis({topic:input.topic,query:input.question,role:input.role},input.question,{
  mode,deck:mode==='chat'?2:0,fetcher:(_path,init)=>request(JSON.parse(init.body)),tokenProvider:async()=>'synthetic-session-123'
 });
 assert.equal(result.status,'generated');assert.equal(result.answer.generation.model,openBioModel);
 assert.equal(result.reviewModel,workersModels.professional);assert.match(result.answer.researchNotice,/Research use only/);
 assert.ok(result.answer.researchNotice.includes(result.reviewModel));
 assert.ok(result.answer.blocks[0].references[0].text.includes(result.answer.blocks[0].references[0].quote));
 assert.deepEqual(calls.map(c=>c.kind),['auth','submit','event','review']);
});

test('verified clinician research uses Flash for support review when Qwen is quarantined',async t=>{
 const {request,calls}=gateway(t,{settings:{
  MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'synthetic-sarvam-credential',
  MODEL_DISABLED_MODELS:workersModels.professional
 }});
 const response=await request({...input,browserModel:openBioModel});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.model,openBioModel);
 assert.equal(result.reviewModel,SARVAM_FLASH_MODEL);
 assert.deepEqual(calls.map(c=>c.kind),['auth','submit','event','sarvam-review']);
});

test('a failed clinician Space switches to the configured Flash generation and review',async t=>{
 const {request,calls}=gateway(t,{outcome:'quota',settings:{
  MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'synthetic-sarvam-credential',
  MODEL_DISABLED_MODELS:workersModels.professional
 }});
 const response=await request({...input,browserModel:openBioModel});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.model,SARVAM_FLASH_MODEL);
 assert.equal(result.reviewModel,SARVAM_FLASH_MODEL);
 assert.equal(result.modelFallback.primaryModel,openBioModel);
 assert.equal(result.modelFallback.fallbackModel,SARVAM_FLASH_MODEL);
 assert.deepEqual(calls.map(c=>c.kind),['auth','submit','sarvam-backup','sarvam-review']);
});

test('General reading mode uses its existing model even for an entitled clinician',async t=>{
 const {request,calls}=gateway(t);
 const result=await (await request({...input,role:'General'})).json();
 assert.equal(result.model,workersModels.general);assert.ok(!calls.some(c=>c.kind==='submit'));
});

test('server rejects explicit Space selection from both surfaces for a self-selected clinician',async t=>{
 const {request,calls}=gateway(t,{user:{...clinician,app_metadata:{},user_metadata:{healthbrowse_clinician:true}}});
 for(const mode of ['chat','search']){
  const res=await request({...input,mode,[mode==='chat'?'buddyModel':'browserModel']:openBioModel});
  assert.equal(res.status,403);assert.equal((await res.json()).code,'clinician_required');
 }
 const anonymous=await request({...input,browserModel:openBioModel},'');
 assert.equal(anonymous.status,401);
 assert.ok(calls.every(c=>c.kind==='auth'));
 const result=await (await request(input)).json();assert.equal(result.model,workersModels.professional);
 assert.ok(!calls.some(c=>c.kind==='submit'));
});

for(const environment of ['staging','production'])test('Browser and Buddy enforce '+environment+' approvals and revocations before inference',async t=>{
 const DB=openWorkspace(':memory:');t.after(()=>DB.close());
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url)));
 for(const {tag} of journal.entries)DB.exec(readFileSync(new URL('../drizzle/'+tag+'.sql',import.meta.url),'utf8'));
 const user={id:clinician.id};
 const {request,calls}=gateway(t,{user,settings:{DB,HEALTHBROWSE_ENV:environment}});
 const search={...input,browserModel:openBioModel},chat={...input,mode:'chat',buddyModel:openBioModel};
 assert.equal((await request(search)).status,403);
 await DB.prepare("INSERT INTO hb_clinician_access(issuer,user_id,email,status) VALUES(?,?,?,'approved')")
  .bind(staging.SUPABASE_URL,user.id,'fixture@example.test').run();
 for(const body of [search,chat]){
  const response=await request(body);assert.equal(response.status,200);
  assert.equal((await response.json()).model,openBioModel);
 }
 await DB.prepare("UPDATE hb_clinician_access SET status='revoked' WHERE issuer=? AND user_id=?").bind(staging.SUPABASE_URL,user.id).run();
 const submissions=calls.filter(c=>c.kind==='submit').length;
 for(const body of [search,chat])assert.equal((await request(body)).status,403);
 assert.equal(calls.filter(c=>c.kind==='submit').length,submissions);
});
test('an unavailable verification store fails closed before retrieval or generation',async t=>{
 const {request,calls}=gateway(t,{settings:{DB:{prepare(){throw Error('offline')}}}});
 assert.equal((await request({...input,browserModel:openBioModel})).status,503);
 assert.deepEqual(calls.map(c=>c.kind),['auth']);
});

test('case text, attachments, identifiers, and emergency inputs stop before provider or retrieval egress',async t=>{
 const {request,calls}=gateway(t,{settings:{RETRIEVAL_LIVE:'on'}});
 for(const body of [
  {...input,question:'What is leukemia for Testname Exampleson?'},
  {...input,question:'My patient has leukemia.'},{...input,topic:'Patient ID: 1234'},
  {...input,mode:'chat',browserContext:'Contact synthetic@example.test'},{...input,history:['DOB 2000-01-01']},
  {...input,mode:'chat',clinicalContext:{caseQuestion:'Public case',clarified:true}},
  {...input,mode:'chat',attachments:[{id:'doc-0123456789abcdef',pages:[{number:1,text:'Unrecognized name'}]}]},
  {...input,question:'I have chest pain right now and cannot breathe.'}
 ]){
  const res=await request(body);assert.equal(res.status,422,body.question);
 }
 assert.ok(calls.every(c=>c.kind==='auth'));
});

for(const outcome of ['quota','outage','invalid','timeout'])test('automatic fallback after '+outcome+' keeps citation review and reports the serving checkpoint',async t=>{
 if(outcome==='timeout'){
  const timeout=AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal,'timeout',ms=>timeout(ms===selectedResearchTimeouts.space?5:ms));
 }
 const {request,calls}=gateway(t,{outcome});
 // Keep the event loop active while the unref'd production timeout expires.
 const handle=setInterval(()=>{},1000);t.after(()=>clearInterval(handle));
 const res=await (await request({...input,browserModel:openBioModel})).json();
 assert.equal(res.model,workersModels.professional);assert.equal(res.answer.generation.model,res.model);
 assert.equal(res.modelFallback.failureStage,{quota:'gradio_submit_http',outage:'gradio_job',invalid:'output_json'}[outcome]);
 assert.deepEqual([res.modelFallback.phase,res.modelFallback.primaryModel,res.reviewModel],['generation',openBioModel,res.model]);
 assert.equal(calls.filter(c=>c.kind==='submit').length,1);
 assert.deepEqual(calls.slice(-2).map(c=>c.kind),['backup','review']);
});

test('provider refusal does not trigger a backup generation',async t=>{
 const {request,calls}=gateway(t,{outcome:'refusal'});
 const result=await (await request(input)).json();assert.equal(result.status,'sourced');
 assert.equal(result.answer.generation,undefined);assert.ok(!calls.some(c=>c.kind==='backup'));
});
test('total outage returns source excerpts with safe failure metadata',async t=>{
 const {request}=gateway(t,{outcome:'outage',workerDown:true});
 const result=await (await request(input)).json();
 assert.equal(result.status,'sourced');assert.equal(result.researchOnly,true);
 assert.equal(result.modelFailure.model,workersModels.professional);assert.equal(result.answer.generation,undefined);
 assert.ok(result.answer.blocks.every(b=>b.references.length));
 assert.ok(!JSON.stringify(result).includes(staging.HB_API_KEY));
});
test('missing primary credential retains the research privacy boundary and uses the clinician backup',async t=>{
 const {request,calls}=gateway(t,{settings:{HB_API_KEY:''}});
 assert.equal((await request({...input,question:'What is leukemia for Testname Exampleson?'})).status,422);
 const result=await (await request(input)).json();
 assert.equal(result.modelFallback.reason,'primary_unconfigured');assert.equal(result.modelFallback.primaryModel,openBioModel);
 assert.equal(result.model,workersModels.professional);assert.ok(!calls.some(c=>c.kind==='submit'));
});
test('an unsupported quantitative claim cannot survive clinical review',async t=>{
 const {request}=gateway(t,{outcome:'unsupported'});
 const result=await (await request(input)).json();
 assert.equal(result.answer.generation,undefined);assert.ok(!result.answer.text.includes('987'));
 assert.ok(result.validation.withheldClaims>=1);assert.equal(result.status,'sourced');
 assert.equal(result.model,null);assert.equal(result.draftModel,openBioModel);
});

test('Gradio redirects never forward the credential to a new destination',async t=>{
 let count=0;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  count++;assert.equal(url,call);assert.equal(init.redirect,'manual');
  return new Response(null,{status:307,headers:{location:'https://other.example/'}});
 });
 const res=await completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal);
 assert.equal(res.response.status,503);assert.equal(count,1);
});

test('workerd completes the authenticated Gradio queue protocol with its native fetch and streams',async t=>{
 const {build}=await import('esbuild');
 const {Miniflare,Response:RuntimeResponse}=await import('miniflare');
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {completeOpenBio,openBioEndpoint} from './server/openbiollm.mjs';
  export default {async fetch(request,env){
   const {messages,schema}=await request.json();
   return Response.json((await completeOpenBio(openBioEndpoint(env),messages,schema,AbortSignal.timeout(5000))).value);
  }};`},bundle:true,format:'esm',write:false});
 const paths=[];
 const mf=new Miniflare({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-06',cf:false,
  bindings:{...JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url))).env.staging.vars,OPENBIOLLM_ENABLED:'true',HB_API_KEY:'fixture-worker-secret'},
  outboundService:async request=>{
   paths.push([request.method,request.url]);
   if(request.method==='POST'){
    assert.equal((await request.json()).data[1],'fixture-worker-secret');
    return RuntimeResponse.json({event_id:'runtime123'});
   }
   assert.equal(request.headers.get('authorization'),null);
   return new RuntimeResponse('event: complete\ndata: ["{\\"answer\\":[\\"OK\\"]}"]\n\n',{headers:{'content-type':'text/event-stream'}});
  }});
 t.after(()=>mf.dispose());
 const result=await mf.dispatchFetch('https://runtime.test/',{method:'POST',body:JSON.stringify({messages:evidenceMessages,schema:testSchema})});
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{answer:['OK']});
 assert.deepEqual(paths,[['POST',call],['GET',call+'/runtime123']]);
});


function shortenDeadline(t,deadline){
 const native=AbortSignal.timeout.bind(AbortSignal);
 t.mock.method(AbortSignal,'timeout',ms=>native(ms===deadline?30:ms));
 const handle=setInterval(()=>{},1000);t.after(()=>clearInterval(handle));
}
for(const mode of ['search','chat']){
 test(mode+' uses scoped local evidence after a stalled public literature lookup',async t=>{
  shortenDeadline(t,researchTimeouts.lookup);
  const {request,calls}=gateway(t,{outcome:'slow-lookup',settings:{RETRIEVAL_LIVE:'on'}});
  const result=await (await request({...input,mode})).json();
  assert.equal(result.answer.generation.model,openBioModel);
  assert.ok(calls.some(c=>c.kind==='live-lookup'));
  assert.ok(!calls.some(c=>c.kind==='backup'));
  assert.equal(result.retrieval.providers[0].status,'unavailable');
 });
 test(mode+' cancels a stalled event stream and shows the reviewed fallback',async t=>{
  shortenDeadline(t,researchTimeouts.space);
  const {request,calls}=gateway(t,{outcome:'event-stall'});
  const result=await (await request({...input,mode})).json();
  assert.equal(result.answer.generation.model,workersModels.professional);
  assert.equal(result.modelFallback.reason,'timeout');
  assert.ok(calls.some(c=>c.kind==='cancelled'));
  assert.equal(calls.filter(c=>c.kind==='submit').length,1);
 });
}
test('a short Space answer without optional presentation fields still gets a full source review',async t=>{
 const {request,calls}=gateway(t,{outcome:'plain-json'});
 const result=await (await request(input)).json();
 assert.equal(result.answer.generation.model,openBioModel);
 assert.deepEqual(calls.map(c=>c.kind),['auth','submit','event','review']);
});
test('a stalled support reviewer releases the request with cited excerpts and withholds the draft',async t=>{
 shortenDeadline(t,researchTimeouts.review);
 const {request}=gateway(t,{outcome:'review-stall'});
 const result=await (await request(input)).json();
 assert.equal(result.status,'sourced');assert.equal(result.modelFailure.phase,'support_review');
 assert.equal(result.code,'model_timeout');assert.ok(result.answer.blocks.length);
 assert.equal(result.answer.generation,undefined);
});
test('malformed Space output identifies the decoder stage with and without a backup',async t=>{
 const {request,env}=gateway(t,{outcome:'invalid'});
 const client=await requestSynthesis({topic:input.topic,role:input.role,researchModel:openBioModel},input.question,{
  mode:'chat',buddyModel:openBioModel,tokenProvider:async()=>'synthetic-session-123',
  fetcher:(_url,options)=>request(JSON.parse(options.body))
 });
 assert.equal(client.modelFallback.failureStage,'output_json');
 assert.match(client.answer.routingNotice,/model returned unreadable JSON/);
 delete env.AI;
 const result=await (await request(input)).json();
 assert.equal(result.status,'sourced');
 assert.deepEqual(result.modelFailure,{phase:'generation',model:openBioModel,code:'provider_output_invalid',failureStage:'output_json'});
 assert.equal(result.answer.generation,undefined);
});

test('a stalled Space without a backup stops at the primary deadline',async t=>{
 shortenDeadline(t,researchTimeouts.space);
 const {request,env,calls}=gateway(t,{outcome:'event-stall'});delete env.AI;
 const result=await (await request(input)).json();
 assert.equal(result.status,'sourced');assert.equal(result.code,'model_timeout');
 assert.equal(result.modelFailure.model,openBioModel);assert.ok(result.answer.blocks.length);
 assert.equal(calls.filter(c=>c.kind==='submit').length,1);
});
test('cancelling a pending Gradio ticket read releases its body without opening the event stream',async t=>{
 let cancelled=false,calls=0;
 const controller=new AbortController();
 t.mock.method(globalThis,'fetch',async ()=>{
  calls++;
  return new Response(new ReadableStream({pull(){controller.abort()},cancel(){cancelled=true}}));
 });
 await assert.rejects(completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,controller.signal),{name:'AbortError'});
 assert.equal(calls,1);assert.equal(cancelled,true);
});

test('terminal Gradio errors distinguish a rejected Space key, exhausted quota and a safety refusal',async t=>{
 let detail='';
 t.mock.method(globalThis,'fetch',async url=>url===call?Response.json({event_id:'terminal'}):
  new Response('event: error\ndata: '+JSON.stringify(detail)+'\n\n'));
 for(const [message,status] of [['Unauthorized',401],['ZeroGPU quota exceeded',429]]){
  detail=message;
  const {response}=await completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal);
  assert.equal(response.status,status);assert.equal(await response.text(),'');
 }
 detail='Safety refusal';
 await assert.rejects(completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal),/provider_refusal/);
});

const flash={MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'fixture-clinician-review'};
for(const mode of ['search','chat'])test(mode+' keeps an explicitly selected cold Space alive past the Automatic deadline',async t=>{
 shortenDeadline(t,researchTimeouts.space);
 const {request}=gateway(t,{outcome:'cold'});
 const explicit=await (await request({...input,mode,[mode==='chat'?'buddyModel':'browserModel']:openBioModel})).json();
 assert.equal(explicit.answer.generation.model,openBioModel);assert.equal(explicit.modelFallback,undefined);
 const automatic=await (await request({...input,mode})).json();
 assert.equal(automatic.answer.generation.model,workersModels.professional);assert.equal(automatic.modelFallback.reason,'timeout');
});
test('staging Space timeout uses Flash for backup generation and source review during Qwen pilot',async t=>{
 shortenDeadline(t,selectedResearchTimeouts.space);
 const {request,calls}=gateway(t,{outcome:'event-stall',settings:flash});
 const result=await (await request({...input,browserModel:openBioModel})).json();
 assert.equal(result.modelFallback.reason,'timeout');assert.equal(result.answer.generation.model,'deepseekv4.1-flash-1017');
 assert.equal(result.reviewModel,'deepseekv4.1-flash-1017');assert.equal(result.reviewFallback,undefined);
 assert.ok(result.answer.blocks[0].references.length);
 assert.deepEqual(calls.filter(c=>['backup','review','sarvam-backup','sarvam-review'].includes(c.kind)).map(c=>c.kind),['sarvam-backup','sarvam-review']);
});
test('staging OpenBioLLM claims remain reviewed by Flash when Workers Qwen would stall',async t=>{
 shortenDeadline(t,researchTimeouts.firstReviewer);
 const {request,calls}=gateway(t,{outcome:'review-stall',settings:flash});
 const result=await (await request(input)).json();
 assert.equal(result.answer.generation.model,openBioModel);
 assert.equal(result.reviewModel,'deepseekv4.1-flash-1017');
 assert.equal(result.reviewFallback,undefined);assert.equal(result.modelFallback,undefined);
 assert.equal(calls.filter(c=>c.kind==='submit').length,1);
 assert.equal(calls.filter(c=>c.kind==='review').length,0);
 assert.equal(calls.filter(c=>c.kind==='sarvam-review').length,1);
});
test('staging Space timeout plus Flash reviewer outage withholds unverified claims',async t=>{
 shortenDeadline(t,selectedResearchTimeouts.space);
 const {request,calls}=gateway(t,{outcome:'alternate-review-down',settings:flash});
 const result=await (await request({...input,browserModel:openBioModel})).json();
 assert.equal(result.modelFallback.reason,'timeout');
 assert.equal(result.modelFallback.fallbackModel,'deepseekv4.1-flash-1017');
 assert.equal(result.status,'sourced');
 assert.equal(result.answer.generation,undefined);
 assert.equal(result.modelFailure.phase,'support_review');
 assert.equal(calls.filter(c=>c.kind==='review').length,0);
 assert.ok(calls.some(c=>c.kind==='sarvam-review'));
});
test('a safety refusal from Flash support review withholds the draft without switching to Qwen',async t=>{
 const {request,calls}=gateway(t,{outcome:'review-refusal',settings:flash});
 const result=await (await request(input)).json();
 assert.equal(result.status,'sourced');assert.equal(result.answer.generation,undefined);assert.equal(result.code,'provider_refusal');
 assert.equal(calls.filter(c=>c.kind==='sarvam-review').length,1);
 assert.ok(!calls.some(c=>c.kind==='review'));
});

for(const outcome of ['queue-recovers','queue-closed']){
 test(outcome+' retries only once and reviews the actual serving model',async t=>{
  const {request,calls}=gateway(t,{outcome,settings:flash});
  const result=await requestSynthesis({topic:input.topic,role:input.role,researchModel:openBioModel},input.question,{
   mode:'chat',deck:0,buddyModel:openBioModel,tokenProvider:async()=>'synthetic-session-123',
   fetcher:(_url,options)=>request(JSON.parse(options.body))
  });
  assert.equal(result.status,'generated');
  const expectedModel=outcome==='queue-recovers'?openBioModel:SARVAM_FLASH_MODEL;
  assert.equal(result.model,expectedModel);
  assert.equal(result.answer.generation.model,expectedModel);
  assert.equal(result.reviewModel,SARVAM_FLASH_MODEL);
  assert.equal(calls.filter(c=>c.kind==='submit').length,2);
  assert.equal(calls.filter(c=>c.kind==='event').length,2);
  if(outcome==='queue-recovers')assert.equal(result.modelFallback,undefined);
  else{
   assert.equal(result.modelFallback.failureStage,'gradio_queue_disconnect');
   assert.match(result.answer.routingNotice,/queue connection closed/);
  }
 });
}

test('a broken result connection is reopened on the original ticket',async t=>{
 let replies=[],calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  calls.push([options.method||'GET',url]);
  const next=replies.shift();
  if(next instanceof Error)throw next;
  return next;
 });
 for(const interrupted of [new TypeError('connection reset'),new Response(null,{status:502}),new Response('event: heartbeat\ndata: null\n\n')]){
  calls=[];
  replies=[Response.json({event_id:'same-ticket'}),interrupted,eventStream('{"answer":["OK"]}')];
  const result=await completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal);
  assert.deepEqual(result.value,{answer:['OK']});
  assert.deepEqual(calls,[['POST',call],['GET',call+'/same-ticket'],['GET',call+'/same-ticket']]);
 }
 calls=[];
 replies=[Response.json({event_id:'same-ticket'}),new Response(null,{status:503}),new Response(null,{status:503})];
 const failed=await completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,signal);
 assert.equal(failed.failureStage,'gradio_result_connection');
 assert.equal(failed.response.status,503);
 assert.equal(calls.length,3);
});

test('caller cancellation at queue handoff never starts another job',async t=>{
 const controller=new AbortController();
 const calls=[];
 t.mock.method(globalThis,'fetch',async url=>{
  calls.push(url);
  if(url===call)return Response.json({event_id:'stopped'});
  return new Response(new ReadableStream({
   start(c){c.enqueue(new TextEncoder().encode('event: error\ndata: "Connection closed by visitor on queue success"\n\n'))},
   cancel(){controller.abort()}
  }));
 });
 await assert.rejects(completeOpenBio(openBioEndpoint(staging),evidenceMessages,testSchema,controller.signal),{name:'AbortError'});
 assert.deepEqual(calls,[call,call+'/stopped']);
});

test('queue disconnect without a backup leaves the evidence available and identifies the failed stage',async t=>{
 const {request,env,calls}=gateway(t,{outcome:'queue-closed'});
 delete env.AI;
 const result=await (await request({...input,browserModel:openBioModel})).json();
 assert.equal(result.status,'sourced');
 assert.equal(result.modelFailure.failureStage,'gradio_queue_disconnect');
 assert.equal(result.answer.generation,undefined);
 assert.equal(calls.filter(c=>c.kind==='submit').length,2);
});
