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
  assert.equal(seen.init.redirect,'manual');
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

import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {unzipSync,strFromU8} from 'fflate';
const sample=()=>JSON.parse(readFileSync(new URL('../nutrition/examples/request.json',import.meta.url)));
const embedded={SUPABASE_URL:'https://auth.example.org',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',PLAN_SIGNING_KEY:'s'.repeat(64)};
function local(req,config=embedded,id='1'){
  return nutritionAPI(req,config,{},async(url,init)=>{
    assert.equal(url,'https://auth.example.org/auth/v1/user');
    assert.equal(init.body,undefined);
    assert.equal(init.headers.Authorization,'Bearer user');
    return Response.json({id:id.repeat(8)+'-8532-4652-bc67-98ac465e8102'});
  });
}
test('local USDA index has matching IDs, stable values, missing nutrients and exact-name checks',async()=>{
  const res=await local(get('foods/search?query=banana'));
  const data=await res.json();
  assert.equal(data.foods.find(f=>f.fdc_id===173944).per_100g.calories_kcal,89);
  assert.match(data.edition,/2018/);
  const x=sample();
  x.meals[0].foods=[{name:'banana',grams:99}];
  assert.equal((await local(post('generate',JSON.stringify(x)))).status,409);
  x.meals[0].foods[0].name='bananas, raw';
  assert.equal((await local(post('generate',JSON.stringify(x)))).status,200);
  x.patient_profile.age=12;
  assert.equal((await local(post('generate',JSON.stringify(x)))).status,422);
  assert.equal((await local(get('foods/search?query=Alex+Example'))).status,422);
});
test('private local exports use a single random D1 secret and verify ownership and integrity',async()=>{
  const db=new DatabaseSync(':memory:');
  const DB={
    prepare(sql){
      return {sql,bind(...args){return {sql,args}},async first(col){return db.prepare(sql).get()?.[col]}};
    },
    async batch(items){for(const {sql,args=[]} of items)db.prepare(sql).run(...args)}
  };
  const config={...embedded,DB,PLAN_SIGNING_KEY:undefined};
  const result=await local(post('generate',JSON.stringify(sample())),config);
  assert.equal(result.status,200);
  const obj=await result.json();
  assert.equal(obj.plan.daily_totals.calories_kcal,771.4);
  assert.equal(obj.plan.bmr_kcal,1623.75);
  assert.deepEqual(obj.plan.allergen_flags[0].possible_allergens,['tree nuts']);
  const request=fmt=>post('export?format='+fmt,JSON.stringify(obj));
  const pdf=await local(request('pdf'),config);
  assert.match(await pdf.text(),/^%PDF-1.4[\s\S]*possible match for tree nuts/);
  const doc=await local(request('docx'),config);
  const zip=unzipSync(new Uint8Array(await doc.arrayBuffer()));
  assert.match(strFromU8(zip['word/document.xml']),/771.4/);
  assert.match(strFromU8(zip['word/footer1.xml']),/consult a registered dietitian/);
  assert.equal((await local(request('pdf'),config,'2')).status,403);
  obj.plan.daily_totals.calories_kcal=22;
  assert.equal((await local(request('pdf'),config)).status,403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nutrition_signing').get().n,1);
  db.close();
});
test('embedded auth is mandatory and a partial gateway never falls back',async()=>{
  const req=get('foods/catalog');
  assert.equal((await nutritionAPI(req,embedded,{},async()=>new Response(null,{status:401}))).status,401);
  assert.equal((await local(req,{...embedded,NUTRITION_ORIGIN:'https://test.invalid'})).status,503);
});
