import {clinicalWorkflow} from './study-intent.js';
import {sensitive,privacyNotice} from './advisory.js';
import {evidencePacket} from './evidence-packet.js';
import {normalizeReadingRole} from './reading-profiles.js';
import {getAccessToken} from './account-client.js';
import {researchTimeouts,selectedResearchTimeouts} from './openbiollm-research.js';
import {abortable} from './request-deadline.js';
import {llamaPilotModel,llamaPilotTimeoutMs,clinicianLlamaKey,clinicianLlamaTiming} from './llama-pilot.js';
function browserSummary(context,history){
 const summary=[context.answerSummary||'',history.at(-1)?.text||''].filter(Boolean).join(' ').slice(0,850);
 const titles=(context.browserSources||[]).slice(0,5).map(ref=>ref.title).filter(Boolean).join(' | ');
 return [summary,titles].filter(Boolean).join('\n').slice(0,1200);
}
const openBioStageMessages=new Map([
 ['prompt_packet','the evidence packet could not fit the Space prompt'],
 ['gradio_ticket','the Space returned an invalid queue ticket'],
 ['gradio_stream','the Space returned an incomplete or invalid result stream'],
 ['gradio_queue_disconnect','the GPU queue connection closed before generation'],
 ['gradio_result_connection','the connection to the queued result failed'],
 ['gradio_submit_http','the Space could not accept the queued request'],
 ['gradio_result_http','the Space could not return the queued result'],
 ['gradio_job','the Space reported a job error'],
 ['output_json','the model returned unreadable JSON'],
 ['output_validation','the model output failed structured-answer validation']
]);
function describeFallback(detail){
 if(!detail?.primaryModel || !detail.fallbackModel)return '';
 const primary=detail.primaryModel.split('/').pop(), backup=detail.fallbackModel.split('/').pop();
 const action=detail.phase==='support_review'?'source review':'answer generation';
 const http={401:'access was rejected',402:'provider credits were unavailable',403:'access was denied',404:'model was unavailable',410:'model was retired',429:'provider rate or usage limit was reached'};
 const reason=detail.reason==='timeout'?'request timed out':detail.reason==='network_error'?'connection failed':
  detail.reason==='provider_output_invalid'?(openBioStageMessages.get(detail.failureStage)||'the response format was invalid'):detail.reason==='provider_output_truncated'?'the response was incomplete':
  detail.reason==='provider_model_mismatch'?'the provider returned another model':
  detail.reason==='primary_unconfigured'?'binding or credentials unavailable':
  (http[detail.httpStatus]||openBioStageMessages.get(detail.failureStage)||'provider unavailable')+(Number.isInteger(detail.httpStatus)?' (HTTP '+detail.httpStatus+')':'');
 if(detail.provider==='huggingface'&&detail.inferenceProvider==='deepinfra')
  return primary+' — '+reason+'. Retried '+backup+' via Hugging Face (DeepInfra) for '+action+'.';
 return primary+' — '+reason+'. Switched to '+backup+' for '+action+'.';
}
export async function requestSynthesis(context,question,{mode='search',buddyModel,deck=0,history=[],signal,fetcher=fetch,tokenProvider=getAccessToken}={}){
 const controller=new AbortController(),abort=()=>controller.abort();
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const selected=mode==='chat'?buddyModel:context.browserModel;
 const research=normalizeReadingRole(context.role)==='Medical professional'&&context.researchModel&&((!selected&&!clinicalWorkflow({...context,question,mode}))||selected===context.researchModel);
 const researchTiming=selected?selectedResearchTimeouts:researchTimeouts;
 const timer=setTimeout(abort,mode==='chat'&&!context.attachments?.length&&selected===clinicianLlamaKey?clinicianLlamaTiming.client:selected===llamaPilotModel?llamaPilotTimeoutMs+15000:research?researchTiming.client:mode==='chat'&&!context.attachments?.length?35000:150000);
 try{
  // Retrieval remains available even if the model is temporarily unconfigured.
  const token=await abortable(Promise.resolve().then(tokenProvider),controller.signal);if(!token)return {status:'unavailable',message:'Sign in to use AI synthesis. Source excerpts are available below.'};
  if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
  if(sensitive([question,context.topic,context.query,context.clinicalContext,context.attachments?.map(file=>file.pages),browserSummary(context,history),history.map(t=>t.question||t)]))return {status:'blocked',answer:{text:privacyNotice,safety:true},decks:[]};
  const response=await abortable(fetcher('/api/ai/answer',{method:'POST',redirect:'error',signal:controller.signal,cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({topic:context.topic||'Research question',question,searchQuery:research?question:context.query||context.topic,role:normalizeReadingRole(context.role),mode,deck,history:research?[]:history.slice(-4).map(t=>typeof t==='string'?t:t.question),...(mode==='chat'&&context.attachments?.length?{attachments:context.attachments}:{}),...(mode==='chat'&&normalizeReadingRole(context.role)==='Medical professional'&&!research&&context.clinicalContext?{clinicalContext:context.clinicalContext}:{}),...(mode==='chat'?{buddyModel,browserContext:research?'':browserSummary(context,history)}:context.browserModel?{browserModel:context.browserModel}:{})})}),controller.signal);
  const data=await abortable(response.json(),controller.signal);
  if(data.status==='clarification'&&data.clarification)return data;
  if(['blocked','platform'].includes(data.status)&&data.answer)return {...data,decks:[]};
  const failedModel=data.modelFailure?.model;
  const failureText=data.message||data.error;
  const modelNotice=typeof failedModel==='string' && failureText
   ? failedModel.split('/').pop()+' — '+failureText : failureText;
  const retryable=['provider_busy','rate_limited','evidence_unavailable'].includes(data.code);
  const delay=Number.isFinite(data.retryAfterSeconds)&&data.retryAfterSeconds>=0&&data.retryAfterSeconds<=604800?data.retryAfterSeconds:null;
  const retry=retryable?{retryAt:delay===null?null:Date.now()+delay*1000}:{};
  if(!response.ok||data.status==='unavailable'){
   const packet=evidencePacket(data.retrieval?.evidencePacket);
   return {status:'unavailable',message:modelNotice||'AI synthesis could not finish. Source excerpts are shown below.',code:data.code,...retry,...(packet?{retrieval:{evidencePacket:packet}}:{})};
  }
  if(!['generated','sourced'].includes(data.status)||!data.answer||typeof data.answer!=='object'||Array.isArray(data.answer))throw Error('Invalid AI response');
  // Full reports have a version-independent shape. Browser and focused chat
  // replies never inherit cards from an older server.
  const decks=data.decks;
  const fullReport=mode==='chat' && deck===0 && !context.attachments?.length &&
    Array.isArray(decks) && decks.length===6 && decks.every((entry,i)=>
      entry?.deck===i+1 && typeof entry.title==='string' && entry.title.trim() && Array.isArray(entry.blocks));
  const routingNotice=[data.modelFallback,data.reviewFallback].map(describeFallback).filter(Boolean).join(' ');
  const answer={...data.answer};
  if(routingNotice)answer.routingNotice=routingNotice;
  if(data.researchOnly){
   answer.researchNotice='Research use only · Clinical validation pending.';
   if(data.draftModel&&!answer.generation)answer.researchNotice+=' Draft by '+data.draftModel+'. Showing source evidence only.';
   if(data.reviewModel)answer.researchNotice+=' Support review: '+data.reviewModel+'.';
  }
  if(data.status==='sourced' && modelNotice)answer.modelNotice=modelNotice;
  return {...data,...(data.status==='sourced' && modelNotice?{message:modelNotice}:{}),answer,decks:fullReport?decks:[],...retry};
 }catch(error){
  if(signal?.aborted)throw error;
  return {status:'unavailable',message:research&&controller.signal.aborted?'The clinician research request timed out. You can retry this question.':'AI synthesis could not finish. Source excerpts are shown below.'};
 }
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}
export const synthesisKey=c=>JSON.stringify([c?.topic,c?.role,c?.query,...(c?.browserModel?[{browserModel:c.browserModel}]:[]),...(c?.attachmentVersion?[c.attachmentVersion]:[])]);

export async function requestLiteratureEvidence(context,{signal,tokenProvider=getAccessToken,fetcher=fetch}={}){
 if(context.responseMode!=='medical'||context.attachments?.length||!context.query?.trim())
  throw new Error('Choose a medical research question to retrieve its evidence.');
 const deadline=AbortSignal.timeout(90000);
 const bounded=signal?AbortSignal.any([signal,deadline]):deadline;
 const token=await abortable(Promise.resolve().then(tokenProvider),bounded);
 if(!token)throw new Error('Sign in to retrieve the literature evidence.');
 bounded.throwIfAborted();
 if(sensitive([context.topic,context.query]))throw Error(privacyNotice);
 const res=await fetcher('/api/ai/evidence',{method:'POST',cache:'no-store',redirect:'error',signal:bounded,
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({topic:context.topic,question:context.query,role:normalizeReadingRole(context.role),mode:'search',deck:0})});
 const data=await res.json();
 if(!res.ok)throw new Error(res.status===401?'Sign in to retrieve the literature evidence.':data.error||'The evidence service could not complete this request.');
 const packet=evidencePacket(data);
 if(!packet)throw new Error('The evidence service returned an incomplete packet.');
 return packet;
}
