import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {accountAPI} from '../server/account-api.mjs';
import {openWorkspace} from '../server/sqlite-workspace.mjs';
import {documentKey,scanBytes,applicationInit} from './license-fixture.mjs';
const uid='11111111-1111-4111-8111-111111111111',rid='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
const origin='https://fixture.workers.dev',issuer='https://auth.example',access='/api/me/clinician-access',agreement='/api/me/desk-agreement';
const detail={fullName:'Example Reader',authority:'Test Council',registration:'FIX-123',revision:0};
const json=body=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
function fixture(t){
 const db=openWorkspace(':memory:');t.after(()=>db.close());
 for(const name of ['0006_clinician_access','0007_account_notifications','0008_clinician_imaging','0009_license_scan_limit'])db.exec(readFileSync('drizzle/'+name+'.sql','utf8'));
 const services=[],publicCalls=[];
 const env={DB:db,HEALTHBROWSE_ENV:'staging',OPENBIOLLM_ENABLED:'true',SUPABASE_URL:issuer,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',CLINICIAN_REVIEWER_IDS:rid,CLINICIAN_DOCUMENT_KEY:documentKey,MONAI_SERVICE_TOKEN:'test-private',
  MONAI_SERVICE:{fetch:async request=>{
   services.push(request.url);
   assert.equal(new URL(request.url).origin,'http://monai.internal');assert.equal(request.headers.get('authorization'),'Bearer test-private');
   assert.equal(request.headers.has('cookie'),false);
   return request.url.endsWith('/license')?Response.json({parsed:true,fields:{...detail,noise:'hidden'}}):
    Response.json({kind:'report',pages:1,terms:['spleen','PHI-MARKER'],raw:'PHI-MARKER'});
  }}};
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url!==issuer+'/auth/v1/user'){publicCalls.push(String(url));throw Error('No public calls allowed')}
  const id=new Headers(options.headers).get('Authorization').slice(7);
  return [uid,rid,outsider].includes(id)?Response.json({id,email:'test@example.invalid',user_metadata:{clinician_status:'approved'}}):new Response(null,{status:401});
 });
 const call=(id,path,init={})=>accountAPI(new Request(origin+path,{...init,headers:{...init.headers,authorization:'Bearer '+id}}),env);
 return {db,env,call,services,publicCalls};
}
test('agreement persists timestamp across sessions, rejects obsolete versions and isolates accounts',async t=>{
 const {call}=fixture(t);const get=async id=>(await call(id,agreement)).json();
 const before=await get(uid);assert.equal(before.accepted,false);
 assert.equal((await call(uid,agreement,json({accepted:true,version:'retired'}))).status,409);
 const accepted=await (await call(uid,agreement,json({accepted:true,version:before.version}))).json();
 assert.ok(Number.isFinite(Date.parse(accepted.acceptedAt)));
 await call(uid,agreement,json({version:before.version,accepted:true}));assert.deepEqual(await get(uid),accepted);
 assert.equal((await get(outsider)).accepted,false);
});
test('license proof binds bytes to owner, stores ciphertext, and restricts decryption to reviewers',async t=>{
 const {db,call,services,publicCalls}=fixture(t);
 const scan=await call(uid,access+'/license-scan',{method:'POST',headers:{'content-type':'image/png'},body:scanBytes});
 assert.equal(scan.status,200);
 const {fields,proof}=await scan.json();assert.deepEqual(Object.keys(fields).sort(),['authority','fullName','registration']);
 function submission(content){const form=new FormData();for(const [k,v] of Object.entries(detail))form.set(k,v);form.set('proof',proof);form.set('license',new Blob([content],{type:'image/png'}),'private-file.png');return {method:'POST',body:form}}
 assert.equal((await call(outsider,access,submission(scanBytes))).status,400);
 assert.equal((await call(uid,access,submission(Buffer.concat([scanBytes,Buffer.of(1)])))).status,400);
 assert.equal((await call(uid,access,json(detail))).status,400);
 assert.equal((await call(uid,access,submission(scanBytes))).status,201);
 const row=await db.prepare('SELECT ciphertext FROM hb_license_chunks').bind().first();assert.notEqual(row.ciphertext,scanBytes.toString('base64'));
 const path=access+'/licenses/'+uid;assert.equal((await call(uid,path)).status,403);
 const copy=await call(rid,path);assert.equal(copy.status,200);assert.match(copy.headers.get('content-disposition'),/attachment/);
 assert.deepEqual(Buffer.from(await copy.arrayBuffer()),scanBytes);
 assert.deepEqual(services,['http://monai.internal/license']);assert.deepEqual(publicCalls,[]);
});
test('imaging enforces server approvals, de-identification, revocation and fixed structured results',async t=>{
 const {db,env,call,services,publicCalls}=fixture(t);
 const study={method:'POST',headers:{'content-type':'application/pdf','x-deidentified':'yes'},body:'%PDF-1.7 synthetic fixture PHI-MARKER'};
 assert.equal((await call(outsider,'/api/me/imaging',study)).status,403);
 await call(uid,access,applicationInit(detail,uid));assert.equal((await call(uid,'/api/me/imaging',study)).status,403);
 await call(rid,access+'/reviews/'+uid,json({decision:'approved',revision:1}));
 assert.equal((await call(uid,'/api/me/imaging',study)).status,403);
 await call(uid,agreement,json({version:'research-v1',accepted:true}));
 assert.equal((await call(uid,'/api/me/imaging',{...study,headers:{'content-type':'application/pdf'}})).status,400);
 const r=await call(uid,'/api/me/imaging',study);assert.equal(r.status,200);const out=await r.json();
 assert.deepEqual(out.result,{kind:'report',pages:1,terms:['spleen']});
 assert.doesNotMatch(JSON.stringify(out),/PHI-MARKER|FIX-123/);
 const audit=await db.prepare('SELECT * FROM hb_imaging_audit').bind().first();
 assert.equal(audit.user_id,uid);assert.equal(audit.revision,2);assert.doesNotMatch(JSON.stringify(audit),/PHI-MARKER|FIX-123|Test Council/);
 assert.equal((await call(outsider,'/api/me/imaging/explain',{method:'POST',headers:{'x-study-id':out.id}})).status,403);
 env.MONAI_SERVICE=null;assert.equal((await call(uid,'/api/me/imaging',study)).status,503);
 await call(rid,access+'/reviews/'+uid,json({decision:'revoked',revision:2}));
 assert.equal((await call(uid,'/api/me/imaging',study)).status,403);
 assert.deepEqual(services,['http://monai.internal/study']);assert.deepEqual(publicCalls,[]);
});

