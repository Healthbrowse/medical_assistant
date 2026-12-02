import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clinicianResearchBackupEndpoint,buddyModelRoutes,browserModelRoutes,modelEndpoint} from '../server/model-provider.mjs';
import {workersModels} from '../server/workers-ai.mjs';
import {SARVAM_FLASH_MODEL} from '../server/sarvam-client.mjs';

const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
const scopes=[['production',config.vars],['staging',config.env.staging.vars],['preview',config.previews.vars]];
const disabled=[workersModels.general,workersModels.professional];
const AI={run(){throw Error('Never call live inference in a configuration test.')}};

test('production, staging and previews withhold the currently timing-out Workers routes',()=>{
 for(const [scope,vars] of scopes){
  assert.equal(vars.MODEL_PROVIDER,'sarvam',scope);
  for(const id of disabled)assert.ok(vars.MODEL_DISABLED_MODELS.split(',').includes(id),scope+' '+id);
  const env={...vars,AI,SARVAM_API_KEY:'synthetic-fixture-only'};
  assert.equal(modelEndpoint(env,'general')?.model,SARVAM_FLASH_MODEL,scope);
  assert.equal(modelEndpoint(env,'professional')?.model,SARVAM_FLASH_MODEL,scope);
  for(const route of ['general','professional']){
   assert.equal(buddyModelRoutes(env,route).has('workers-ai'),false,scope+' '+route);
  }
  for(const id of disabled)assert.equal(browserModelRoutes(env).has(id),false,scope);
 }
});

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
