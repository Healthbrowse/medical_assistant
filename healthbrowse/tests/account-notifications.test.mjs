import {documentKey,applicationInit} from './license-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes,hkdfSync,createDecipheriv} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {openWorkspace} from '../server/sqlite-workspace.mjs';
import {accountAPI} from '../server/account-api.mjs';

const ids={user:'11111111-1111-4111-8111-111111111111',reviewer:'22222222-2222-4222-8222-222222222222',other:'33333333-3333-4333-8333-333333333333'};
const base='/api/me/notifications',access='/api/me/clinician-access';
const details={fullName:'Fixture Applicant',authority:'Test Council',registration:'PRIVATE-TEST-123',revision:0};
function device(){
 const curve=createECDH('prime256v1');curve.generateKeys();
 const auth=randomBytes(16);
 const endpoint='https://fcm.googleapis.com/fcm/send/'+crypto.randomUUID();
 const sub={endpoint,keys:{auth:auth.toString('base64url'),p256dh:curve.getPublicKey().toString('base64url')}};
 function decode(body){
  const data=Buffer.from(body),salt=data.subarray(0,16),pub=data.subarray(21,21+data[20]);
  const ciphertext=data.subarray(21+pub.length,-16);
  const context=Buffer.concat([Buffer.from('WebPush: info\0'),curve.getPublicKey(),pub]);
  const ikm=hkdfSync('sha256',curve.computeSecret(pub),auth,context,32);
  const k=(label,len)=>Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: '+label+'\0'),len));
  const cipher=createDecipheriv('aes-128-gcm',k('aes128gcm',16),k('nonce',12));
  cipher.setAuthTag(data.subarray(-16));
  const padded=Buffer.concat([cipher.update(ciphertext),cipher.final()]);
  return JSON.parse(padded.subarray(0,padded.lastIndexOf(2)).toString());
 }
 return {sub,decode};
}
function fixture(t){
 const DB=openWorkspace(':memory:');t.after(()=>DB.close());
 for(const file of ['0006_clinician_access','0007_account_notifications','0008_clinician_imaging'])DB.exec(readFileSync('drizzle/'+file+'.sql','utf8'));
 const env={DB,CLINICIAN_DOCUMENT_KEY:documentKey,HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',SUPABASE_URL:'https://auth.example',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',CLINICIAN_REVIEWER_IDS:ids.reviewer};
 const users=Object.fromEntries(Object.entries(ids).map(([name,id])=>[name,{id,email:name+'@example.test',created_at:'2025-01-01T00:00:00Z'}]));
 const pushes=[];let responseStatus=201;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(url===env.SUPABASE_URL+'/auth/v1/user'){
   const user=users[new Headers(init.headers).get('authorization').slice(7)];
   return user?Response.json(user):new Response(null,{status:401});
  }
  assert.equal(new URL(url).hostname,'fcm.googleapis.com');pushes.push({url,...init});return new Response(null,{status:responseStatus});
 });
 const call=(who,path=base,body,method=body?'POST':'GET',origin)=>accountAPI(new Request('https://fixture.workers.dev'+path,path===access&&body?{...applicationInit(body,ids[who]),headers:{authorization:'Bearer '+who}}:{
  method,headers:{authorization:'Bearer '+who,'content-type':'application/json',...(origin?{origin}:{})},...(body?{body:JSON.stringify(body)}:{})
 }),env);
 const inbox=async who=>(await call(who)).json();
 return {DB,env,call,inbox,users,pushes,setPushStatus:status=>responseStatus=status};
}
test('only authenticated owners receive account and recovery notices, with an unread snapshot and role changes',async t=>{
 const {call,env,inbox,users}=fixture(t);
 assert.equal((await call('unknown')).status,401);
 assert.deepEqual((await inbox('user')).items.map(i=>i.kind),['account_created']);
 const first=await inbox('reviewer');
 assert.equal((await call('user',access,details)).status,201);
 assert.equal((await call('user',access,details)).status,200);
 assert.equal((await call('reviewer',base+'/read',{through:first.through})).status,200);
 const review=await inbox('reviewer');assert.equal(review.unread,1);
 assert.deepEqual(review.items.filter(i=>!i.seen).map(i=>i.kind),['review_requested']);
 assert.doesNotMatch(JSON.stringify(review),/PRIVATE|Applicant|Council|example.test|11111111/);
 assert.deepEqual((await inbox('other')).items.map(i=>i.kind),['account_created']);
 env.CLINICIAN_REVIEWER_IDS='';assert.equal((await inbox('reviewer')).unread,0);
 env.CLINICIAN_REVIEWER_IDS=ids.reviewer;
 assert.equal((await call('reviewer',access+'/reviews/'+ids.user,{decision:'denied',revision:1})).status,200);
 const kinds=(await inbox('user')).items.map(i=>i.kind);assert.ok(kinds.includes('access_denied')&&kinds.includes('access_pending'));
 assert.equal((await call('user',base+'/read',{through:999},'POST','https://other.example')).status,403);
 users.user.recovery_sent_at=new Date().toISOString();
 assert.equal((await inbox('user')).items.filter(i=>i.kind==='reset_requested').length,1);
 assert.equal((await inbox('user')).items.filter(i=>i.kind==='reset_requested').length,1);
 env.SUPABASE_URL='https://separate.example';
 assert.deepEqual((await inbox('reviewer')).items.map(i=>i.kind),['account_created']);
 env.HEALTHBROWSE_ENV='production';assert.equal((await call('user')).status,200);
 env.HEALTHBROWSE_ENV='preview';assert.equal((await call('user')).status,404);
});
test('Web Push signs requests, encrypts generic content, suppresses duplicates and removes expired subscriptions',async t=>{
 const {call,users,inbox,pushes,setPushStatus}=fixture(t),browser=device();
 const key=await (await call('reviewer',base+'/key')).json();
 assert.deepEqual(Object.keys(key),['publicKey']);assert.equal(key.publicKey.length,87);
 assert.deepEqual(await (await call('user',base+'/key')).json(),key);
 for(const endpoint of ['http://fcm.googleapis.com/x','https://fcm.googleapis.com.example.test/x','https://127.0.0.1/test','https://fcm.googleapis.com:99/test']){
  assert.equal((await call('reviewer',base+'/device',{...browser.sub,endpoint})).status,400);
 }
 assert.equal((await call('reviewer',base+'/device',browser.sub)).status,200);
 assert.equal((await call('user',base+'/device',browser.sub)).status,409);
 assert.equal((await call('user',base+'/device',{endpoint:browser.sub.endpoint},'DELETE')).status,200);
 await call('user',access,details);await call('user',access,details);
 assert.equal(pushes.length,1);const push=pushes[0];
 assert.equal(push.url,browser.sub.endpoint);assert.equal(push.redirect,'manual');
 const headers=new Headers(push.headers);assert.equal(headers.get('content-encoding'),'aes128gcm');
 const [,token,signer]=headers.get('authorization').match(/^vapid t=([^,]+), k=(\S+)$/);
 assert.equal(signer,key.publicKey);
 const [head,claims,signature]=token.split('.');
 const verifier=await crypto.subtle.importKey('raw',Buffer.from(signer,'base64url'),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifier,Buffer.from(signature,'base64url'),Buffer.from(head+'.'+claims)));
 assert.equal(JSON.parse(Buffer.from(claims,'base64url')).aud,'https://fcm.googleapis.com');
 const notice=browser.decode(push.body);
 assert.deepEqual(Object.keys(notice).sort(),['kind','tag']);assert.equal(notice.kind,'review_requested');assert.match(notice.tag,/^[\w-]{24}$/);
 setPushStatus(410);users.reviewer.recovery_sent_at=new Date().toISOString();
 await inbox('reviewer');await inbox('reviewer');
 assert.equal(pushes.length,2);assert.equal(browser.decode(pushes[1].body).kind,'reset_requested');
 assert.equal((await call('other',access,details)).status,201);assert.equal(pushes.length,2);
 assert.equal((await inbox('reviewer')).items.filter(i=>i.kind==='review_requested').length,2);
});
test('access decisions and inbox delivery commit together and reviewer applicants cannot notify themselves to review',async t=>{
 const {call,DB,inbox}=fixture(t);
 DB.exec("CREATE TRIGGER fixture_failed_inbox BEFORE INSERT ON hb_notifications BEGIN SELECT RAISE(ABORT,'fixture'); END;");
 assert.equal((await call('user',access,details)).status,503);
 assert.equal((await (await call('user',access)).json()).status,'none');
 DB.exec('DROP TRIGGER fixture_failed_inbox');
 assert.equal((await call('reviewer',access,details)).status,201);
 assert.ok(!(await inbox('reviewer')).items.some(i=>i.kind==='review_requested'));
});

