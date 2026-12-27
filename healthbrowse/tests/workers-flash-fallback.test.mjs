import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clinicianResearchBackupEndpoint,buddyModelRoutes,buddyEndpoint,browserModelRoutes,modelEndpoint} from '../server/model-provider.mjs';
import {buddyModelNames} from '../server/public-config.mjs';
import {workersModels,runWorkersCompletion,readWorkersResult} from '../server/workers-ai.mjs';
import {workersLlamaModel} from '../dist/llama-pilot.js';
import {SARVAM_FLASH_MODEL} from '../server/sarvam-client.mjs';

const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
const scopes=[['production',config.vars],['staging',config.env.staging.vars],['preview',config.previews.vars]];
const disabled=[workersModels.general,workersModels.professional];
const AI={run(){throw Error('Never call live inference in a configuration test.')}};

test('Qwen is offered for staging Browser and Buddy while production keeps both models quarantined',()=>{
 for(const [scope,vars] of scopes){
  assert.equal(vars.MODEL_PROVIDER,'sarvam',scope);
  assert.ok(vars.MODEL_DISABLED_MODELS.split(',').includes(workersModels.general),scope);
  assert.equal(([vars.MODEL_DISABLED_MODELS,vars.MODEL_DISABLED_TEXT_MODELS].join(',')).split(',').includes(workersModels.professional),scope==='production',scope);
  const env={...vars,AI,SARVAM_API_KEY:'synthetic-fixture-only'};
  assert.equal(modelEndpoint(env,'general')?.model,SARVAM_FLASH_MODEL,scope);
  assert.equal(modelEndpoint(env,'professional')?.model,SARVAM_FLASH_MODEL,scope);
  assert.equal(buddyModelRoutes(env,'general').has('workers-ai'),false,scope);
  // A Node test is not a branch Preview build; only the separate staging
  // Worker is entitled here. Preview eligibility is tested under esbuild below.
  const permitted=scope==='staging';
  assert.equal(browserModelRoutes(env).has(workersModels.professional),permitted,scope);
  assert.equal(buddyModelRoutes(env,'professional').has('workers-ai'),permitted,scope);
  assert.equal(buddyEndpoint(env,workersModels.professional,'general')?.model,permitted?workersModels.professional:undefined,scope);
  assert.equal(browserModelRoutes(env).has(workersModels.general),false,scope);
  const names=buddyModelNames(env);
  assert.equal(names.workers?.professional,permitted?workersModels.professional:undefined,scope);
  if(permitted){
   assert.equal(names.preferred,'sarvam');
   assert.equal(clinicianResearchBackupEndpoint(env)?.model,SARVAM_FLASH_MODEL,
    'staging clinician research must retain Flash review during a Qwen pilot');
  }
 }
});

test('only the staging branch Preview can select the Qwen and Llama pilots in Browser and Buddy',async()=>{
 const {build}=await import('esbuild');
 for(const branch of ['staging','feature/synthetic-research','main','']){
  const {outputFiles}=await build({
   stdin:{resolveDir:process.cwd(),contents:
    "export {browserModelRoutes,buddyModelRoutes,buddyEndpoint,modelEndpoint,clinicianResearchBackupEndpoint} from './server/model-provider.mjs'"},
   define:{HEALTHBROWSE_BUILD_BRANCH:JSON.stringify(branch)},
   bundle:true,format:'esm',write:false
  });
  const gateway=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const env={...config.previews.vars,AI,LLAMA_SERVICE:{fetch(){}},SARVAM_API_KEY:'synthetic-fixture-only'};
  const isStaging=branch==='staging';
  assert.equal(gateway.browserModelRoutes(env).has('llama3.2:3b'),isStaging,branch);
  assert.equal(Boolean(gateway.buddyEndpoint(env,'llama3.2:3b','general')),isStaging,branch);
  assert.equal(gateway.browserModelRoutes(env).has(workersLlamaModel),isStaging,branch);
  assert.equal(Boolean(gateway.buddyEndpoint(env,workersLlamaModel,'general')),isStaging,branch);
  assert.ok(!gateway.browserModelRoutes(env,'professional').has(workersLlamaModel));
  assert.equal(gateway.buddyEndpoint(env,workersLlamaModel,'professional'),null);
  assert.equal(gateway.browserModelRoutes(env).has(workersModels.professional),isStaging,branch);
  assert.equal(gateway.buddyModelRoutes(env,'professional').has('workers-ai'),isStaging,branch);
  assert.equal(gateway.buddyEndpoint(env,workersModels.professional,'general')?.model,
   isStaging?workersModels.professional:undefined,branch);
  assert.equal(gateway.modelEndpoint(env,'general').model,SARVAM_FLASH_MODEL,branch);
  assert.equal(gateway.clinicianResearchBackupEndpoint(env).model,SARVAM_FLASH_MODEL,branch);
 }
});

