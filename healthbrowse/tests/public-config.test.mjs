import test from 'node:test';
import assert from 'node:assert/strict';
import {browserConfig,buddyModelNames} from '../server/public-config.mjs';
import {buddyModelRoutes,buddyEndpoint,browserModelRoutes,modelEndpoint,fallbackEndpoint,DEEPSEEK_MODELS,clinicianLlamaChoice,clinicianLlamaModel} from '../server/model-provider.mjs';
import {offersWorkersModels,workersModels} from '../server/workers-ai.mjs';
import {workersLlamaModel} from '../dist/llama-pilot.js';
test('the public configuration never exposes service secrets',()=>{
 const y=key=>browserConfig({SUPABASE_URL:'https://demo.supabase.co',SUPABASE_ANON_KEY:key}).supabaseAnonKey;
 assert.equal(y('sb_secret_example'),'');assert.equal(y('a.'+btoa('{"role":"service_role"}')+'.b'),'');
 assert.equal(y('sb_publishable_example'),'sb_publishable_example');
});

test('public model names contain only configured role endpoints and no credentials',()=>{
 const AI={run(){}},sarvam='deepseekv4.1-flash-1017';
 const env={HEALTHBROWSE_ENV:'staging',MODEL_PROVIDER:'sarvam',HF_TOKEN:'private-hf-token',GROQ_API_KEY:'private-groq-key',SARVAM_API_KEY:'private-sarvam-key',AI};
 const names=buddyModelNames(env);
 assert.deepEqual(names,{general:DEEPSEEK_MODELS.general,professional:DEEPSEEK_MODELS.professional,groq:'openai/gpt-oss-120b',
  workers:{general:workersModels.general,professional:workersModels.professional},sarvam:{general:sarvam,professional:sarvam},
  clinicianLlama:{general:null,professional:clinicianLlamaModel,label:'Llama 3.3 70B Instruct · Clinicians (base model)'},
  workersLlama:{general:workersLlamaModel,professional:null},preferred:'sarvam'});
 assert.doesNotMatch(JSON.stringify(names),/private-|key|token|api\.sarvam|https:/);
 for(const role of ['general','professional']){
  const routes=buddyModelRoutes(env,role);
  const expectedChoices = ['sarvam', 'workers-ai', 'deepseek', 'groq'];
  expectedChoices.push(role === 'professional' ? clinicianLlamaChoice : workersLlamaModel);
  assert.deepEqual([...routes.keys()], expectedChoices);
  for(const [choice,config] of routes){
   assert.equal(buddyEndpoint(env,choice,role).model,config.model);
   if(role==='professional')assert.ok(browserModelRoutes(env,'professional').has(config.clinicianLlama?clinicianLlamaChoice:config.model));
   else assert.ok(browserModelRoutes(env,'general').has(config.model));
  }
  assert.equal(buddyEndpoint(env,clinicianLlamaChoice,'general'),null);
  assert.equal(browserModelRoutes(env,'general').has(clinicianLlamaModel),false);
  assert.equal(browserModelRoutes(env,'professional').has(clinicianLlamaModel),true);
  assert.equal(browserModelRoutes(env).has(clinicianLlamaModel),true,'the shared browser catalog advertises it for role-aware menus');
 }
 assert.equal(buddyModelRoutes(env,'agent').has('sarvam'),false);
 assert.equal(browserModelRoutes(env).has(DEEPSEEK_MODELS.agent),false);
 assert.equal(buddyEndpoint(env,'unknown-provider','general'),null);
 const production={...env,HEALTHBROWSE_ENV:'production'};
 assert.equal(buddyModelNames(production).clinicianLlama,undefined);
 assert.equal(browserModelRoutes(production,'professional').has(clinicianLlamaModel),false);
 assert.equal(buddyEndpoint(production,clinicianLlamaChoice,'professional'),null);
});

test('absent credentials and missing AI binding do not advertise a configured model',()=>{
 for(const env of [{},{MODEL_PROVIDER:'workers-ai'},{MODEL_PROVIDER:'deepseek',HF_TOKEN:' '},
  {MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:''},{MODEL_PROVIDER:'groq',GROQ_API_KEY:' '}]){
  assert.deepEqual(buddyModelNames(env),{general:null,professional:null});
  assert.deepEqual([...buddyModelRoutes(env,'general')],[]);
  assert.deepEqual([...browserModelRoutes(env)],[]);
  assert.equal(offersWorkersModels(env),false);
 }
 const env={MODEL_PROVIDER:'sarvam',AI:{run(){}}};
 assert.equal(offersWorkersModels(env),true);
 assert.equal(buddyModelNames(env).preferred,'workers-ai');
 assert.equal(buddyEndpoint(env,'workers-ai','professional').model,workersModels.professional);
});

test('invalid role overrides remove only that capability without deleting valid model IDs',()=>{
 const env={MODEL_PROVIDER:'deepseek',HF_TOKEN:'test-hf-token',DEEPSEEK_GENERAL_MODEL:'invalid-private-value',
  DEEPSEEK_CLINICIAN_MODEL:'deepseek-ai/DeepSeek-R1-Distill-Qwen-14B',GROQ_API_KEY:'test-groq-key',
  SARVAM_API_KEY:'test-sarvam-key',SARVAM_MODEL:DEEPSEEK_MODELS.general};
 const names=buddyModelNames(env);
 assert.equal(names.general,null);
 assert.equal(names.professional,env.DEEPSEEK_CLINICIAN_MODEL);
 assert.equal(names.sarvam,undefined);
 assert.equal(buddyModelRoutes(env,'general').has('deepseek'),false);
 assert.equal(buddyModelRoutes(env,'professional').has('deepseek'),true);
 const light='deepseek-ai/DeepSeek-R1-0528-Qwen3-8B';
 for(const role of ['general','professional'])assert.equal(buddyModelRoutes({...env,DEEPSEEK_GENERAL_MODEL:light,DEEPSEEK_CLINICIAN_MODEL:light},role).get('deepseek').model,light);
});

