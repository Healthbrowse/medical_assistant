import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveAuthConfig} from '../server/auth-config.mjs';
import {browserConfig} from '../server/public-config.mjs';
import {publicAuthConfig,getAuthClient} from '../dist/account-client.js';
import {accountAPI} from '../server/account-api.mjs';
import {modelAPI} from '../server/model-api.mjs';
import {respond} from '../worker/routes.mjs';

const origin='https://auth.example',publicKey='sb_publishable_test_alias';
const user='11111111-1111-4111-8111-111111111111',token='test-session-12345';
const legacy=role=>'header.'+btoa(JSON.stringify({role}))+'.signature';
const runtime=key=>({SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:key});
const accountRequest=()=>new Request('https://site.test/api/me/settings',{headers:{Authorization:'Bearer '+token}});
const modelRequest=()=>new Request('https://site.test/api/ai/answer',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
 body:JSON.stringify({topic:'Leukemia',question:'Hello Buddy',role:'General',mode:'chat',deck:1})});

test('modern and legacy names resolve the same normalized browser-safe authentication configuration',()=>{
 for(const name of ['SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY'])for(const key of [publicKey,legacy('anon')]){
  const resolved=resolveAuthConfig({SUPABASE_URL:' '+origin+'/ ',[name]:' '+key+' '});
  assert.deepEqual(resolved,{url:origin,key,authConfig:{configured:true,urlStatus:'valid',keyStatus:'valid'}});
  assert.deepEqual(publicAuthConfig(browserConfig({SUPABASE_URL:origin,[name]:key})),{url:origin,key});
 }
 const both={...runtime(publicKey),SUPABASE_ANON_KEY:'sb_publishable_legacy_other'};
 assert.equal(resolveAuthConfig(both).key,publicKey);
 for(const blank of [undefined,null,'',' \n '])assert.equal(resolveAuthConfig({...both,SUPABASE_PUBLISHABLE_KEY:blank}).key,both.SUPABASE_ANON_KEY);
});

test('a supplied invalid alias never falls back or exposes secret and service-role keys',()=>{
 const rejected=['sb_secret_private_fixture',legacy('service_role'),legacy('authenticated'),'not-a-key','"'+publicKey+'"','broken.jwt.value',123,{get(){}},
  'sb_publishable_',publicKey+'"',publicKey+"'",publicKey+'`','sb_publishable_test alias','sb_publishable_test\nalias','sb_publishable_test\u0000alias','sb_publishable_test\u007falias'];
 for(const key of rejected)for(const name of ['SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY']){
  const env={SUPABASE_URL:origin,[name]:key,...(name==='SUPABASE_PUBLISHABLE_KEY'?{SUPABASE_ANON_KEY:publicKey}:{})};
  const result=browserConfig(env);
  assert.deepEqual(result,{supabaseUrl:'',supabaseAnonKey:'',authConfig:{configured:false,urlStatus:'valid',keyStatus:'invalid'}});
  if(typeof key==='string')assert.ok(!JSON.stringify(result).includes(key));
 }
 const result=browserConfig({...runtime(publicKey),SUPABASE_ANON_KEY:'sb_secret_unused_legacy'});
 assert.equal(result.supabaseAnonKey,publicKey);
 assert.doesNotMatch(JSON.stringify(result),/sb_secret_unused_legacy/);
});

test('URL and key diagnostics distinguish missing from invalid without returning rejected values',()=>{
 const examples=[
  [{},'missing','missing'],
  [runtime(undefined),'valid','missing'],
  [{SUPABASE_URL:' ',SUPABASE_PUBLISHABLE_KEY:publicKey},'missing','valid'],
  [{SUPABASE_URL:123,SUPABASE_PUBLISHABLE_KEY:publicKey},'invalid','valid'],
  [{SUPABASE_URL:'https://user:private@auth.example',SUPABASE_PUBLISHABLE_KEY:'rejected-key'},'invalid','invalid']
 ];
 for(const [env,urlStatus,keyStatus] of examples){
  const result=resolveAuthConfig(env);
  assert.deepEqual(result,{url:'',key:'',authConfig:{configured:false,urlStatus,keyStatus}});
 }
 for(const url of ['https://auth.example/rest/v1','https://auth.example?token=private','https://auth.example/#private','http://auth.example','not a URL']){
  const result=resolveAuthConfig({...runtime(publicKey),SUPABASE_URL:url});
  assert.equal(result.authConfig.urlStatus,'invalid');assert.equal(result.url,'');assert.equal(result.key,'');
 }
 assert.equal(resolveAuthConfig({...runtime(publicKey),SUPABASE_URL:'http://localhost:54321'}).authConfig.configured,true);
});

