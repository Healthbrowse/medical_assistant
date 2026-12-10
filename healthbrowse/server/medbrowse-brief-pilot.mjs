import {isStagingWorkspace} from './staging-schema.mjs';
import {isModelDisabled} from './model-policy.mjs';
import {publicResearchInput} from '../dist/openbiollm-research.js';
import {CompletionError,readDeepSeekResult} from './deepseek-client.mjs';

// Historical MedBrowse brief models, pinned to independently served snapshots.
// Opt-in only: no Manus credentials, shared keys, UI/model-picker changes or production routing.
export const medbrowseHaikuModel='claude-haiku-4-5-20251001';
export const medbrowseMiniModel='gpt-5-mini-2025-08-07';
const haikuProtocol='medbrowse-haiku-cited-v1',miniProtocol='medbrowse-mini-cited-v1';
export const isMedbrowseBriefProtocol=protocol=>[haikuProtocol,miniProtocol].includes(protocol);
const key=value=>typeof value==='string'?value.trim():'';
export function medbrowseBriefEnabled(env){
 return isStagingWorkspace(env)&&env.MEDBROWSE_BRIEF_PILOT==='on'&&
  !!key(env.MEDBROWSE_ANTHROPIC_API_KEY)&&!isModelDisabled(env,medbrowseHaikuModel);
}

export function prepareMedbrowseBrief(env,input,index,prepared){
 if(!medbrowseBriefEnabled(env)||input.role!=='General reader'||
    !['search','chat'].includes(input.mode)||input.deck!==0||
    input.browserModel!==undefined||input.buddyModel!==undefined||
    input.attachments!==undefined||input.history?.length||input.browserContext||
    input.clinicalContext||prepared.briefGeneral||
    prepared.evidence.documentMode||prepared.evidence.symptomPilot||
    prepared.evidence.dailyPressure||prepared.overviewDecks?.length||prepared.deckEvidence?.length)return null;
 // Never send free-text case histories, attachments, account data or contextual
 // follow-ups to this provider. Rebuild public questions from the catalog.
 const safe=publicResearchInput(input,index);
 if(!safe)return null;
 const sources=prepared.evidence.sources.slice(0,6);
 if(!sources.length)return null;
 const maxClaims=Math.min(4,prepared.schema.properties.answer.maxItems||4);
 const claim={type:'object',properties:{
  text:{type:'string'},sources:{type:'array',items:{type:'string',enum:sources.map(s=>s.id)}}
 },required:['text','sources'],additionalProperties:false};
 const schema={type:'object',properties:{answer:{type:'array',items:claim}},required:['answer'],additionalProperties:false};
 const messages=[{role:'system',content:prepared.messages[0].content+
  '\nMedBrowse direct brief only: write up to '+maxClaims+' concise complete sentences, each at most 320 characters, one independently supported medical point per sentence. Lead with the answer, then add only requested and directly supported details. Use natural plain language and explain essential terms briefly. Answer supported parts even if another part has no evidence; do not invent an answer for a missing part. Use one to three distinct supplied source IDs per sentence. No Markdown, glossary field, deck claims, or new facts. The existing HealthBrowse source and safety checks remain mandatory.'},
  {role:'user',content:JSON.stringify({question:safe.question,topic:safe.topic,
   evidence:sources.map(({id,text,heading,date,scopeTerms,sourceType,abstractOnly,summary})=>({id,text,heading,date,scopeTerms,sourceType,abstractOnly,summary}))})}];
 const primary={model:medbrowseHaikuModel,key:key(env.MEDBROWSE_ANTHROPIC_API_KEY),protocol:haikuProtocol};
 const backup=key(env.MEDBROWSE_OPENAI_API_KEY)&&!isModelDisabled(env,medbrowseMiniModel)?
  {model:medbrowseMiniModel,key:key(env.MEDBROWSE_OPENAI_API_KEY),protocol:miniProtocol}:null;
 return {primary,backup,sources,messages,schema,maxClaims,maxTokens:900};
}

// Each credential is bound to a fixed official provider endpoint. No redirect,
// custom URL, key reuse, patient record, or provider body is logged.
export function requestMedbrowseBrief(config,messages,signal,maxTokens,schema,fetcher=fetch){
 const haiku=config.protocol===haikuProtocol&&config.model===medbrowseHaikuModel;
 const mini=config.protocol===miniProtocol&&config.model===medbrowseMiniModel;
 if(!haiku&&!mini)throw new CompletionError('provider_model_mismatch');
 const headers={'Content-Type':'application/json',...(haiku?
  {'x-api-key':config.key,'anthropic-version':'2023-06-01'}:{Authorization:'Bearer '+config.key})};
 const payload=haiku?{model:config.model,max_tokens:maxTokens,system:messages[0].content,
  messages:messages.slice(1),output_config:{format:{type:'json_schema',schema}}}:
  {model:config.model,messages,max_completion_tokens:maxTokens,reasoning_effort:'minimal',stream:false,
   response_format:{type:'json_schema',json_schema:{name:'medbrowse_brief',strict:true,schema}}};
 return fetcher(haiku?'https://api.anthropic.com/v1/messages':'https://api.openai.com/v1/chat/completions',
  {method:'POST',headers,body:JSON.stringify(payload),signal,redirect:'manual'});
}

export function decodeMedbrowseBrief(config,data,schema){
 // Unlike some hosted routes, the pilot requires the exact reported model ID.
 if(data?.model!==config.model)throw new CompletionError('provider_model_mismatch');
 if(config.protocol===haikuProtocol){
  if(data.stop_reason==='refusal')throw new CompletionError('provider_refusal');
  if(data.stop_reason==='max_tokens')throw new CompletionError('provider_output_truncated');
  if(data.stop_reason!=='end_turn'||data.content?.length!==1||data.content[0]?.type!=='text')
   throw new CompletionError('provider_output_unexpected');
  data={model:data.model,choices:[{finish_reason:'stop',message:{content:data.content[0].text}}]};
 }
 const value=readDeepSeekResult(data,config.model,schema);
 if(value.answer.length>4||value.answer.some(c=>c.text.length>320||!c.sources.length||
    c.sources.length>3||new Set(c.sources).size!==c.sources.length))
  throw new CompletionError('provider_output_invalid');
 return value;
}
