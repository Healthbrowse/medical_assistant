import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {SARVAM_API_BASE,SARVAM_FLASH_MODEL} from '../server/sarvam-client.mjs';
import {Miniflare,Response as WorkerResponse} from 'miniflare';
import {stagingMigrations} from '../scripts/staging-schema.mjs';

const migrations=await stagingMigrations();
const user={id:'11111111-1111-4111-8111-111111111111',email:'fixture@example.test'};
const config={HEALTHBROWSE_ENV:'preview',OPENBIOLLM_ENABLED:'true',SUPABASE_URL:'https://auth.example',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',RETRIEVAL_LIVE:'off'};
const assets=Object.fromEntries(['medline-topics','clinical-passages','grounded-sources'].map(name=>
 ['/'+name+'.json',{text:readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8')}]));
const authorization='Bearer staging-test-user';
async function runtime(t,environment='preview',branch='staging'){
 let now=Date.UTC(2026,11,7,0,0,10);
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:
  // Control time inside the Worker isolate, where the minute quota is checked.
  // Mocking the Node test process's Date would not control Miniflare's clock.
  "import {respond} from './worker/routes.mjs';let fixtureNow="+now+";Date.now=()=>fixtureNow;export default {fetch(request,env){const clock=request.headers.get('x-fixture-now');if(clock!==null)fixtureNow=Number(clock);return respond(request,env,fixtureAssets)}};"},
  define:{fixtureAssets:JSON.stringify(assets),HEALTHBROWSE_STAGING_MIGRATIONS:JSON.stringify(migrations),HEALTHBROWSE_BUILD_BRANCH:JSON.stringify(branch)},
  bundle:true,format:'esm',write:false});
 const mf=new Miniflare({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-06',cf:false,
  bindings:{...config,HEALTHBROWSE_ENV:environment,MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'test-only'},d1Databases:['DB'],outboundService:async req=>{
   if(req.url===config.SUPABASE_URL+'/auth/v1/user')return WorkerResponse.json(user);
   assert.equal(req.url,SARVAM_API_BASE+'/chat/completions');
   const payload=await req.json(),packet=JSON.parse(payload.messages[1].content),source=packet.evidence?.[0];
   const result=packet.claims?{checks:packet.claims.map(c=>({id:c.id,verdict:'supported',sources:c.sources}))}
    :{answer:[{text:source.text.split(/(?<=[.!?])\s+/)[0],sources:[source.id]}],...(packet.deckEvidence?{deckClaims:[]}:{})};
   return WorkerResponse.json({model:SARVAM_FLASH_MODEL,choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
  }});
 t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB');
 const send=(path,method='GET',body)=>mf.dispatchFetch('https://fixture.test'+path,{
  method,headers:{authorization,'content-type':'application/json','x-fixture-now':String(now)},...(body?{body:JSON.stringify(body)}:{})});
 return {db,send,mf,advanceTime:milliseconds=>{now+=milliseconds}};
}
const journalNames=async db=>(await db.prepare('SELECT name FROM d1_migrations ORDER BY name').all()).results.map(r=>r.name);
test('fresh staging storage accepts concurrent profile loads, persists reading preference and enforces AI quotas',async t=>{
 const {db,send,mf,advanceTime}=await runtime(t);
 const profile='/api/me/profile';
 assert.equal((await mf.dispatchFetch('https://fixture.test'+profile)).status,401);
 assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE name='hb_accounts'").first(),null);
 const loads=await Promise.all([send(profile),send('/api/me/settings'),send('/api/me/clinician-access'),send('/api/me/chats')]);
 assert.deepEqual(loads.map(r=>r.status),[200,200,200,200]);
 assert.deepEqual(await journalNames(db),migrations.map(m=>m.name));
 const updated=await send(profile,'PATCH',{firstName:'Demo',readingMode:'Clinicians'});
 assert.equal(updated.status,200);
 assert.equal((await updated.json()).profile.readingMode,'Medical professional');
 assert.equal((await (await send('/api/me/settings')).json()).settings.readingMode,'Medical professional');
 assert.equal((await (await send('/api/me/clinician-access')).json()).status,'none');
 assert.equal((await send(profile,'PATCH',{firstName:'Overwrite',readingMode:'reviewer'})).status,400);
 assert.equal((await (await send(profile)).json()).profile.firstName,'Demo');
 await send('/api/me/settings','PATCH',{readingMode:'General'});
 assert.equal((await (await send(profile,'PATCH',{firstName:'Corrected'})).json()).profile.readingMode,'General reader');
 for(let i=0;i<7;i++){
  const result=await send('/api/ai/answer','POST',{mode:i%2?'chat':'search',role:'General',deck:0,topic:'Pituitary gland',question:'What is the main function of the pituitary gland?'});
  const data=await result.json();
  if(i===6){assert.equal(result.status,429);assert.equal(data.code,'rate_limited')}
  else {assert.equal(result.status,200);assert.equal(data.status,'generated');assert.equal(data.model,SARVAM_FLASH_MODEL)}
 }
 assert.equal((await db.prepare('SELECT requests FROM hb_model_limits WHERE user_id=?').bind(user.id).first()).requests,6);
 advanceTime(60000);
 const reset=await send('/api/ai/answer','POST',{mode:'search',role:'General',deck:0,topic:'Pituitary gland',question:'What is the main function of the pituitary gland?'});
 assert.equal(reset.status,200);assert.equal((await reset.json()).status,'generated');
 assert.equal((await db.prepare('SELECT requests FROM hb_model_limits WHERE user_id=?').bind(user.id).first()).requests,1);
});
test('partially migrated D1 retains the existing profile, quota and pending clinician application',async t=>{
 const {db,send}=await runtime(t);
 const initial=[...migrations[0].statements,...migrations[1].statements,migrations[2].statements[0],...migrations[6].statements];
 await db.batch(initial.map(({sql})=>db.prepare(sql)));
 await db.batch([
  db.prepare("INSERT INTO hb_accounts(user_id,display_name,first_name) VALUES(?,'Existing','Existing')").bind(user.id),
  db.prepare('INSERT INTO hb_model_limits VALUES(?,123,4)').bind(user.id),
  db.prepare("INSERT INTO hb_clinician_access(issuer,user_id,email,status) VALUES(?,?,?,'pending')").bind(config.SUPABASE_URL,user.id,user.email)
 ]);
 assert.equal((await (await send('/api/me/profile')).json()).profile.firstName,'Existing');
 const updated=await send('/api/me/profile','PATCH',{lastName:'Account',phone:'+12025550123',readingMode:'Clinicians'});
 assert.equal((await updated.json()).profile.phone,'+12025550123');
 assert.equal((await (await send('/api/me/clinician-access')).json()).status,'pending');
 assert.equal((await db.prepare('SELECT requests FROM hb_model_limits').first()).requests,4);
 assert.deepEqual(await journalNames(db),migrations.map(m=>m.name));
});
test('production and unrelated branch Previews do not bootstrap the staging schema',async t=>{
 for(const [environment,branch] of [['production','staging'],['preview','maintenance/other']]){
  const {db,send}=await runtime(t,environment,branch);
  assert.equal((await send('/api/me/profile')).status,503);
  assert.equal(await db.prepare("SELECT name FROM sqlite_master WHERE name='d1_migrations'").first(),null);
 }
});