test('the config route and CSP use the shared alias while exposing only bounded diagnostic metadata',async()=>{
 const env=runtime(publicKey),assets={'/account.html':{text:'<h1>Sign in</h1>',type:'text/html'}};
 const response=await respond(new Request('https://site.test/api/config'),env,assets),body=await response.json();
 assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.equal(body.supabaseAnonKey,publicKey);
 assert.deepEqual(body.authConfig,{configured:true,urlStatus:'valid',keyStatus:'valid'});
 const page=await respond(new Request('https://site.test/account.html'),env,assets);
 assert.ok(page.headers.get('Content-Security-Policy').includes(' '+origin));
 const invalid=await respond(new Request('https://site.test/api/config'),runtime('sb_secret_do_not_expose'),assets);
 const invalidBody=await invalid.json();
 assert.equal(invalidBody.supabaseAnonKey,'');assert.equal(invalidBody.authConfig.keyStatus,'invalid');
 assert.doesNotMatch(JSON.stringify(invalidBody),/sb_secret_do_not_expose/);
});

test('browser configuration errors carry fixed codes without placing diagnostics or values in product copy',()=>{
 for(const [env,code] of [[{},'auth_url_missing'],[runtime(undefined),'auth_key_missing'],[runtime('sb_secret_hidden'),'auth_key_invalid'],
  [{...runtime(publicKey),SUPABASE_URL:'https://auth.example/rest/v1'},'auth_url_invalid']]){
  assert.throws(()=>publicAuthConfig(browserConfig(env)),error=>{
   assert.equal(error.code,code);assert.equal(error.message,'Sign-in is currently unavailable. Please try again later.');return true;
  });
 }
 assert.throws(()=>publicAuthConfig({supabaseUrl:'',supabaseAnonKey:'',authConfig:{urlStatus:'secret-value',keyStatus:'secret-value'}}),{code:'auth_url_missing'});
 assert.throws(()=>publicAuthConfig({supabaseUrl:'invalid',supabaseAnonKey:publicKey}),{code:'auth_url_invalid'});
});

test('bootstrap HTTP and malformed JSON errors are distinct, bounded and retryable',async t=>{
 let response;
 const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'/api/config');assert.equal(options.cache,'no-store');return response});
 for(const [reply,code,status] of [[new Response('private edge response',{status:403}),'auth_bootstrap_http',403],
  [new Response('private invalid JSON'),'auth_bootstrap_json',undefined],
  [Response.json(browserConfig(runtime('invalid-key'))),'auth_key_invalid',undefined]]){
  response=reply;
  await assert.rejects(getAuthClient(),error=>{
   assert.equal(error.code,code);assert.equal(error.status,status);assert.equal(error.message,'Sign-in is currently unavailable. Please try again later.');return true;
  });
 }
 assert.equal(fetch.mock.callCount(),3,'A failed bootstrap must not remain cached');
});

test('account authentication and Supabase REST use the selected alias consistently',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push(url);assert.equal(options.headers.apikey,publicKey);assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'manual');
  if(url===origin+'/auth/v1/user')return Response.json({id:user});
  assert.ok(url.startsWith(origin+'/rest/v1/hb_settings?'));return Response.json([]);
 });
 for(const env of [runtime(publicKey),{...runtime(publicKey),SUPABASE_ANON_KEY:'sb_publishable_legacy_other'},
  {SUPABASE_URL:origin,SUPABASE_ANON_KEY:publicKey}]){
  const response=await accountAPI(accountRequest(),env);assert.equal(response.status,200);assert.ok((await response.json()).settings);
 }
 assert.equal(calls.length,6);
});

test('AI request authentication uses the same alias and preserves its HTTPS requirement',async t=>{
 t.mock.method(console,'info',()=>{});
 const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,origin+'/auth/v1/user');assert.equal(options.headers.apikey,publicKey);
  assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.redirect,'manual');return Response.json({id:user});
 });
 for(const env of [runtime(publicKey),{...runtime(publicKey),SUPABASE_ANON_KEY:'sb_publishable_legacy_other'},
  {SUPABASE_URL:origin,SUPABASE_ANON_KEY:publicKey}]){
  const response=await modelAPI(modelRequest(),env,{});assert.equal(response.status,200);assert.equal((await response.json()).status,'platform');
 }
 const local=await modelAPI(modelRequest(),{...runtime(publicKey),SUPABASE_URL:'http://localhost:54321'},{});
 assert.equal(local.status,503);assert.equal(fetch.mock.callCount(),3);
});

test('invalid selected credentials fail closed before account or AI authentication requests',async t=>{
 t.mock.method(console,'info',()=>{});
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail('Invalid configuration must not reach Supabase'));
 for(const key of ['sb_secret_hidden',legacy('service_role'),{}]){
  const env={...runtime(key),SUPABASE_ANON_KEY:publicKey};
  assert.equal((await accountAPI(accountRequest(),env)).status,503);
  const response=await modelAPI(modelRequest(),env,{});assert.equal(response.status,503);assert.equal((await response.json()).code,'auth_unavailable');
 }
 assert.equal(fetch.mock.callCount(),0);
});
