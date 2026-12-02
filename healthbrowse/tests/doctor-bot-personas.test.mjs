// All identities are synthetic, restricted to an isolated in-memory database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {accountAPI} from '../server/account-api.mjs';
import {hasClinicianAccess} from '../server/clinician-access.mjs';
import {modelAPI} from '../server/model-api.mjs';
import {openBioModel} from '../server/openbiollm.mjs';
import {openWorkspace} from '../server/sqlite-workspace.mjs';
import {documentKey,applicationInit} from './license-fixture.mjs';

const origin='https://asrivastav-healthbrowse-openbiollm.hf.space';
const generate=origin+'/gradio_api/call/generate';
const issuer='https://auth.example';
const personas=[
 {key:'internal',id:'10000000-0000-4000-8000-000000000001',specialty:'Internal medicine',status:'approved'},
 {key:'emergency',id:'10000000-0000-4000-8000-000000000002',specialty:'Emergency medicine',status:'approved'},
 {key:'radiology',id:'10000000-0000-4000-8000-000000000003',specialty:'Radiology',status:'pending'},
 {key:'oncology',id:'10000000-0000-4000-8000-000000000004',specialty:'Oncology',status:'denied'},
 {key:'pediatrics',id:'10000000-0000-4000-8000-000000000005',specialty:'Pediatrics',status:'revoked'}
];
const reviewer={id:'20000000-0000-4000-8000-000000000001',email:'qa-reviewer@example.test'};
const impostor={id:'30000000-0000-4000-8000-000000000001',email:'qa-self-declared@example.test',
 user_metadata:{healthbrowse_clinician:true,role:'doctor'}};
