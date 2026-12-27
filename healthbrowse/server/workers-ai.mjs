import {CompletionError,readDeepSeekResult} from './deepseek-client.mjs';
import {isModelDisabled} from './model-policy.mjs';
import {workersLlamaModel} from '../dist/llama-pilot.js';

const gemma='@cf/google/gemma-4-26b-a4b-it';
const qwen='@cf/qwen/qwen3.8-27b';
// Wrangler Previews share one configuration. A model pilot intended for the
// staging Preview must not leak into unrelated feature/production previews.
const buildBranch=typeof HEALTHBROWSE_BUILD_BRANCH==='undefined'?'':HEALTHBROWSE_BUILD_BRANCH;
export function isStagingModelPilot(env){
 return env.HEALTHBROWSE_ENV==='staging'||(env.HEALTHBROWSE_ENV==='preview'&&buildBranch==='staging');
}
// Production Qwen is reserved for consented synthetic scans, never chat or retrieval.
const workersModelAllowed=(env,model)=>!(env.HEALTHBROWSE_ENV==='production'&&env.SYNTHETIC_SCAN_REVIEW==='true'&&model===qwen)&&!isModelDisabled(env,model)&&
 (model!==qwen||env.HEALTHBROWSE_ENV!=='preview'||buildBranch==='staging');

export const workersModels=Object.freeze({general:gemma,professional:qwen,agent:gemma});
export const workersProtocol='workers-ai-cited-v1';

export function offersWorkersModels(env){
 return typeof env.AI?.run==='function'&&Object.values(workersModels).some(model=>workersModelAllowed(env,model));
}

export function workersEndpoint(env,route){
 const model=workersModels[route];
 if(!offersWorkersModels(env)||!model||!workersModelAllowed(env,model))return null;
 return {model,ai:env.AI,protocol:workersProtocol,compact:false};
}

// The 70B endpoint reports distinct serving identifiers for standard and structured requests.
// Preserve that identifier on the answer and on the review. Any other checkpoint fails closed.
export function readWorkersResult(data,requested,schema,jsonMode=false){
 if(requested!==workersLlamaModel)return {value:readDeepSeekResult(data,requested,schema)};
 const servedModel=data?.model;
 const expected=jsonMode?'@cf/meta/llama-3.3-70b-json':'@cf/meta/llama-3.3-70b-instruct-sd';
 if(servedModel!==requested&&servedModel!==expected)throw new CompletionError('provider_model_mismatch');
 return {value:readDeepSeekResult(data,servedModel,schema),servedModel};
}

// Raw responses preserve quota and availability errors for the shared failover logic.
export function runWorkersCompletion(config,messages,maxTokens,schema,signal){
 if(config.clinicianLlama){
  // Native Workers AI Llama uses max_tokens and a direct JSON schema.
  return config.ai.run(config.model,{
   messages:[{...messages[0],content:messages[0].content+'\nReturn only JSON matching this schema: '+JSON.stringify(schema)},...messages.slice(1)],
   stream:false,temperature:0,max_tokens:maxTokens,
   response_format:{type:'json_schema',json_schema:schema}
  },{signal,returnRawResponse:true});
 }
 if(config.model===workersLlamaModel){
  return config.ai.run(config.model,{
   messages:[{...messages[0],content:messages[0].content+'\nReturn JSON matching this schema: '+JSON.stringify(schema)},...messages.slice(1)],
   stream:false,temperature:0,max_tokens:Math.min(maxTokens,384),
   ...(config.jsonMode?{response_format:{type:'json_schema',json_schema:schema}}:{})
  },{signal,returnRawResponse:true});
 }
 // Gemma's job here is bounded JSON extraction. Supply the contract in the
 // prompt as well as validating it locally, without compiling a grammar per call.
 const isGemma=config.model===gemma;
 const prompt=isGemma?[{...messages[0],content:messages[0].content+'\nReturn only JSON matching this schema: '+JSON.stringify(schema)},...messages.slice(1)]:messages;
 return config.ai.run(config.model,{
  messages:prompt,stream:false,temperature:0,max_completion_tokens:maxTokens,
  // Cloudflare issue #16165 reports that low + strict json_schema can stall
  // on some inputs. Medium retains strict schema enforcement; validate live
  // before lifting the operator's temporary model quarantine.
  ...(config.model===qwen?{reasoning_effort:'medium'}:{}),
  ...(isGemma?{chat_template_kwargs:{enable_thinking:false}}:{}),
  response_format:isGemma?{type:'json_object'}:{type:'json_schema',json_schema:{name:'healthbrowse',strict:true,schema}}
 },{signal,returnRawResponse:true});
}