test('the Worker delivers a review alert after committing to real D1 and keeps the inbox when a device disables alerts',async t=>{
 const {Miniflare,Response:WorkerResponse}=await import('miniflare');
 const {build}=await import('esbuild');
 const {stagingMigrations}=await import('../scripts/staging-schema.mjs');
 const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"import {accountAPI} from './server/account-api.mjs';export default {fetch:accountAPI}"},
  define:{HEALTHBROWSE_STAGING_MIGRATIONS:JSON.stringify(await stagingMigrations())},bundle:true,format:'esm',write:false});
 const browser=device(),pushes=[];
 const mf=new Miniflare({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-06',cf:false,d1Databases:['DB'],
  bindings:{CLINICIAN_DOCUMENT_KEY:documentKey,HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',SUPABASE_URL:'https://auth.example',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',CLINICIAN_REVIEWER_IDS:ids.reviewer},
  outboundService:async req=>{
   if(req.url===browser.sub.endpoint){pushes.push(browser.decode(await req.arrayBuffer()));return new WorkerResponse(null,{status:201})}
   assert.equal(req.url,'https://auth.example/auth/v1/user');const who=req.headers.get('authorization').slice(7);
   return WorkerResponse.json({id:ids[who],email:who+'@example.test'});
  }});
 t.after(()=>mf.dispose());
 const call=async(who,path,body,method=body?'POST':'GET')=>{
  const req=new Request('https://healthbrowse-test.workers.dev'+path,path===access&&body?
   {...applicationInit(body,ids[who]),headers:{authorization:'Bearer '+who}}:
   {method,headers:{authorization:'Bearer '+who,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  return mf.dispatchFetch(req.url,{method:req.method,headers:Object.fromEntries(req.headers),...(body?{body:await req.arrayBuffer()}:{})});
 };
 assert.equal((await call('reviewer',base+'/key')).status,200);
 assert.equal((await call('reviewer',base+'/device',browser.sub)).status,200);
 assert.equal((await call('user',access,details)).status,201);
 const reviewerInbox=await (await call('reviewer',base)).json();assert.equal(reviewerInbox.items[0].kind,'review_requested');
 // waitUntil can finish after the HTTP response.
 for(let i=0;i<100&&!pushes.length;i++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.deepEqual(pushes.map(e=>e.kind),['review_requested']);
 assert.equal((await call('reviewer',base+'/device',{endpoint:browser.sub.endpoint},'DELETE')).status,200);
 assert.equal((await call('other',access,details)).status,201);
 assert.equal((await (await call('reviewer',base)).json()).unread,2);assert.equal(pushes.length,1);
});
