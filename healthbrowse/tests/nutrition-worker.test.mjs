import test from 'node:test';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
test('Worker nutrition on a fresh D1 database with simulated Supabase',async()=>{
const bundle=await build({stdin:{contents:"import {nutritionAPI} from './server/nutrition-api.mjs'; export default {fetch:(req,env)=>nutritionAPI(req,env)}",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',minify:true});
const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-07-30',
d1Databases:['DB'],bindings:{SUPABASE_URL:'https://auth.example.org',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'},
outboundService:async(req)=>{assert.equal(req.url,'https://auth.example.org/auth/v1/user');return Response.json({id:'12345678-abcd-4208-8765-123456789012'})}});
try{
async function call(path,obj){
 const res=await mf.dispatchFetch('https://test.example/api/v1/'+path,{method:obj?'POST':'GET',headers:{Authorization:'Bearer user','Content-Type':'application/json'},body:JSON.stringify(obj)});
 assert.equal(res.status,200);
 if(!res.ok)throw Error(await res.text());return res
}
const data=await (await call('foods/search?query=banana')).json();
assert.equal(data.foods.find(r=>r.fdc_id===173944).per_100g.calories_kcal,89);
const plan=await (await call('diet-plan/generate',JSON.parse(readFileSync('nutrition/examples/request.json')))).json();
for(const fmt of ['pdf','docx'])assert.ok((await (await call('diet-plan/export?format='+fmt,plan)).arrayBuffer()).byteLength>1000);
}finally{await mf.dispose()}
});
