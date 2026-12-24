import test from 'node:test';
import assert from 'node:assert/strict';
import {nutritionAPI} from '../server/nutrition-api.mjs';

const env={NUTRITION_ORIGIN:'https://private.example.org',NUTRITION_GATEWAY_KEY:'a'.repeat(64)};
const get=(path,auth=true)=>new Request('https://health.example/api/v1/'+path,{headers:auth?{Authorization:'Bearer user',Cookie:'ignored'}:{}});
const post=(path,body='{}')=>new Request('https://health.example/api/v1/diet-plan/'+path,
  {method:'POST',headers:{Authorization:'Bearer user','Content-Type':'application/json'},body});

test('nutrition requires configured origin, user and allowed routes',async()=>{
  let sent=0;
  for(const [req,config,status] of [
    [get('foods/catalog',false),env,401],[get('foods/catalog'),{},503],
    [get('foods/catalog'),{...env,HOSPITAL_PILOT:'true'},403],
    [get('foods/search?query=milk&name=private'),env,422],
    [get('foods/search?query=mrn123'),env,422],
    [get('foods/secret'),env,404],[get('diet-plan/export'),env,405],
    [post('export?format=html'),env,422],[post('generate','a'.repeat(1048577)),env,413]
  ]) assert.equal((await nutritionAPI(req,config,{},()=>sent++)).status,status);
  assert.equal(sent,0);
});

test('forwards only approved headers and retains the upstream throttle',async()=>{
  let seen;
  const res=await nutritionAPI(get('foods/search?query=banana'),env,{},async(url,init)=>{
    seen={url,init};
    return Response.json({detail:'limit'},{status:429,headers:{'Retry-After':'30','Set-Cookie':'ignored'}});
  });
  assert.equal(seen.url,env.NUTRITION_ORIGIN+'/api/v1/foods/search?query=banana');
  assert.deepEqual(seen.init.headers,{Authorization:'Bearer user','X-Nutrition-Gateway':env.NUTRITION_GATEWAY_KEY});
  assert.equal(seen.init.redirect,'error');
  assert.equal(res.status,429);
  assert.equal(res.headers.get('retry-after'),'30');
  assert.equal(res.headers.get('set-cookie'),null);
});

test('streams authenticated attachments and rejects HTML and mislabeled responses',async()=>{
  const req=()=>post('export?format=pdf','x'.repeat(42000));
  const res=await nutritionAPI(req(),env,{},async(url,init)=>{
    assert.equal(init.body.byteLength,42000);
    return new Response('pdf bytes',{headers:{'Content-Type':'application/pdf',
      'Content-Disposition':'attachment; filename="nutrition-plan-2026-12-24.pdf"'}});
  });
  assert.equal(res.status,200);
  assert.equal(await res.text(),'pdf bytes');
  assert.match(res.headers.get('cache-control'),/no-store/);
  assert.equal((await nutritionAPI(req(),env,{},async()=>new Response('html'))).status,502);
  assert.equal((await nutritionAPI(req(),env,{},async()=>Response.json({}))).status,502);
});