test('production offers hosted Llama to General Browser and Buddy without changing defaults',()=>{
 const env={...config.vars,AI,SARVAM_API_KEY:'synthetic-fixture-only'};
 const endpoint=buddyEndpoint(env,workersLlamaModel,'general');
 assert.equal(endpoint.model,workersLlamaModel);
 assert.equal(endpoint.ai,AI);
 assert.equal(browserModelRoutes(env,'general').get(workersLlamaModel)?.model,workersLlamaModel);
 const names=buddyModelNames(env);
 assert.deepEqual(names.workersLlama,{general:workersLlamaModel,professional:null});
 assert.equal(names.preferred,'sarvam');
 assert.equal(modelEndpoint(env,'general').model,SARVAM_FLASH_MODEL);
 assert.equal(buddyEndpoint(env,undefined,'general').model,SARVAM_FLASH_MODEL);
 assert.equal(modelEndpoint(env,'professional').model,SARVAM_FLASH_MODEL);
 assert.equal(clinicianResearchBackupEndpoint(env).model,SARVAM_FLASH_MODEL);
 assert.ok(!browserModelRoutes(env,'professional').has(workersLlamaModel));
 for(const route of ['professional','agent']){
  assert.equal(buddyEndpoint(env,workersLlamaModel,route),null);
  assert.ok(!buddyModelRoutes(env,route).has(workersLlamaModel));
 }
});

for(const [scope,vars] of scopes.filter(([scope])=>scope!=='preview')){
test(`${scope} hosted Llama uses the native token limit, JSON and availability controls`,async()=>{
 const calls=[];
 const env={...vars,AI:{run(...args){calls.push(args);return Response.json({response:'{}'})}}};
 const endpoint=buddyEndpoint(env,workersLlamaModel,'general');
 assert.equal(buddyModelNames(env).workersLlama.general,workersLlamaModel);
 await runWorkersCompletion(endpoint,[{role:'system',content:'Use evidence.'}],5000,{type:'object'},new AbortController().signal);
 const [[model,body]]=calls;
 assert.equal(model,workersLlamaModel);
 assert.equal(body.max_tokens,384);
 assert.equal(body.response_format,undefined);
 assert.match(body.messages[0].content,/Return JSON matching this schema/);
 await runWorkersCompletion({...endpoint,jsonMode:true},[{role:'system',content:'Use evidence.'}],100,{type:'object'},new AbortController().signal);
 assert.deepEqual(calls[1][1].response_format,{type:'json_schema',json_schema:{type:'object'}});
 for(const unavailable of [{...env,HEALTHBROWSE_ENV:'development'},{...env,HEALTHBROWSE_ENV:undefined},
  {...env,AI:undefined},{...env,AI:{}},{...env,MODEL_DISABLED_MODELS:workersLlamaModel}]){
  assert.equal(buddyModelNames(unavailable).workersLlama,undefined);
  assert.equal(buddyEndpoint(unavailable,workersLlamaModel,'general'),null);
  assert.ok(!browserModelRoutes(unavailable,'general').has(workersLlamaModel));
 }
});
}

test('staging clinician research picks a configured Flash fallback if Qwen is quarantined',()=>{
 const available={MODEL_PROVIDER:'sarvam',SARVAM_API_KEY:'synthetic-fixture-only',AI};
 assert.equal(clinicianResearchBackupEndpoint(available)?.model,workersModels.professional,
  'healthy Workers deployment preserves the existing reviewer');
 const env={...available,MODEL_DISABLED_MODELS:disabled.join(',')};
 assert.equal(clinicianResearchBackupEndpoint(env)?.model,SARVAM_FLASH_MODEL);
 assert.equal(clinicianResearchBackupEndpoint({...env,SARVAM_API_KEY:''}),null,
  'do not invent credentials or fall back to a third-party provider silently');
 assert.equal(clinicianResearchBackupEndpoint({...env,MODEL_PROVIDER:'workers-ai'}),null,
  'Flash is an opt-in serving provider, not a generic fallback for every deployment');
});

test('70B provenance retains the reported model and rejects substitutions or malformed answers',()=>{
 const id='@cf/meta/llama-3.3-70b-instruct-sd';
 const schema={type:'object',required:['answer'],properties:{answer:{type:'string'}}};
 const raw={model:id,response:{answer:'A synthetic fixture.'}};
 assert.equal(readWorkersResult(raw,workersLlamaModel,schema).servedModel,id);
 assert.equal(readWorkersResult({...raw,model:workersLlamaModel},workersLlamaModel,schema).servedModel,workersLlamaModel);
 for(const model of [undefined,'@cf/meta/llama-3.3-70b-json','@cf/meta/llama-3.1-8b-instruct']){
  assert.throws(()=>readWorkersResult({...raw,model},workersLlamaModel,schema),{code:'provider_model_mismatch'});
 }
 const jsonModel='@cf/meta/llama-3.3-70b-json';
 assert.equal(readWorkersResult({...raw,model:jsonModel},workersLlamaModel,schema,true).servedModel,jsonModel);
 assert.throws(()=>readWorkersResult(raw,workersLlamaModel,schema,true),{code:'provider_model_mismatch'});
 assert.throws(()=>readWorkersResult(raw,workersModels.professional,schema),{code:'provider_model_mismatch'});
 assert.throws(()=>readWorkersResult({...raw,response:{answer:42}},workersLlamaModel,schema),{code:'provider_output_invalid'});
});