test('public imaging sources use fixed topics and omit source records and private URLs',async t=>{
 const {imagingSources}=await import('../server/imaging-sources.mjs');
 const urls=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  urls.push(url);assert.equal(init.headers.authorization,undefined);
  return url.includes('openi.nlm')?Response.json({list:[{uid:'public_image',title:'Teaching figure',abstract:'PRIVATE-MARKER',imgLarge:'https://elsewhere.invalid/'}]}):
   Response.json({collection_id:'pancreas_ct',clinical_record:'PRIVATE-MARKER'});
 });
 const results=await imagingSources();assert.equal(results.length,2);assert.ok(results.every(r=>r.available&&r.items.length));
 assert.doesNotMatch(JSON.stringify(results),/PRIVATE-MARKER|elsewhere/);assert.ok(urls.every(url=>url.startsWith('https://')));
});

test('imaging explanations rebuild fixed public questions and strip other client fields',async()=>{
 const {publicResearchInput}=await import('../dist/openbiollm-research.js');
 const {imagingQuestions,imagingTopic}=await import('../dist/imaging-methods.js');
 for(const [kind,question] of Object.entries(imagingQuestions)){
  const input={question,topic:imagingTopic(kind),mode:'chat',role:'Medical professional',deck:0,browserContext:'SAMPLE-MARKER'};
  const safe=publicResearchInput(input,new Map());assert.equal(safe.question,question);assert.equal(safe.topic,input.topic);
  assert.doesNotMatch(JSON.stringify(safe),/SAMPLE-MARKER/);
  assert.equal(publicResearchInput({...input,question:question+' SAMPLE-MARKER'},new Map()),null);
  assert.equal(publicResearchInput({...input,attachments:[]},new Map()),null);
 }
});
