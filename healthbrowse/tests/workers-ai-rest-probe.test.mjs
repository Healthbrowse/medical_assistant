import test from 'node:test';
import assert from 'node:assert/strict';
import {modelIds,probeWorkersRest,parseCLI,failureCode,providerCode} from '../scripts/probe-workers-ai-rest.mjs';

const accountId='a'.repeat(32),token='fixture-only-not-a-real-secret';
const passed=()=>Response.json({success:true,result:{response:'5'}});
const opts={accountId,token};

test('direct Workers probe sends only bounded synthetic input and never exposes credentials or text',async()=>{
 const received=[];
 const result=await probeWorkersRest({...opts,structured:true,fetcher:async(url,init)=>{
  received.push({url,init});
  return passed();
 }});
 assert.equal(result.status,'passed');
 assert.equal(result.requests,4);
 assert.deepEqual(result.results.map(x=>[x.model,x.mode,x.status]),[
  [modelIds.gemma,'plain','passed'],[modelIds.gemma,'structured','passed'],
  [modelIds.qwen,'plain','passed'],[modelIds.qwen,'structured','passed']
 ]);
 for(const {url,init} of received){
  assert.match(url,/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/a{32}\/ai\/run\/@cf\//);
  assert.equal(init.redirect,'manual');
  assert.equal(init.method,'POST');
  assert.equal(init.headers.Authorization,'Bearer '+token);
  const body=JSON.parse(init.body);
  assert.ok(body.max_completion_tokens<=256);
  assert.ok(body.messages[1].content.includes('2 + 3')||body.messages[1].content.includes('answer set to "5"'));
  assert.equal(body.stream,false);
 }
 const output=JSON.stringify(result);
 assert.doesNotMatch(output,/fixture-only|aaaaaaa|Bearer|Return ONLY/);
 assert.ok(!result.results.some(r=>Object.hasOwn(r,'answer')));
});

test('diagnostic labels provider codes without printing provider error bodies',async()=>{
 const result=await probeWorkersRest({...opts,fetcher:async(url)=>
  url.endsWith(modelIds.gemma)?Response.json({success:false,errors:[{code:3036,message:'SECRET TRACE'}]},{status:429}):
  Response.json({success:false,errors:[{code:3007,message:'private diagnostics'}]},{status:408})
 });
 assert.equal(result.status,'failed');
 assert.deepEqual(result.results.map(x=>[x.code,x.providerCode,x.httpStatus]),[
  ['free_allocation_exhausted',3036,429],['cloudflare_timeout',3007,408]
 ]);
 assert.doesNotMatch(JSON.stringify(result),/SECRET TRACE|private diagnostics/);
 assert.equal(failureCode(403,5035),'paid_plan_required');
 assert.equal(failureCode(429,3040),'capacity_unavailable');
 assert.equal(providerCode({error:{code:'5028'}}),5028);
});

test('a stalled provider is bounded and does not prevent the other model probe',async()=>{
 let calls=0;
 const result=await probeWorkersRest({...opts,timeoutMs:10,fetcher:(_url,{signal})=>{
  calls++;
  if(calls>1)return Promise.resolve(passed());
  return new Promise((_,reject)=>signal.addEventListener('abort',
   ()=>reject(new DOMException('timeout','AbortError')),{once:true}));
 }});
 assert.equal(calls,2);
 assert.deepEqual(result.results.map(r=>r.code),['request_timeout','ok']);
 assert.equal(result.status,'failed');
});

test('Qwen medium reasoning probe keeps strict JSON schema while remaining isolated from Gemma',async()=>{
 const requests=[];
 const result=await probeWorkersRest({...opts,only:'qwen',structured:true,qwenReasoning:'medium',
  fetcher:async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return passed()}
 });
 assert.equal(result.requests,2);
 assert.deepEqual(result.results.map(x=>x.reasoningEffort),['medium','medium']);
 assert.ok(requests.every(x=>x.body.reasoning_effort==='medium'));
 assert.equal(requests[1].body.response_format.type,'json_schema');
 assert.equal(requests[1].body.response_format.json_schema.strict,true);
 assert.deepEqual(parseCLI(['--only=qwen','--structured','--qwen-reasoning=medium']),
  {only:'qwen',structured:true,timeoutMs:20000,qwenReasoning:'medium'});
 assert.throws(()=>parseCLI(['--qwen-reasoning=xhigh']));
});

test('invalid credentials and arbitrary URLs cannot trigger a probe',async()=>{
 let calls=0;
 const f=()=>{calls++;return passed()};
 const missing=await probeWorkersRest({...opts,token:'',fetcher:f});
 assert.equal(missing.status,'not_run');assert.equal(calls,0);
 const invalid=await probeWorkersRest({...opts,only:'https://example.com',fetcher:f});
 assert.equal(invalid.code,'invalid_options');assert.equal(calls,0);
 assert.deepEqual(parseCLI(['--only=gemma','--structured','--timeout-ms=5000']),
  {only:'gemma',structured:true,timeoutMs:5000,qwenReasoning:'low'});
 assert.throws(()=>parseCLI(['--url=https://example.com']));
});
