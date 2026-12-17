import {documentKey,applicationInit} from './license-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stagingMigrations} from '../scripts/staging-schema.mjs';
import {accountAPI} from '../server/account-api.mjs';
import {hasClinicianAccess} from '../server/clinician-access.mjs';
import {openWorkspace} from '../server/sqlite-workspace.mjs';

const migration=['0006_clinician_access','0007_account_notifications','0008_clinician_imaging'].map(name=>readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8')).join('\n');
const settings={CLINICIAN_DOCUMENT_KEY:documentKey,
 HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',SUPABASE_URL:'https://auth.example',
 SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',CLINICIAN_REVIEWER_IDS:'22222222-2222-4222-8222-222222222222'
};
const people={
 applicant:{id:'11111111-1111-4111-8111-111111111111',email:'applicant@example.test',user_metadata:{reviewer:true,healthbrowse_clinician:true}},
 reviewer:{id:settings.CLINICIAN_REVIEWER_IDS,email:'reviewer@example.test'},
 legacy:{id:'33333333-3333-4333-8333-333333333333',email:'legacy@example.test',app_metadata:{healthbrowse_clinician:true}}
};
const details={fullName:'Example Clinician',authority:'Example Licensing Council',registration:'DEMO-123',revision:0};
const base='https://preview.example/api/me/clinician-access';
function request(who,path,body){
 if(path===''&&body)return new Request(base,{...applicationInit(body,people[who].id),headers:{authorization:'Bearer '+who}});
 return new Request(base+path,{method:body?'POST':'GET',
  headers:{...(who?{authorization:'Bearer '+who}:{}),'content-type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{})});
}
function fixture(t){
 const DB=openWorkspace(':memory:');DB.exec(migration);t.after(()=>DB.close());
 const users=structuredClone(people);
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(new URL(url).pathname,'/auth/v1/user');
  const user=users[new Headers(init.headers).get('authorization').slice(7)];
  return user?Response.json(user):Response.json({},{status:401});
 });
 const env={...settings,DB};
 const call=(who,path='',body)=>accountAPI(request(who,path,body),env);
 const state=async who=>(await call(who)).json();
 const list=async(filter='pending')=>(await call('reviewer','/reviews?status='+filter)).json();
 const decide=(who,target,decision,revision)=>call(who,'/reviews/'+users[target].id,{decision,revision});
 const eligible=who=>hasClinicianAccess(env,users[who]);
 return {DB,env,users,call,state,list,decide,eligible};
}

test('only verified sessions can request access, and only designated reviewers can decide',async t=>{
 const {call,state,list,decide,eligible}=fixture(t);
 assert.equal((await call(null)).status,401);
 assert.equal((await call('expired')).status,401);
 assert.deepEqual(await state('applicant'),{status:'none',reviewer:false,revision:0});
 assert.equal(await eligible('applicant'),false);
 for(const body of [{...details,status:'approved'},{...details,id:people.reviewer.id},{...details,registration:' '}]){
  assert.equal((await call('applicant','',body)).status,400);
 }
 const submissions=await Promise.all([call('applicant','',details),call('applicant','',details)]);
 assert.deepEqual(submissions.map(r=>r.status).sort(),[200,201]);
 assert.equal((await state('applicant')).status,'pending');
 assert.equal(await eligible('applicant'),false);
 assert.equal((await call('applicant','/reviews')).status,403);
 assert.equal((await decide('applicant','applicant','approved',1)).status,403);
 assert.equal((await decide('reviewer','reviewer','approved',1)).status,403);
 const {items}=await list();
 assert.deepEqual(items.map(row=>[row.id,row.registration,row.email]),[[people.applicant.id,details.registration,people.applicant.email]]);
 assert.equal((await call('reviewer','/reviews')).headers.get('cache-control'),'private, no-store');
 assert.equal((await decide('reviewer','applicant','approved',1)).status,200);
 assert.equal(await eligible('applicant'),true);
 assert.deepEqual(await state('applicant'),{status:'approved',reviewer:false,revision:2,imaging:true});
 assert.equal((await list()).items.length,0);
 assert.equal((await list('approved')).items.length,1);
 assert.equal((await decide('reviewer','applicant','denied',1)).status,409);
 assert.equal((await decide('reviewer','applicant','revoked',2)).status,200);
 assert.equal(await eligible('applicant'),false);
 assert.equal((await call('applicant','',details)).status,409);
 assert.equal((await call('applicant','',{...details,revision:3})).status,201);
 assert.equal((await decide('reviewer','applicant','denied',4)).status,200);
 assert.equal((await state('applicant')).status,'denied');
 assert.equal(await eligible('applicant'),false);
});

test('staging clinician Llama honors grants and revocations without OpenBioLLM',async t=>{
 const {env,call,state,decide,eligible}=fixture(t);
 env.OPENBIOLLM_ENABLED='false';
 env.AI={run(){throw new Error('Access checks must not invoke inference')}};
 assert.equal((await call(null)).status,401);
 assert.equal((await state('applicant')).status,'none');
 assert.equal((await call('applicant','',details)).status,201);
 assert.equal(await eligible('applicant'),false);
 assert.equal((await call('applicant','/reviews')).status,403);
 assert.equal((await decide('reviewer','applicant','approved',1)).status,200);
 assert.deepEqual(await state('applicant'),{status:'approved',reviewer:false,revision:2});
 assert.equal(await eligible('applicant'),true);
 assert.equal(await eligible('reviewer'),false);
 assert.equal((await decide('reviewer','applicant','revoked',2)).status,200);
 assert.equal(await eligible('applicant'),false);
 delete env.AI;
 assert.equal((await call('applicant')).status,404);
 assert.equal(await eligible('legacy'),false);
});

test('shared Supabase legacy grants, local overrides and Auth project isolation',async t=>{
 const {state,list,users,env,call,decide,eligible}=fixture(t);
 assert.equal((await state('legacy')).status,'approved');
 assert.equal((await list('approved')).items[0].id,people.legacy.id);
 users.legacy.app_metadata.healthbrowse_clinician=false;
 assert.equal(await eligible('legacy'),false);
 assert.equal((await state('legacy')).status,'none');
 assert.equal((await list('approved')).items.length,0);
 users.legacy.app_metadata.healthbrowse_clinician=true;
 await state('legacy');
 assert.equal((await decide('reviewer','legacy','revoked',1)).status,200);
 assert.equal(await eligible('legacy'),false);
 assert.equal((await state('legacy')).status,'revoked');
 assert.equal((await call('applicant','',details)).status,201);
 assert.equal((await decide('reviewer','applicant','approved',1)).status,200);
 env.SUPABASE_URL='https://different.example';
 assert.equal((await state('applicant')).status,'none');
 assert.equal(await eligible('applicant'),false);
 env.HEALTHBROWSE_ENV='production';
 assert.equal(await eligible('applicant'),false);
 assert.equal((await state('applicant')).licenseUploadsAvailable,false);
 assert.equal((await call('applicant','',details)).status,503);
 assert.equal((await call('applicant','/reviews')).status,403);
 assert.equal((await call('reviewer','/reviews')).status,200);
 env.OPENBIOLLM_ENABLED='false';
 assert.equal(await eligible('legacy'),false);
 assert.equal((await call('applicant')).status,404);
 assert.equal((await call('reviewer','/reviews')).status,404);
});

test('review lists page by stable account ID and a missing reviewer binding grants no review rights',async t=>{
 const {DB,env,call,state}=fixture(t);
 for(let i=1;i<=26;i++){
  const id='aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0');
  await DB.prepare("INSERT INTO hb_clinician_access(issuer,user_id,email,status) VALUES(?,?,?,'pending')").bind(settings.SUPABASE_URL,id,'demo@example.test').run();
 }
 const first=await (await call('reviewer','/reviews')).json();
 assert.equal(first.items.length,25);assert.equal(first.next,first.items.at(-1).id);
 const last=await (await call('reviewer','/reviews?after='+first.next)).json();
 assert.equal(last.items.length,1);assert.equal(last.next,null);
 assert.equal(new Set([...first.items,...last.items].map(row=>row.id)).size,26);
 await call('applicant','',details);
 assert.equal((await state('applicant')).reviewerSetupRequired,undefined);
 for(const ids of ['',people.applicant.id,'invalid']){
  env.CLINICIAN_REVIEWER_IDS=ids;
  assert.equal((await state('applicant')).reviewerSetupRequired,true);
  assert.equal((await call('reviewer','/reviews')).status,403);
 }
});

test('the bundled access handler provisions an empty staging D1 database on first use in workerd',async t=>{
 const {build}=await import('esbuild');
 const {Miniflare,Response:RuntimeResponse}=await import('miniflare');
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:
  "import {accountAPI} from './server/account-api.mjs';export default {fetch:accountAPI};"},
  define:{HEALTHBROWSE_STAGING_MIGRATIONS:JSON.stringify(await stagingMigrations())},bundle:true,format:'esm',write:false});
 const mf=new Miniflare({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-06',cf:false,
  d1Databases:['DB'],bindings:settings,outboundService:async req=>{
   assert.equal(req.url,settings.SUPABASE_URL+'/auth/v1/user');
   return RuntimeResponse.json(people[req.headers.get('authorization').slice(7)]);
  }});
 t.after(()=>mf.dispose());
 async function send(who,path='',body){
  const req=request(who,path,body);
  return mf.dispatchFetch(req.url,{method:req.method,headers:Object.fromEntries(req.headers),...(body?{body:await req.arrayBuffer()}:{})});
 }
 assert.deepEqual(await (await send('applicant')).json(),{status:'none',reviewer:false,revision:0});
 assert.equal((await send('applicant','',details)).status,201);
 assert.equal((await send('reviewer','/reviews/'+people.applicant.id,{decision:'approved',revision:1})).status,200);
 assert.equal((await (await send('applicant')).json()).status,'approved');
});

