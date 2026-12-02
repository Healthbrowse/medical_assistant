import {isModelDisabled} from './model-policy.mjs';

const gemma='@cf/google/gemma-4-26b-a4b-it';
const qwen='@cf/qwen/qwen3.8-27b';
// Wrangler Previews share one configuration. A model pilot intended for the
// staging Preview must not leak into unrelated feature/production previews.
const buildBranch=typeof HEALTHBROWSE_BUILD_BRANCH==='undefined'?'':HEALTHBROWSE_BUILD_BRANCH;
export function qwenStagingPilot(env){
 return env.HEALTHBROWSE_ENV==='staging'||(env.HEALTHBROWSE_ENV==='preview'&&buildBranch==='staging');
}
const workersModelAllowed=(env,model)=>!isModelDisabled(env,model)&&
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

// Raw responses preserve quota and availability errors for shared failover.
// For Qwen, the Cloudflare strict JSON-schema grammar can stall on longer input
// even when a short arithmetic schema works. Ask for JSON object output, put
// the exact contract in the system prompt, and rely on the *unchanged* local
// schema decoder, citation checker and second source-review request to fail
// closed on unsupported medical claims. This is NOT schema-verification bypass.
export function runWorkersCompletion(config,messages,maxTokens,schema,signal){
 const isGemma=config.model===gemma;
 const isQwen=config.model===qwen;
 const jsonObject=isGemma||isQwen;
 const prompt=jsonObject?[{...messages[0],content:messages[0].content+'\nReturn only final JSON matching this schema: '+JSON.stringify(schema)},...messages.slice(1)]:messages;
 return config.ai.run(config.model,{
  messages:prompt,stream:false,temperature:0,max_completion_tokens:maxTokens,
  ...(isQwen?{reasoning_effort:'medium'}:{}),
  ...(isGemma?{chat_template_kwargs:{enable_thinking:false}}:{}),
  response_format:jsonObject?{type:'json_object'}:{type:'json_schema',json_schema:{name:'healthbrowse',strict:true,schema}}
 },{signal,returnRawResponse:true});
}
