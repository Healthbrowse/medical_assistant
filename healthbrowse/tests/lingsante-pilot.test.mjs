import test from 'node:test';
import assert from 'node:assert/strict';
import {lingSantePilot} from '../server/lingsante-pilot.mjs';

const token = 'a'.repeat(64);
const env = {HEALTHBROWSE_ENV:'staging',LINGSANTE_PILOT:'enabled',LINGSANTE_OPERATOR_TOKEN:token,
  LINGSANTE_API_KEY:'test-only-key',LINGSANTE_FLASH_MODEL:'LingSante-3.1-flash',LINGSANTE_AIR_VL_MODEL:'inclusionAI/LingSante-3.1-air-VL'};
function run(send,{path='evidence',config={},options={}}={}) {
  const req = new Request('https://example.org/api/evaluation/lingsante/'+path,
    {method:'POST',headers:{Authorization:'Bearer '+token,Cookie:'private-cookie'},...options});
  return lingSantePilot(req,{...env,...config},{},send);
}
test('blocks non-staging, hospital, disabled, unauthenticated, arbitrary inputs and invalid config before fetch',async()=>{
  let calls=0;
  for(const args of [
    ...[{HEALTHBROWSE_ENV:'production'},{HEALTHBROWSE_ENV:'preview'},{HOSPITAL_PILOT:'true'},
      {LINGSANTE_PILOT:undefined},{LINGSANTE_OPERATOR_TOKEN:''},{LINGSANTE_API_KEY:''},
      {LINGSANTE_FLASH_MODEL:'other'}].map(config=>({config})),
    {options:{headers:{}}},{options:{headers:{Authorization:'Bearer '+'b'.repeat(64)}}},
    {options:{method:'GET'}},{options:{body:'patient data'}},{path:'report?data=1'},{path:'unknown'}
  ]) assert.ok([404,405,400,503].includes((await run(()=>{calls++},args)).status));
  assert.equal(calls,0);
});
const completion=(model,content,finish_reason='stop')=>Response.json({model,choices:[{finish_reason,message:{content}}]});
test('only sends fixed fixtures and returns the expected model and score',async()=>{
  for(const [path,answer] of [['evidence','INSUFFICIENT [A] [B]'],['clarify','Units'],['report','12.8 units/L']]){
    const model=path==='report'?env.LINGSANTE_AIR_VL_MODEL:env.LINGSANTE_FLASH_MODEL;
    const res=await run(async(url,init)=>{
      assert.equal(url,'https://maas-api.computrix.ai/v1/chat/completions');
      assert.equal(init.redirect,'error');
      assert.equal(init.headers.Authorization,'Bearer test-only-key');
      assert.doesNotMatch(JSON.stringify(init),/private-cookie|a{64}/);
      const body=JSON.parse(init.body);
      assert.equal(body.model,model);
      if(path==='report') assert.match(body.messages[0].content[1].image_url.url,/^data:image\/png;base64,/);
      return completion(model,answer);
    },{path});
    assert.equal(res.status,200);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const result=await res.json();
    assert.equal(result.model,model);
    assert.equal(result.exactMatch,true);
  }
});
test('no fallback, retries or raw errors for wrong model, incomplete output and upstream failures',async()=>{
  for(const send of [()=>completion('other','private'),()=>completion(env.LINGSANTE_FLASH_MODEL,'private','length'),
    ()=>new Response('private',{status:429}),()=>new Response('private'),()=>{throw Error('private')}]){
    let calls=0;
    const res=await run(()=>{calls++;return send()});
    assert.equal(res.status,502);
    assert.equal(calls,1);
    assert.doesNotMatch(await res.text(),/private/);
  }
  const result=await (await run(()=>completion(env.LINGSANTE_FLASH_MODEL,'private'))).json();
  assert.equal(result.exactMatch,false);
  assert.doesNotMatch(JSON.stringify(result),/private/);
});
