// Operator-run, bounded Cloudflare Workers AI connectivity probe.
// Fixed public arithmetic only. Never logs tokens, prompts, response bodies or account IDs.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const modelIds=Object.freeze({
  gemma:'@cf/google/gemma-4-26b-a4b-it',
  qwen:'@cf/qwen/qwen3.8-27b'
});
export const defaultTimeoutMs=20000;
const schema={
  type:'object',
  properties:{answer:{type:'string'}},
  required:['answer'],
  additionalProperties:false
};
const messages=[
  {role:'system',content:'This is a test with no patient data. Be concise.'},
  {role:'user',content:'What is 2 + 3? Reply with 5.'}
];
const codes={
  3007:'cloudflare_timeout',3008:'cloudflare_aborted',
  3036:'free_allocation_exhausted',3040:'capacity_unavailable',
  5035:'paid_plan_required',5028:'model_retired',
  5018:'model_access_denied',3041:'model_access_denied',
  5007:'model_not_found',3042:'invalid_model_id'
};
const validId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/i.test(value);
const validToken=value=>typeof value==='string'&&value.length>0&&value.length<=8192&&!/\s/.test(value);
const safeCode=value=>{
  if(Number.isInteger(value)&&value>=0&&value<=99999)return value;
  if(typeof value==='string'&&/^\d{1,5}$/.test(value))return Number(value);
  return undefined;
};
export const providerCode=data=>safeCode(data?.errors?.[0]?.code??data?.error?.code??data?.result?.error?.code);
export function failureCode(http,code){
  if(code!==undefined&&Object.hasOwn(codes,code))return codes[code];
  if(http===401)return 'authentication_error';
  if(http===403)return 'access_denied';
  if(http===408||http===504)return 'provider_timeout';
  if(http===429)return 'provider_rate_limited';
  if(http===402)return 'credits_exhausted';
  if(http===404||http===410)return 'model_unavailable';
  if(http===400||http===422)return 'invalid_request';
  if(http>=500)return 'provider_unavailable';
  return 'provider_error';
}
function requestBody(name,mode,qwenReasoning){
 const body={messages,stream:false,max_completion_tokens:mode==='plain'?128:256};
 if(name==='qwen')body.reasoning_effort=qwenReasoning;
 else body.chat_template_kwargs={enable_thinking:false};
 if(mode==='structured'){
  body.messages=[...messages.slice(0,1),{role:'user',content:'Return ONLY a JSON object with answer set to "5".'}];
  body.response_format=name==='gemma'?{type:'json_object'}:
   {type:'json_schema',json_schema:{name:'healthbrowse_probe',strict:true,schema}};
 }
 return body;
}
function outputPresent(payload){
 const value=payload?.result??payload;
 const answer=value?.response??value?.output??value?.choices?.[0]?.message?.content;
 return (typeof answer==='string'&&!!answer.trim())||
  (answer!==null&&typeof answer==='object'&&!Array.isArray(answer)&&Object.keys(answer).length>0);
}
export async function probeWorkersRest({
  accountId,token,fetcher=fetch,timeoutMs=defaultTimeoutMs,only='both',
  structured=false,qwenReasoning='low',now=()=>performance.now()
}={}){
 const result={version:1,checkedAt:new Date().toISOString(),source:'Cloudflare REST /ai/run',
  clinicalValidation:false,requests:0,status:'not_run',results:[]};
 if(!validId(accountId)||!validToken(token)||typeof fetcher!=='function'){
  result.code='missing_or_invalid_credentials';return result;
 }
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000||
    !['both','qwen','gemma'].includes(only)||typeof structured!=='boolean'||!['low','medium'].includes(qwenReasoning)){
  result.code='invalid_options';return result;
 }
 for(const [name,model] of Object.entries(modelIds)){
  if(only!=='both'&&only!==name)continue;
  for(const mode of (structured?['plain','structured']:['plain'])){
   const record={model,mode,...(name==='qwen'?{reasoningEffort:qwenReasoning}:{}),elapsedMs:0,status:'failed'};
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),timeoutMs);
   const started=now();
   result.requests++;
   try{
    const response=await fetcher(
     'https://api.cloudflare.com/client/v4/accounts/'+accountId+'/ai/run/'+model,{
      method:'POST',redirect:'manual',signal:controller.signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(requestBody(name,mode,qwenReasoning))
     });
    record.httpStatus=response.status;
    // Never surface response contents, including provider diagnostics.
    const raw=await response.text();
    if(raw.length>65536){record.code='response_too_large';continue}
    let data;
    try{data=JSON.parse(raw)}catch{record.code='invalid_json_response';continue}
    const code=providerCode(data);
    if(code!==undefined)record.providerCode=code;
    if(!response.ok||data?.success===false){
     record.code=failureCode(response.status,code);continue;
    }
    if(!outputPresent(data)){record.code='empty_or_unrecognized_output';continue}
    record.status='passed';record.code='ok';
   }catch(error){
    record.code=controller.signal.aborted?'request_timeout':
     error?.name==='AbortError'?'request_aborted':'network_failure';
   }finally{
    clearTimeout(timer);
    record.elapsedMs=Math.max(0,Math.round(now()-started));
    result.results.push(record);
   }
  }
 }
 result.status=result.results.every(r=>r.status==='passed')?'passed':'failed';
 return result;
}
export function parseCLI(args){
 let only='both',structured=false,timeoutMs=defaultTimeoutMs,qwenReasoning='low';
 for(const argument of args){
  if(argument==='--structured')structured=true;
  else if(argument.startsWith('--only='))only=argument.slice(7);
  else if(argument.startsWith('--timeout-ms='))timeoutMs=Number(argument.slice(13));
  else if(argument.startsWith('--qwen-reasoning='))qwenReasoning=argument.split('=')[1];
  else throw Error('Unsupported option');
 }
 if(!['both','qwen','gemma'].includes(only)||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>60000||!['low','medium'].includes(qwenReasoning))
  throw Error('Invalid options');
 return {only,structured,timeoutMs,qwenReasoning};
}
export async function main(args=process.argv.slice(2),env=process.env,{write=console.log,fetcher=fetch}={}){
 let result;
 try{
  result=await probeWorkersRest({
   accountId:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,
   fetcher,...parseCLI(args)
  });
 }catch{
  result={version:1,status:'not_run',code:'invalid_options',requests:0,results:[]};
 }
 write(JSON.stringify(result,null,2));
 return result.status==='passed'?0:1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().then(code=>{process.exitCode=code}).catch(()=>{
  console.log(JSON.stringify({status:'failed',code:'probe_failed',requests:0,results:[]}));
  process.exitCode=1;
 });
}