test('legacy clinician can opt into credential review and unlock private imaging after approval',async t=>{
 const {state,decide,call}=fixture(t);
 const legacy=await state('legacy');assert.equal(legacy.needsImagingCredentials,true);assert.equal(legacy.imaging,undefined);
 assert.equal((await call('legacy','',{...details,revision:legacy.revision})).status,201);
 const pending=await state('legacy');assert.equal(pending.status,'pending');assert.equal(pending.imaging,undefined);
 assert.equal((await decide('reviewer','legacy','approved',pending.revision)).status,200);
 assert.equal((await state('legacy')).imaging,true);
});

const registryDetails={...details,authority:'General Medical Council, United Kingdom'};
function registry(env,override={}){
 env.CREDENTIAL_AUTOMATION='verified-only';
 env.CREDENTIAL_REGISTRY={async fetch(request){
  const fields=await request.json();
  assert.equal(request.url,'https://registry.internal/v1/verify');
  assert.equal('email' in fields,false);
  return Response.json({...fields,identityVerified:true,documentVerified:true,primarySource:true,
   uniqueMatch:true,unrestricted:true,receipt:'test_1234',status:'active',
   validUntil:Date.now()+86400000,checkedAt:Date.now(),...override});
 }};
}
for(const [label,override,expected] of [
 ['verified current licence',{},'approved'],
 ['confirmed suspension',{status:'suspended',final:true},'denied'],
 ['unconfirmed suspension',{status:'suspended'},'pending'],
 ['registry miss',{status:'unknown'},'pending'],
 ['wrong identity',{identityVerified:false},'pending'],
 ['changed scan',{documentSha256:'different'},'pending'],
 ['expired licence',{validUntil:1},'pending'],
 ['stale check',{checkedAt:1},'pending'],
 ['wrong country and council',{authorityCode:'IN-NMC'},'pending'],
 ['wrong applicant',{subject:people.legacy.id},'pending'],
 ['ambiguous match',{uniqueMatch:false},'pending'],
 ['restricted practice',{unrestricted:false},'pending']
])test('private registry review: '+label,async t=>{
 const {env,call,state,eligible,DB}=fixture(t);
 registry(env,override);
 const r=await call('applicant','',registryDetails);
 assert.equal(r.status,201);
 assert.equal((await state('applicant')).status,expected);
 assert.equal(await eligible('applicant'),expected==='approved');
 if(expected!=='pending'){
  const row=await DB.prepare('SELECT reviewer_id FROM hb_clinician_access WHERE user_id=?').bind(people.applicant.id).first();
  assert.match(row.reviewer_id,/^registry:test_1234(:\d+)?$/);
 }
});
test('registry cannot override reviewer, prior revocation or duplicate registration',async t=>{
 const {env,call,state,decide,list}=fixture(t);
 registry(env);
 await call('reviewer','',registryDetails);
 assert.equal((await state('reviewer')).status,'pending');
 await call('applicant','',registryDetails);
 assert.equal((await state('applicant')).status,'pending');
 assert.equal((await list()).items.every(x=>x.duplicateRegistration===1),true);
 await decide('reviewer','applicant','approved',1);
 await decide('reviewer','applicant','revoked',2);
 await call('applicant','',{...details,revision:3,registration:'DEMO-456'});
 assert.equal((await state('applicant')).status,'pending');
});
test('expired automated approvals return to review and cannot access imaging',async t=>{
 const {env,call,state,eligible,DB,list}=fixture(t);
 registry(env);
 await call('applicant','',registryDetails);
 assert.equal(await eligible('applicant'),true);
 await DB.prepare("UPDATE hb_clinician_access SET reviewer_id='registry:test_1234:1'").bind().run();
 assert.equal(await eligible('applicant'),false);
 assert.equal((await state('applicant')).status,'pending');
 assert.equal((await list()).items.length,1);
});
test('registry outage keeps the signed application pending',async t=>{
 const {env,call,state}=fixture(t);
 registry(env);
 env.CREDENTIAL_REGISTRY.fetch=async()=>{throw Error('unavailable')};
 assert.equal((await call('applicant','',registryDetails)).status,201);
 assert.equal((await state('applicant')).status,'pending');
});
test('unsupported authority stays local for human review',async t=>{
 const {env,call,state}=fixture(t);registry(env);
 let requests=0;env.CREDENTIAL_REGISTRY.fetch=async()=>{requests++};
 await call('applicant','',details);
 assert.equal(requests,0);
 assert.equal((await state('applicant')).status,'pending');
});
for(const [authority,code] of [
 ['National Medical Commission, India','IN-NMC'],
 ['Medical Board of California, United States','US-CA-MBC'],
 ['College of Physicians and Surgeons of Ontario, Canada','CA-ON-CPSO'],
 ['Medical Board of Australia, Australia','AU-MBA']
])test('bind verification to '+code,async t=>{
 const {env,call,state}=fixture(t);registry(env,{authorityCode:code});
 await call('applicant','',{...details,authority});
 assert.equal((await state('applicant')).status,'approved');
});