const testAssets=Object.fromEntries(['medline-topics','clinical-passages','grounded-sources','topic-list']
 .map(name=>['/'+name+'.json',{text:readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8')}]));
const accountPath='/api/me/clinician-access';
const tokenFor=who=>'synthetic-'+who+'-session-token';
const question={role:'Clinicians',topic:'Leukemia',question:'What is leukemia?',mode:'search',deck:0};

function makeFixture(t){
 const DB=openWorkspace(':memory:');
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url)));
 for(const {tag} of journal.entries)DB.exec(readFileSync(new URL('../drizzle/'+tag+'.sql',import.meta.url),'utf8'));
 t.after(()=>DB.close());
 const users=Object.fromEntries(personas.map(p=>[p.key,{id:p.id,email:'qa-'+p.key+'@example.test'}]));
 users.reviewer=reviewer;
 users.impostor=impostor;
 const calls={space:0,review:0,backup:0,unexpected:0};
 const env={
  DB,CLINICIAN_DOCUMENT_KEY:documentKey,HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',
  CLINICIAN_MODEL_PROVIDER:'huggingface-space',CLINICIAN_SPACE_URL:origin,
  CLINICIAN_MODEL:openBioModel,HB_API_KEY:'synthetic-qa-space-key',
  CLINICIAN_REVIEWER_IDS:reviewer.id,SUPABASE_URL:issuer,
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  MODEL_PROVIDER:'workers-ai',RETRIEVAL_LIVE:'off',
  AI:{async run(model,payload){
   const data=JSON.parse(payload.messages[1].content);
   if(data.claims){
    calls.review++;
    return Response.json({model,response:{checks:data.claims.map(c=>({
     id:c.id,verdict:'supported',sources:c.sources,quotes:[c.text]
    }))}});
   }
   calls.backup++;
   const source=data.evidence?.[0];
   const sentence=source?.text?.split(/(?<=[.!?])\s+/)[0]?.trim()||'';
   return Response.json({model,response:{answer:source?[{text:sentence,sources:[source.id],section:'synthesis'}]:[]}});
  }}
 };
 t.mock.method(globalThis,'fetch',async(url,init={})=>{
  if(url===issuer+'/auth/v1/user'){
   const token=new Headers(init.headers).get('authorization')?.replace(/^Bearer /i,'');
   const who=Object.keys(users).find(key=>token===tokenFor(key));
   return who?Response.json(users[who]):Response.json({},{status:401});
  }
  if(url===generate){
   assert.equal(init.redirect,'manual');
   const input=JSON.parse(init.body);
   assert.equal(input.data[1],env.HB_API_KEY);
   assert.equal(input.data.length,2);
   const prompt=JSON.parse(input.data[0].split('\n').at(-1));
   const source=prompt.passages[0];
   assert.ok(source?.id&&source?.text,'Only sourced public passages may reach the test Space');
   env._testAnswer={answer:[{text:source.text.split(/(?<=[.!?])\s+/)[0].trim(),
    sources:[source.id],section:'synthesis'}]};
   calls.space++;
   return Response.json({event_id:'doctor_qa_ticket'});
  }
  if(url===generate+'/doctor_qa_ticket'){
   return new Response('event: complete\ndata: '+JSON.stringify([JSON.stringify(env._testAnswer)])+'\n\n',
    {headers:{'Content-Type':'text/event-stream'}});
  }
  calls.unexpected++;
  throw Error('Unexpected network request in synthetic QA');
 });
 const send=(who,path='',body)=>{
  // Staging now requires a signed, synthetic image of a license, rather than
  // accepting JSON-only clinician applications. Never weaken the real endpoint.
  const init=path===''&&body
   ? {...applicationInit(body,users[who].id),headers:{authorization:'Bearer '+tokenFor(who)}}
   : {method:body?'POST':'GET',headers:{authorization:'Bearer '+tokenFor(who),'content-type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})};
  return accountAPI(new Request('https://desk.example'+accountPath+path,init),env);
 };
 const access=async who=>(await send(who,'')).json();
 const research=(who,mode,patch={})=>modelAPI(new Request('https://desk.example/api/ai/answer',{
  method:'POST',headers:{authorization:'Bearer '+tokenFor(who),'content-type':'application/json'},
  body:JSON.stringify({...question,mode,deck:mode==='chat'?2:0,
   ...(mode==='chat'?{buddyModel:openBioModel}:{browserModel:openBioModel}),...patch})
 }),env,testAssets);
 return {env,users,calls,send,access,research};
}

async function provision(f){
 for(const persona of personas){
  const details={fullName:'Synthetic QA '+persona.specialty,authority:'Simulation only - no licensing authority',
   registration:'QA-ONLY-NOT-A-LICENSE-'+persona.key.toUpperCase(),revision:0};
  assert.equal((await f.send(persona.key,'',details)).status,201);
  if(persona.status==='pending')continue;
  const decision=persona.status==='denied'?'denied':'approved';
  assert.equal((await f.send('reviewer','/reviews/'+persona.id,{decision,revision:1})).status,200);
  if(persona.status==='revoked')
   assert.equal((await f.send('reviewer','/reviews/'+persona.id,{decision:'revoked',revision:2})).status,200);
 }
}

test('five synthetic doctor bots cover reviewer approval, pending, denial and revocation',async t=>{
 const f=makeFixture(t);
 await provision(f);
 for(const persona of personas){
  const state=await f.access(persona.key);
  assert.equal(state.status,persona.status,persona.key);
  assert.equal(await hasClinicianAccess(f.env,f.users[persona.key]),persona.status==='approved',persona.key);
 }
 assert.equal((await f.access('impostor')).status,'none');
 assert.equal(await hasClinicianAccess(f.env,f.users.impostor),false);
 assert.equal(await hasClinicianAccess(f.env,f.users.reviewer),false);
 assert.equal((await f.send('impostor','/reviews/'+personas[2].id,{decision:'approved',revision:1})).status,403);
 assert.equal((await f.send('radiology','/reviews/'+personas[2].id,{decision:'approved',revision:1})).status,403);
 assert.equal((await f.send('reviewer','/reviews/'+reviewer.id,{decision:'approved',revision:1})).status,403);
 assert.equal((await f.send('impostor','',{fullName:'QA Self Declare',authority:'No real board',
  registration:'NOT-LICENSED',revision:0,status:'approved'})).status,400);
 assert.equal((await f.access('missing')).error!==undefined,true);
 assert.equal(f.calls.space,0);
 assert.equal(f.calls.unexpected,0);
});

test('Browser and Buddy allow approved QA doctors and block all other accounts before model inference',async t=>{
 const f=makeFixture(t);
 await provision(f);
 for(const persona of personas){
  for(const mode of ['search','chat']){
   const response=await f.research(persona.key,mode);
   if(persona.status==='approved'){
    assert.equal(response.status,200,persona.key+' '+mode);
    const result=await response.json();
    assert.equal(result.model,openBioModel,persona.key+' '+mode);
    assert.ok(result.answer?.blocks?.length,persona.key+' must receive sourced content');
   }else{
    assert.equal(response.status,403,persona.key+' '+mode);
    assert.equal((await response.json()).code,'clinician_required');
   }
  }
 }
 for(const mode of ['search','chat']){
  const denied=await f.research('impostor',mode);
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).code,'clinician_required');
  const general=await f.research('internal',mode,{role:'General'});
  assert.equal(general.status,403);
  assert.equal((await general.json()).code,'clinician_required');
 }
 assert.equal(f.calls.space,4,'only two approved doctors using two surfaces should reach research inference');
 assert.equal(f.calls.review,4);
 assert.equal(f.calls.backup,0);
 assert.equal(f.calls.unexpected,0);
});

test('unsafe patient details and emergency inputs are stopped before medical model egress',async t=>{
 const f=makeFixture(t);
 await provision(f);
 for(const [topic,input] of [
  ['Leukemia','My patient has leukemia.'],
  ['Chest pain','I have chest pain right now and cannot breathe.']
 ]){
  const res=await f.research('internal','chat',{topic,question:input});
  assert.equal(res.status,422,input);
 }
 assert.equal(f.calls.space,0);
 assert.equal(f.calls.review,0);
 assert.equal(f.calls.unexpected,0);
});