test('the configured Groq checkpoint is consistent in automatic, Buddy, Browser and fallback routing',()=>{
 const model='openai/gpt-oss-20b',env={MODEL_PROVIDER:'groq',GROQ_API_KEY:'test-groq-key',GROQ_MODEL:model};
 assert.deepEqual(buddyModelNames(env),{general:null,professional:null,groq:model,preferred:'groq'});
 assert.equal(modelEndpoint(env,'general').model,model);
 assert.equal(buddyEndpoint(env,'groq','professional').model,model);
 assert.deepEqual([...browserModelRoutes(env).keys()],[model]);
 const secondary={...env,MODEL_PROVIDER:'workers-ai'};
 assert.equal(buddyEndpoint(secondary,'groq','general').model,model);
 assert.equal(fallbackEndpoint(secondary),null,'A configured manual choice does not enable automatic fallback');
 assert.equal(fallbackEndpoint({...secondary,MODEL_FALLBACK_PROVIDER:'groq'}).model,model);
 assert.equal(buddyModelNames({...env,GROQ_MODEL:'unsupported-checkpoint'}).groq,undefined);
});

test('clinician validation is advertised only in the staging workspace',()=>{
 assert.equal(browserConfig({HEALTHBROWSE_ENV:'staging'}).clinicianValidation,true);
 for(const env of [{HEALTHBROWSE_ENV:'production'},{HEALTHBROWSE_ENV:'preview'},{}])assert.equal(browserConfig(env).clinicianValidation,undefined);
});

test('clinician Llama uses Workers AI without Hugging Face credentials',()=>{
 const AI={run(){}},env={HEALTHBROWSE_ENV:'staging',AI};
 const config=buddyEndpoint(env,clinicianLlamaChoice,'professional');
 assert.equal(config.model,'@cf/meta/llama-3.3-70b-instruct-fp8-fast');
 assert.equal(buddyEndpoint(env,workersLlamaModel,'professional'),null);
 assert.equal(browserModelRoutes(env,'professional').has(workersLlamaModel),false);
 assert.equal(buddyEndpoint({...env,MODEL_DISABLED_MODELS:workersLlamaModel},clinicianLlamaChoice,'professional'),null);
 assert.equal(config.ai,AI);
 assert.equal(buddyEndpoint(env,clinicianLlamaChoice,'general'),null);
 assert.equal(buddyEndpoint(env,clinicianLlamaModel,'general'),null);
 assert.equal(buddyEndpoint({HEALTHBROWSE_ENV:'staging'},clinicianLlamaChoice,'professional'),null);
});

test('staging branch preview exposes clinician Llama, not OpenBioLLM, without HF credentials',async()=>{
 const {build}=await import('esbuild');
 const {readFileSync}=await import('node:fs');
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
 for(const branch of ['staging','feature/other','main','']){
  const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:"export {buddyModelNames,browserConfig} from './server/public-config.mjs'; export {buddyEndpoint,browserModelRoutes,clinicianLlamaModel,clinicianLlamaChoice} from './server/model-provider.mjs'"},define:{HEALTHBROWSE_BUILD_BRANCH:JSON.stringify(branch)},bundle:true,format:'esm',write:false});
  const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const env={...config.previews.vars,AI:{run(){}}},eligible=branch==='staging';
  assert.equal(api.buddyModelNames(env).clinicianLlama?.professional,eligible?api.clinicianLlamaModel:undefined,branch);
  assert.equal(api.browserModelRoutes(env,'professional').has(api.clinicianLlamaModel),eligible,branch);
  assert.equal(api.browserModelRoutes(env,'general').has(api.clinicianLlamaModel),false,branch);
  assert.equal(api.buddyEndpoint(env,api.clinicianLlamaChoice,'professional')?.model,eligible?workersLlamaModel:undefined,branch);
  assert.equal(api.buddyEndpoint(env,api.clinicianLlamaChoice,'general'),null,branch);
  assert.equal(api.browserConfig(env).clinicianResearchModel,undefined,branch);
 }
});

test('clinician Browser and Buddy send the same native Llama schema without model substitution',async()=>{
 const {runWorkersCompletion,readWorkersResult}=await import('../server/workers-ai.mjs');
 const calls=[],env={HEALTHBROWSE_ENV:'staging',AI:{run:(...args)=>calls.push(args)}};
 const schema={type:'object',properties:{ok:{type:'string'}},required:['ok']};
 for(const route of [buddyEndpoint(env,clinicianLlamaChoice,'professional'),browserModelRoutes(env,'professional').get(clinicianLlamaModel)]){
  await runWorkersCompletion(route,[{role:'system',content:'Review'}],1200,schema);
  const [id,input]=calls.at(-1);
  assert.equal(id,workersLlamaModel);
  assert.equal(route.jsonMode,true);
  assert.equal(route.clinicianLlama,true);
  assert.equal(input.max_tokens,1200);
  assert.deepEqual(input.response_format.json_schema,schema);
 }
 assert.deepEqual(readWorkersResult({model:'@cf/meta/llama-3.3-70b-json',response:{ok:'yes'}},workersLlamaModel,schema,true).value,{ok:'yes'});
 assert.throws(()=>readWorkersResult({model:'another',response:{ok:'yes'}},workersLlamaModel,schema,true),/provider_model_mismatch/);
});
