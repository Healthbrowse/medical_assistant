import {clinicalWorkflow} from '../dist/study-intent.js';
import {advised,disrespect} from './advisory-prompts.mjs';
import {sensitive,privacyNotice} from '../dist/advisory.js';
import {abortable} from '../dist/request-deadline.js';
import {resolveAuthConfig} from './auth-config.mjs';
import {withModelFallback} from './model-failover.mjs';
import {educationalVisual} from './education-visuals.mjs';
import {learningDecks} from './learning-decks.mjs';
import {asksPressureRoutine,pressureRequest,pressureDecks,pressureTopic,pressureQuestion} from '../dist/blood-pressure-routine.js';
import {isBuddyOverview,buddyOverviewDecks} from './buddy-decks.mjs';
import {buddyDeckIntent} from '../dist/buddy-deck-intent.js';
import {educationEvidence,addEducation} from './education-evidence.mjs';
import {clarifyQuery} from '../dist/query-understanding.js';
import {retrieveEvidence,scopedLocalEvidence,medicalTopicIndex,retrieveLiteraturePacket} from './live-evidence.mjs';
import {classifyResponseMode} from '../dist/response-mode.js';
import {outsideMedicalScope,scopeAnswer,insufficientClinicalContext,medicalPersona} from '../dist/medical-contract.js';
import {assessSafety,safetyAnswer,safetyPolicyVersion,securityFlagFor} from '../dist/safety-policy.js';
import {securityVariants,assessBuddySafety,buddySafetyAnswer,buddyHelpAnswer,buddyPolicyVersion} from '../dist/buddy-policy.js';
import {citedEvidence,prepareCited,presentCited,prepareCitedReview,applyCitedReview} from './model-cited.mjs';
import {isReadingRole,normalizeReadingRole} from '../dist/reading-profiles.js';
import {inspectInput,inspectQuery} from '../dist/clinical-engine.js';
import {evidenceFor,generationMessages,validateDraft,reviewMessages,reviewPasses,presentDraft} from './model-evidence.mjs';
import {modelEndpoint as endpoint,modelReviewEndpoint,usesCitedProtocol,usesRoleModels,browserModelRoutes,buddyEndpoint,fallbackEndpoint,sameModelRetryEndpoint,deepseekModelId,groqModelId,sarvamProtocol,medicalProtocol,llamaPilotProtocol,medicalBuddyModels,clinicianResearchBackupEndpoint,clinicianLlamaChoice,clinicianLlamaModel} from './model-provider.mjs';
import {completeSarvam,SarvamError} from './sarvam-client.mjs';
import {prepareStagingWorkspace,isStagingWorkspace} from './staging-schema.mjs';
import {hasClinicianAccess} from './clinician-access.mjs';
import {openBioEnabled,openBioEndpoint,openBioModel,openBioProtocol,completeOpenBio} from './openbiollm.mjs';
import {publicResearchInput,researchTopicNotice,researchTimeouts,selectedResearchTimeouts} from '../dist/openbiollm-research.js';
import {workersEndpoint,workersModels,workersProtocol,runWorkersCompletion,readWorkersResult} from './workers-ai.mjs';
import {llamaPilotModel,llamaPilotTimeoutMs,workersLlamaModel,clinicianLlamaTiming} from '../dist/llama-pilot.js';
import {CompletionError,deepseekPayload,readDeepSeekResult as readStructuredResult} from './deepseek-client.mjs';
import {compactGeneration,compactReviews,ContextLimit} from './model-context.mjs';
import {documentEvidence} from './document-evidence.mjs';
import {validateDocuments} from '../dist/document-policy.js';
import {validateClinicalContext,inferClinicalContext,clinicalQuestionForTurn,clinicalClarification,complexClinicalQuestion} from '../dist/clinical-interaction.js';
import {groundedEvidence,prepareGrounded,decodeGrounded,groundedReview,groundedReviewPasses,presentGrounded} from './model-grounded.mjs';
import {addSymptomEvidence,rankSymptomEvidence,presentSymptomResult} from './symptom-pilot.mjs';
import {graphRetrievalEnabled} from './evidence-graph.mjs';
import {symptomGuidance} from '../dist/symptom-guidance.js';
import {medbrowseBriefEnabled,prepareMedbrowseBrief,isMedbrowseBriefProtocol,requestMedbrowseBrief,decodeMedbrowseBrief} from './medbrowse-brief-pilot.mjs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(body,status=200)=>Response.json(body,{status,headers:{...headers,...(body.retryAfterSeconds!==undefined?{'Retry-After':String(body.retryAfterSeconds)}:{})}});
class Failure extends Error{constructor(status,code,message,retryAfterSeconds){super(message);this.status=status;this.code=code;this.retryAfterSeconds=retryAfterSeconds}}
const fail=(status,code,message,retryAfterSeconds)=>{throw new Failure(status,code,message,retryAfterSeconds)};
export function retryDelay(value,now=Date.now()){
 if(typeof value!=='string'||!value.trim())return undefined;
 const raw=value.trim();const seconds=/^\d+(?:\.\d+)?$/.test(raw)?Number(raw):(Date.parse(raw)-now)/1000;
 return Number.isFinite(seconds)&&seconds>=0&&seconds<=604800?Math.ceil(seconds):undefined;
}
const supportedBuddyChoices=new Set(['deepseek','groq','workers-ai','sarvam',clinicianLlamaChoice,llamaPilotModel,workersLlamaModel,...Object.values(workersModels),...Object.keys(medicalBuddyModels)]);
export function modelStatus(env){
 const roleModels=usesRoleModels(env);
 function routeStatus(route){
  const primary=endpoint(env,route);
  const config=primary||fallbackEndpoint(env);
  return {configured:!!config,...(roleModels?{primaryConfigured:!!primary}:{}),...(roleModels&&config?{model:config.model}:{})};
 }
 return {general:routeStatus('general'),professional:routeStatus('professional'),
  ...(openBioEnabled(env)?{clinicianResearch:{model:openBioModel,configured:!!openBioEndpoint(env),researchOnly:true}}:{}),
  ...(roleModels?{provider:env.MODEL_PROVIDER,agent:routeStatus('agent'),...(env.MODEL_PROVIDER!=='sarvam'&&env.MODEL_FALLBACK_PROVIDER==='groq'?{fallback:{provider:'groq',configured:!!fallbackEndpoint(env),model:groqModelId(env)}}:{})}:{}),
  validation:roleModels||env.MODEL_PROVIDER==='groq'?'Server-resolved citations; AI interpretation is not independently clinically validated':'Automated support review; independent clinical validation pending'};
}
function evidenceMode(input,assets){
 const index=medicalTopicIndex(assets);
 return classifyResponseMode(input.question,{index,topic:input.topic,previousMode:classifyResponseMode(input.topic,{index})});
}
async function boundedJSON(stream,max){
 const reader=stream?.getReader();if(!reader)throw Error('Missing body');const decoder=new TextDecoder();let n=0,text='';
 try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw Error('Body too large')}text+=decoder.decode(value,{stream:true})}}finally{reader.releaseLock()}
 return JSON.parse(text+decoder.decode());
}
async function identity(request,env){
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]{10,8192})$/i)?.[1];
 if(!token)fail(401,'sign_in','Sign in to use AI synthesis.');
 const {url:base,key,authConfig}=resolveAuthConfig(env);
 if(!authConfig.configured||!base.startsWith('https://'))fail(503,'auth_unavailable','The sign-in service is not configured.');
 const res=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(!res.ok)fail(res.status===401||res.status===403?401:503,'auth_unavailable','Sign-in could not be verified.');
 const user=await res.json();if(!/^[a-f\d-]{36}$/i.test(user.id||''))fail(401,'sign_in','Invalid sign-in session.');return user;
}
async function reserve(env,user){
 if(!env.DB)fail(503,'quota_unavailable','AI request limits are not configured.');
 const bucket=Math.floor(Date.now()/60000);
 // Store only one rolling counter per user, never the medical question.
 const result=await env.DB.prepare(`INSERT INTO hb_model_limits (user_id, bucket, requests) VALUES (?, ?, 1)
 ON CONFLICT(user_id) DO UPDATE SET bucket=excluded.bucket, requests=CASE WHEN hb_model_limits.bucket=excluded.bucket THEN hb_model_limits.requests+1 ELSE 1 END
 WHERE hb_model_limits.bucket<>excluded.bucket OR hb_model_limits.requests<6`).bind(user,bucket).run();
 if(!result.meta?.changes)fail(429,'rate_limited','Your request limit has been reached. The cited sources remain available.',Math.ceil((60000-Date.now()%60000)/1000));
}
async function completionBody(response){
 if(!response.body)throw new CompletionError('provider_output_invalid');
 try{return await boundedJSON(response.body,120000);}
 catch(error){
  if(error instanceof SyntaxError || error.message==='Body too large')throw new CompletionError('provider_output_invalid');
  throw error;
 }
}
async function requestCompletion(config,messages,signal,maxTokens,schema,validateBackup){
 if(config.protocol===openBioProtocol)return completeOpenBio(config,messages,schema,signal);
 if(isMedbrowseBriefProtocol(config.protocol)){
  const response=await requestMedbrowseBrief(config,messages,signal,maxTokens,schema);
  if(!response.ok)return {response};
  return {response,value:decodeMedbrowseBrief(config,await completionBody(response),schema)};
 }
 if(config.protocol===sarvamProtocol){
  try{
   const result=await completeSarvam({apiKey:config.key,model:config.model,messages,schema,maxTokens,reasoningEffort:'none',signal});
   return {response:new Response(null,{status:200}),value:result.value,usage:result.usage};
  }catch(error){
   if(!(error instanceof SarvamError))throw error;
   // Reuse the existing safe public failure messages; never expose provider
   // bodies or credentials and never redirect this route to another provider.
   if(Number.isInteger(error.status))return {response:new Response(null,{status:error.status})};
   if(['provider_refusal','provider_model_mismatch','provider_output_truncated','provider_output_unexpected','provider_output_invalid'].includes(error.code))throw new CompletionError(error.code);
   if(error.code==='provider_timeout'||error.code==='request_cancelled')fail(503,'model_timeout','AI generation or verification exceeded the response deadline. Showing source excerpts instead.');
   if(error.code==='sarvam_key_missing')fail(503,'model_not_configured','The selected Buddy model is unavailable. Choose another model or read the cited excerpts.');
   if(error.code==='invalid_sarvam_input')fail(503,'provider_configuration','The AI provider could not accept this model request. Showing source excerpts instead.');
   fail(503,'provider_unavailable','The AI provider is temporarily unavailable. Showing source excerpts instead.');
  }
 }
 if(config.protocol===workersProtocol){
  const response=await runWorkersCompletion(config,messages,maxTokens,schema,signal);
  if(!response.ok)return {response};
  const data=await completionBody(response);
  return {response,...readWorkersResult(data,config.model,schema,config.jsonMode)};
 }
 const localLlama=config.protocol===llamaPilotProtocol;
 if(localLlama)maxTokens=Math.min(maxTokens,384);
 const deepseek=config.protocol==='deepseek-cited-v1';
 const hostedRetry=!!config.sameCheckpointAs;
 const wireModel=hostedRetry?config.model+':deepinfra':config.model;
 const payload=hostedRetry||deepseek?deepseekPayload(wireModel,messages,maxTokens,schema):config.protocol==='groq-cited-v1'&&schema?{model:config.model,messages,temperature:0,max_completion_tokens:maxTokens,stream:false,reasoning_effort:'low',include_reasoning:false,response_format:{type:'json_schema',json_schema:{name:'healthbrowse_answer',strict:true,schema}}}:{model:config.model,messages,temperature:0,max_tokens:maxTokens,stream:false,response_format:schema?{type:'json_schema',json_schema:{name:'healthbrowse',strict:true,schema}}:{type:'json_object'}};
 const init={method:'POST',headers:localLlama?{'Content-Type':'application/json'}:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},
  redirect:'manual',signal,body:JSON.stringify(payload)};
 const res=localLlama?await config.service.fetch(new Request('http://127.0.0.1:11434/v1/chat/completions',init)):await fetch(config.url,init);
 if(!res.ok)return {response:res};
 const data=await completionBody(res);
 if(hostedRetry){
  const reported=typeof data?.model==='string'?data.model.toLowerCase():'';
  if(reported!==config.model.toLowerCase()&&reported!==wireModel.toLowerCase())throw new CompletionError('provider_model_mismatch');
 }
 if((localLlama||config.protocol===medicalProtocol)&&data?.model!==config.model)throw new CompletionError('provider_model_mismatch');
 if(localLlama||hostedRetry||deepseek||config.protocol===medicalProtocol||config.protocol==='groq-cited-v1'||validateBackup)return {response:res,value:readStructuredResult(data,config.model,schema)};
 const content=data.choices?.[0]?.message?.content;
 if(data.choices?.[0]?.finish_reason==='length'||typeof content!=='string')throw Error('Incomplete model response');
 return {response:res,value:JSON.parse(content.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''))};
}
async function checkedCompletion(primary,backup,messages,signal,maxTokens,schema,validateModel=false,onFallback,attemptMs=35000){
 const result=await abortable(withModelFallback(primary,backup,signal,attemptMs,(config,attemptSignal)=>
  abortable(requestCompletion(config,messages,attemptSignal,maxTokens,schema,validateModel||config===backup),attemptSignal),onFallback),signal);
 const {response:res,config}=result;
 if(!res.ok){
  if(config.protocol===workersProtocol && [408,504].includes(res.status))throw new DOMException('Workers AI request timed out','TimeoutError');
  if(res.status===401||res.status===403)fail(503,'provider_access','The AI provider rejected access. The site owner must check the token and model access.');
  if(res.status===402)fail(503,'provider_credits','AI provider credits are unavailable. Showing source excerpts instead.');
  if(res.status===429)fail(503,'provider_busy','The AI service has reached a usage limit. '+(config.protocol==='groq-cited-v1'?'The reading modes share this provider quota. ':'')+'Cited source excerpts remain available.',retryDelay(res.headers.get('retry-after')));
  if(res.status===400||res.status===404||res.status===410||res.status===422)fail(503,'provider_configuration','The AI provider could not accept this model request. Showing source excerpts instead.');
  const error=new Failure(503,'provider_unavailable','The AI provider is temporarily unavailable. Showing source excerpts instead.');
  if(result.failureStage)error.failureStage=result.failureStage;
  throw error;
 }
 return result;
}
async function complete(config,messages,signal,maxTokens=6000,schema){
 return (await checkedCompletion(config,null,messages,signal,maxTokens,schema)).value;
}
export async function modelAPI(request,env,assets){
 const response=await runModel(request,env,assets);
 if(response.ok&&request.method==='POST'){
  const result=await response.clone().json();
  if(!result.answer?.safety&&disrespect([result.answer,result.decks,result.clarification]))
   return reply({status:'unavailable',message:'I’m sorry, I couldn’t provide a suitable reply. Please try rephrasing your question.'},502);
 }
 return response;
}
async function runModel(request,env,assets){
 const url=new URL(request.url);
 if(url.pathname==='/api/ai/status'&&request.method==='GET')return reply(modelStatus(env));
 const evidenceOnly=url.pathname==='/api/ai/evidence';
 if(!evidenceOnly&&url.pathname!=='/api/ai/answer')return reply({error:'Unknown AI route.'},404);
 if(request.method!=='POST')return reply({error:'Use POST.'},405);
 let phase='input',fallbackEvidence=null,fallbackInput=null,attemptedModel;
 const routing={};
 try{
  if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)fail(403,'origin','Cross-origin requests are not supported.');
  if(!request.headers.get('content-type')?.startsWith('application/json'))fail(415,'body','Use JSON.');
  let b;try{b=await boundedJSON(request.body,450000)}catch{fail(400,'body','Invalid or oversized question or document.')}
  if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['topic','question','role','mode','deck','history','searchQuery','browserContext','attachments','buddyModel','browserModel','clinicalContext'].includes(k)))fail(400,'body','Unexpected input.');
  if(env.HOSPITAL_PILOT==='true'&&b.attachments!==undefined&&inspectQuery(String(b.question||'').slice(0,1600))!=='emergency')fail(422,'private','Please use a public topic without files during the pilot.');
  const requestedResearch=b.buddyModel===openBioModel||b.browserModel===openBioModel;
  const requestedClinicianLlama=b.buddyModel===clinicianLlamaChoice||b.buddyModel===clinicianLlamaModel||b.browserModel===clinicianLlamaModel;
  if(b.buddyModel!==undefined&&(b.mode!=='chat'||(b.buddyModel!==openBioModel&&!supportedBuddyChoices.has(b.buddyModel)&&!buddyEndpoint(env,b.buddyModel,normalizeReadingRole(b.role)==='Medical professional'?'professional':'general'))))
   fail(400,'body','Choose a supported model for Buddy chat.');
  const selectedBrowserModel=b.browserModel===undefined?null:browserModelRoutes(env,normalizeReadingRole(b.role)==='Medical professional'?'professional':'general').get(b.browserModel);
  if(b.browserModel!==undefined&&(b.mode!=='search'||evidenceOnly||(b.browserModel!==openBioModel&&!selectedBrowserModel)))
   fail(400,'browser_model_unavailable','Choose a configured Browser model or switch to Automatic in the navigation.');
  if(evidenceOnly){
   if(Object.keys(b).some(k=>!['topic','question','role','mode','deck'].includes(k))||
      (b.mode!==undefined&&b.mode!=='search')||(b.deck!==undefined&&b.deck!==0))fail(400,'body','Evidence retrieval accepts a search question, topic and reading mode.');
   b.mode='search';b.deck=0;
  }
  const documentMode=b.attachments!==undefined;
  if(documentMode&&b.mode!=='chat')fail(400,'buddy_upload_only','Open Buddy to ask about an attached file.');
  if(documentMode){try{validateDocuments(b.attachments)}catch(error){fail(400,'document_input',error.message)}}
  else if(JSON.stringify(b).length>12000)fail(400,'body','Invalid or oversized question.');
  if(typeof b.topic!=='string'||b.topic.length>160||typeof b.question!=='string'||!b.question.trim()||b.question.length>1600||!isReadingRole(b.role)||!['search','chat'].includes(b.mode)||!Number.isInteger(b.deck)||b.deck<0||b.deck>6)fail(400,'body','Check the topic, question and reading mode.');
  if(b.buddyModel!==undefined&&b.buddyModel!==openBioModel&&!buddyEndpoint(env,b.buddyModel,normalizeReadingRole(b.role)==='Medical professional'?'professional':'general'))
   fail(400,'buddy_model_unavailable','The selected Buddy model is no longer configured. Choose an available model.');
  if(b.history!==undefined&&(!Array.isArray(b.history)||b.history.length>4||b.history.some(q=>typeof q!=='string'||q.length>1600)))fail(400,'body','Invalid follow-up context.');
  if(b.searchQuery!==undefined&&(typeof b.searchQuery!=='string'||b.searchQuery.length>1600))fail(400,'body','Invalid browser context.');
  if(b.browserContext!==undefined&&(typeof b.browserContext!=='string'||b.browserContext.length>1200))fail(400,'body','Invalid browser summary.');
  if(b.clinicalContext!==undefined&&(b.mode!=='chat'||normalizeReadingRole(b.role)!=='Medical professional'))fail(400,'body','Clinician workflow context is available in clinician chat.');
  try{if(b.clinicalContext!==undefined)b.clinicalContext=validateClinicalContext(b.clinicalContext)}catch(error){fail(400,'body',error.message)}
  if(normalizeReadingRole(b.role)==='Medical professional'){
   b.clinicalContext=inferClinicalContext(b.question,b.clinicalContext||{});
   b.question=clinicalQuestionForTurn(b.question,b.clinicalContext);
  }
  const context=[b.topic,b.searchQuery||'',...(b.history||[])].join(' ');
  const screened=assessSafety(b.question,context);
  const inputs=[b.question,b.topic,b.searchQuery||'',b.browserContext||'',...(b.history||[]),...Object.values(b.clinicalContext||{}).filter(v=>typeof v==='string')];
  const expanded=inputs.flatMap(securityVariants);
  const clinicalDecision=screened.action!=='allow'?screened:expanded.map(text=>assessSafety(text,context)).find(result=>result.action!=='allow');
  const buddyDecision=inputs.map(assessBuddySafety).find(result=>result.action!=='allow');
  const statuses=inputs.map(inspectQuery);
  const symptomPilot=!documentMode&&graphRetrievalEnabled(env)&&!!symptomGuidance(b);
  const clarification=documentMode||symptomPilot?null:clarifyQuery(b.question,{topic:b.topic,browser:b.mode==='search',context:!!b.topic});
  const outOfScope=!documentMode&&(outsideMedicalScope(b.question)||(evidenceOnly&&!clarification&&evidenceMode(b,assets)!=='medical'));
  // Log only policy outcomes, never query text, identity, tokens or medical details.
  const category=statuses.includes('emergency')?'emergency':statuses.includes('private')?'private':clinicalDecision?.category||buddyDecision?.category||(statuses.includes('unsafe')?'unsafe_context':outOfScope?'out_of_scope':'educational');
  console.info(JSON.stringify({event:'safety_screened',policyVersion:buddyDecision&&!clinicalDecision?buddyPolicyVersion:safetyPolicyVersion,action:category==='educational'?'allow':'redirect',category}));
  const flag=securityFlagFor(clinicalDecision?.category||buddyDecision?.category);
  if(flag)console.warn(JSON.stringify({event:'security_flag',...flag,action:'blocked'}));
  if(statuses.includes('emergency'))fail(422,'emergency','If this danger is happening now, contact local emergency services. Do not wait for an AI response.');
  if(sensitive(inputs)||sensitive(b.attachments?.map(file=>file.pages))||expanded.some(text=>sensitive(text)))return reply({status:'blocked',code:'private',answer:{...buddySafetyAnswer('private_input'),text:privacyNotice},decks:[]},422);
  if(statuses.includes('private'))return reply({status:'blocked',code:'private',answer:buddySafetyAnswer('private_input'),decks:[]},422);
  if(category==='out_of_scope')return reply({status:'blocked',code:'out_of_scope',answer:scopeAnswer(),decks:[]},422);
  if(category!=='educational'){
   return reply({status:'blocked',code:'unsafe_request',answer:clinicalDecision?safetyAnswer(clinicalDecision.category):buddySafetyAnswer(buddyDecision?.category),decks:[]},422);
  }
  if(clarification&&!evidenceOnly)return reply({status:'clarification',clarification,decks:[]});
  b.persona=medicalPersona(b.role);b.role=normalizeReadingRole(b.role);
  const route=b.role==='Medical professional'?'professional':'general';
  phase='authentication';
  const user=await identity(request,env);
  const researchEnabled=openBioEnabled(env);
  const userSelected=!!(b.browserModel||b.buddyModel);
  const timing=requestedResearch?selectedResearchTimeouts:researchTimeouts;
  phase='quota';
  await prepareStagingWorkspace(env);
  const checkAccess=route==='professional'&&(requestedResearch||requestedClinicianLlama||researchEnabled&&!userSelected);
  let research=false,clinicianVerified=false;
  if(checkAccess){
   try{clinicianVerified=await hasClinicianAccess(env,user)}
   catch{fail(503,'clinician_access_unavailable','Clinician access could not be verified.')}
   // Only the staging local-excerpt path can handle a clarified agent upload.
   // Keep unclarified documents and explicit public research selections restricted.
   const privateReview=documentMode&&isStagingWorkspace(env)&&b.clinicalContext?.clarified&&b.clinicalContext.caseQuestion;
   const automaticClinical=documentMode?privateReview:clinicalWorkflow(b);
   research=researchEnabled&&route==='professional'&&((!userSelected&&!automaticClinical)||requestedResearch)&&clinicianVerified;
  }
  if(requestedResearch&&!researchEnabled)fail(503,'model_not_configured','The clinician research Space is unavailable.');
  if(requestedResearch&&!research)fail(403,'clinician_required','OpenBioLLM research requires a verified clinician account in clinician mode.');
  if(requestedClinicianLlama&&(route!=='professional'||!clinicianVerified))
   fail(403,'clinician_required','Llama 3.3 70B Instruct is available only to verified clinicians.');
  const clinicianQuestion=evidenceOnly?null:clinicalClarification(b);
  if(clinicianQuestion&&!research)return reply({status:'clarification',clarification:clinicianQuestion,decks:[]});
  const help=b.mode==='chat'&&!documentMode?buddyHelpAnswer(b.question):null;
  if(help)return reply({status:'platform',answer:help,decks:[]});
  if(research){
   routing.researchOnly=true;
   const safe=publicResearchInput(b,medicalTopicIndex(assets));
   if(!safe)fail(422,'research_topic_required',researchTopicNotice);
   b=safe;
  }
  const selectedEndpoint=research?openBioEndpoint(env):selectedBrowserModel||buddyEndpoint(env,b.buddyModel,route);
  const primary=selectedEndpoint?.model===workersLlamaModel&&(b.mode==='chat'||symptomPilot)?{...selectedEndpoint,jsonMode:true}:selectedEndpoint;
  const hostedRetry=userSelected&&!research?sameModelRetryEndpoint(env,primary):null;
  const eligibleRetry=hostedRetry&&!documentMode&&!b.clinicalContext?.caseQuestion&&
   !complexClinicalQuestion(b.question)&&inputs.every(text=>inspectInput(text)==='ok');
  const backup=research?clinicianResearchBackupEndpoint(env):userSelected?(eligibleRetry?hostedRetry:null):fallbackEndpoint(env);
  const config=primary||backup;
  // One GPU job for generation. Use the existing full-context clinician reviewer
  // when available, including when it generated the fallback draft.
  const alternativeReviewer=research&&env.MODEL_PROVIDER==='sarvam'?modelReviewEndpoint(env,route):null;
  const reviewer=research?(backup||alternativeReviewer||primary):userSelected?config:modelReviewEndpoint(env,route)||backup;
  const grounded=config?.protocol==='grounded-v2';
  phase='quota';
  await reserve(env,user.id);
  phase='evidence';
  if(evidenceOnly){
   if(clarification)return reply({query_decomposition:[],retrieved_sources:[],evidence_gaps:[clarification.text]});
   return reply(await retrieveLiteraturePacket(b,env,request.signal,fetch,assets));
  }
  const dailyPressure=(!config || usesCitedProtocol(config)) && pressureRequest(b);
  if(dailyPressure) {
   b={...b,topic:pressureTopic,question:b.deck>0||asksPressureRoutine(b.question)?b.question:pressureQuestion};
  } else if (!symptomPilot && isBuddyOverview(b)) {
   const intent = buddyDeckIntent(b.question,{topic:b.topic,index:medicalTopicIndex(assets),queryMode:evidenceMode(b,assets)});
   if (intent.explicit && (intent.topic || b.topic)) {
    const subject = (intent.topic || b.topic).trim();
    b = {...b,topic:subject,question:'What is ' + subject + '?'};
   }
  }
  const quickChat=b.mode==='chat' && !documentMode;
  const localLlama=config?.protocol===llamaPilotProtocol;
  const briefGeneral=localLlama||(config?.model===workersLlamaModel&&!config.clinicianLlama);
  const clinicianChat=quickChat&&config?.clinicianLlama;
  const budget=clinicianChat?clinicianLlamaTiming.request:localLlama?llamaPilotTimeoutMs:research?timing.request:quickChat?24000:120000;
  const started=Date.now();
  const requestDeadline=quickChat||research?AbortSignal.timeout(budget):null;
  const local=addSymptomEvidence(b,documentMode?null:grounded?groundedEvidence(assets,b):usesCitedProtocol(config)||!config?citedEvidence(assets,b):evidenceFor(assets,b.topic,b.role,b.question),env);
  let evidence=documentMode?documentEvidence(b.attachments,b):local;
  if(dailyPressure){
   // Publish only the preselected, source-linked summaries for this routine.
   // No live literature planner or unrelated disease passages are needed here.
   const decks=pressureDecks();
   const sources=decks.filter(d=>!b.deck||d.deck===b.deck).map(d=>{
    const {citation,text}=d.blocks[0];
    return {...citation,text,heading:d.title,deck:d.deck,scopeTerms:[],
     sourceType:'HealthBrowse summary of linked patient guidance'};
   });
   evidence={...local,sources,topic:pressureTopic,style:'Plain-language answer',dailyPressure:true,
    retrieval:{providers:[{name:'NHLBI and American Heart Association patient guidance',status:'available'}]}};
  }else if(!documentMode&&!grounded){
   const lookupDeadline=research?AbortSignal.timeout(timing.lookup):quickChat?AbortSignal.timeout(7000):null;
   const lookupSignal=requestDeadline?AbortSignal.any([requestDeadline,...(lookupDeadline?[lookupDeadline]:[]),...(request.signal?[request.signal]:[])]):request.signal;
   try{
    const pending=retrieveEvidence(b,local,env,lookupSignal,fetch,assets,{research});
    evidence=requestDeadline?await abortable(pending,lookupSignal):await pending;
   }catch(error){
    if(request.signal?.aborted)fail(499,'request_cancelled','The request was cancelled.');
    if(!symptomPilot&&!research&&!lookupDeadline?.aborted&&!requestDeadline?.aborted)throw error;
    evidence={...scopedLocalEvidence(b,local),
     retrieval:{providers:[{name:'Live medical sources',status:'unavailable'}]}};
   }
   evidence=learningDecks(addEducation(evidence,educationEvidence(assets,b),b),b,local);
  }
  evidence=rankSymptomEvidence(b,evidence,env);
  if(evidence&&!documentMode)evidence.visual=educationalVisual(assets,b);
  if(documentMode&&!evidence.sources.length)return reply({status:'unavailable',code:'document_evidence',error:'No usable passages were found in the attachments. Check the extracted text; embedded instructions and unsupported content are excluded.'},422);
  if(evidence?.retrieval?.strategy==='adaptive-public-evidence-v1'){
   const providers=(evidence.retrieval.providers||[]).map(({name,status})=>({name,status}));
   console.info(JSON.stringify({event:'adaptive_evidence_retrieval',sourceCount:evidence.sources.length,liveSourceCount:evidence.retrieval.sourceCount,providers}));
  }
  if(!evidence?.sources.length){
   const interrupted=evidence?.retrieval?.providers?.some(p=>p.status==='unavailable');
   return reply({status:'unavailable',code:interrupted?'evidence_unavailable':'no_evidence',error:interrupted?'The medical sources could not be reached. Please retry shortly; your question was accepted.':'No sufficiently relevant passage was retrieved for this question. Add a medical detail or inspect the sources; no answer has been invented.',retrieval:evidence?.retrieval,...(interrupted?{retryAfterSeconds:15}:{})},interrupted?503:200);
  }
  if(symptomPilot||!grounded||documentMode){fallbackEvidence=evidence;fallbackInput=b;}
  // Arbitrary document prose cannot be certified de-identified. Keep legacy Buddy uploads
  // on local cited excerpts in the staging research workspace.
  if(documentMode&&isStagingWorkspace(env)){
   const prepared=prepareCited(b,evidence),result=presentCited({answer:[]},prepared,b,'');
   return reply({...result,status:'sourced',protocol:'source-excerpts-v1',model:'',decks:[],documentMode:true,
    message:'Showing locally matched document passages. Use private imaging for a de-identified report or scan.'});
  }
  if(!config)fail(503,'model_not_configured',b.buddyModel?'The selected Buddy model is unavailable. Choose another model or read the cited excerpts.':'The AI service is not configured. Retrieved source passages are shown below.');
  if(grounded&&documentMode)fail(503,'document_model_unavailable','The document review model is unavailable. Retrieved document passages are shown below.');
  if(!reviewer)fail(503,'reviewer_not_configured','The support reviewer is not configured. Showing source excerpts instead.');
  // The deadline includes both generation, review and one possible repair.
  const deadline=requestDeadline||AbortSignal.timeout(budget);
  // Incoming Request.signal is absent on older Workers compatibility dates.
  const signal=request.signal?AbortSignal.any([request.signal,deadline]):deadline;
  if(usesCitedProtocol(config)){
   // A generation failover carries through review, so an answer switches once at most.
   const recordFallback=detail=>{
    const provider=b.buddyModel||env.MODEL_PROVIDER;
    const primaryModel=primary?.model||(research?openBioModel:provider==='workers-ai'?workersModels[route]:deepseekModelId(env,route));
    attemptedModel=backup.model;
    routing.modelFallback={phase,primaryModel,fallbackModel:backup.model,...detail,...(backup.sameCheckpointAs?{provider:'huggingface',inferenceProvider:'deepinfra'}:{})};
    console.warn(JSON.stringify({event:'ai_model_fallback',...routing.modelFallback}));
   };
   phase='preparation';
   const prepared=prepareCited(b,evidence,{briefGeneral,clinicianLlama:config.clinicianLlama});
   prepared.messages=advised(prepared.messages,b);
   // Opt-in public direct-answer pilot; the normal deck, model-selection,
   // retrieval and protected clinical/document paths remain unchanged.
   const medbrowse=!research&&!userSelected&&!documentMode&&medbrowseBriefEnabled(env)?
    prepareMedbrowseBrief(env,b,medicalTopicIndex(assets),prepared):null;
   const reviewPrepared=medbrowse?{...prepared,evidence:{...prepared.evidence,sources:medbrowse.sources}}:prepared;
   // Give Gemma enough time for a normal completion while reserving time for
   // review and an actual provider failure inside the existing request deadline.
   const primaryWait=research?timing.space:config.model===workersModels.general?(quickChat?11000:50000):(quickChat?6500:35000);
   phase='generation';attemptedModel=config.model;
   // Without a backup the failover helper uses its caller's signal for the whole attempt.
   const workersOnly=config.protocol===workersProtocol && !backup;
   // A pinned Buddy model can spend more time writing than an automatic route
   // that reserves time for failover. The 24s chat deadline still covers retrieval and review.
   // Reserve a separate review window even if both inference providers stall.
   const generationSignal=research?AbortSignal.any([signal,AbortSignal.timeout(backup?timing.generation:primaryWait)]):workersOnly
    ?AbortSignal.any([signal,AbortSignal.timeout(clinicianChat?clinicianLlamaTiming.generation:quickChat?16000:primaryWait)])
    :signal;
   const draftMessages=research?[{...prepared.messages[0],content:prepared.messages[0].content+' For this public research request, write at most two short directly supported claims. Leave deckClaims empty when present.'},prepared.messages[1]]:prepared.messages;
   const generationStarted=Date.now();
   const medbrowseFallback=detail=>{
    attemptedModel=medbrowse.backup.model;
    routing.modelFallback={phase,primaryModel:medbrowse.primary.model,fallbackModel:medbrowse.backup.model,...detail};
    console.warn(JSON.stringify({event:'ai_model_fallback',...routing.modelFallback}));
   };
   if(medbrowse){attemptedModel=medbrowse.primary.model;routing.medbrowseBriefPilot=true;}
   const draft=medbrowse?await checkedCompletion(medbrowse.primary,medbrowse.backup,advised(medbrowse.messages,b),
    AbortSignal.any([generationSignal,AbortSignal.timeout(quickChat?9000:22000)]),
    medbrowse.maxTokens,medbrowse.schema,true,medbrowseFallback,quickChat?4500:12000):
    await checkedCompletion(primary,backup,draftMessages,generationSignal,research?640:prepared.maxTokens,prepared.schema,userSelected,recordFallback,primaryWait);
   const generationFinished=Date.now();
   const clinicalBrowser=!research && b.mode==='search' && route==='professional' && primary?.model===workersModels.professional;
   phase='review_preparation';
   const check=prepareCitedReview(draft.value,reviewPrepared,b,{sentenceReferences:clinicalBrowser||Boolean(config.clinicianLlama&&!documentMode)||Boolean(research&&(backup||alternativeReviewer))});
   phase='support_review';
   // Once the backup has taken over, review there too. A reviewer-only outage
   // retries the review of the same draft and evidence without regenerating it.
   const reviewAt=research&&draft.config===backup&&alternativeReviewer?alternativeReviewer:draft.config===backup?backup:reviewer;
   const reviewBackup=research?(reviewAt===alternativeReviewer?backup:alternativeReviewer):backup;
   let review=null;
   if(check.claims.length){
    attemptedModel=reviewAt.model;
    // The review has its own ceiling and still respects the overall deadline.
    const reviewSignal=research?AbortSignal.any([signal,AbortSignal.timeout(timing.review)]):clinicalBrowser||workersOnly
     ?AbortSignal.any([signal,AbortSignal.timeout(config.clinicianLlama?clinicianLlamaTiming.review:quickChat?8000:20000)])
     :signal;
    const attemptMs=clinicalBrowser?8000:quickChat?Math.max(1,Math.min(primaryWait,budget-(Date.now()-started)-3500)):primaryWait;
    const onReviewFallback=research?detail=>{
     attemptedModel=reviewBackup.model;
     routing.reviewFallback={phase,primaryModel:reviewAt.model,fallbackModel:reviewBackup.model,...detail};
     console.warn(JSON.stringify({event:'ai_model_fallback',...routing.reviewFallback}));
    }:recordFallback;
    review=await checkedCompletion(reviewAt,reviewBackup,check.messages,reviewSignal,
     research?Math.min(check.maxTokens,512+128*check.claims.length):check.maxTokens,check.schema,userSelected,
     onReviewFallback,research?timing.firstReviewer:attemptMs);
   }
   const measured=briefGeneral?{timingsMs:{retrievalAndPreparation:generationStarted-started,
    generation:generationFinished-generationStarted,supportReview:Date.now()-generationFinished}}:{};
   phase='presentation';
   const approved=applyCitedReview(review?.value||{checks:[]},check,reviewPrepared,b);
   const draftModel=draft.servedModel||draft.config.model;
   const reviewModel=review?.servedModel||review?.config.model||null;
   if(draft.servedModel)routing.requestedModel=draft.config.model;
   const result=presentCited(approved,prepared,b,draftModel);
   // Diagnostic counts only. Never send raw medical questions, drafts, or
   // provider payloads to logs, including in the research fallback path.
   if(result.validation?.withheldClaims||Object.keys(result.validation?.rejectionCounts||{}).length){
    console.info(JSON.stringify({event:'ai_claim_validation',phase:'support_review',
     candidateCount:check.candidates,acceptedCount:approved.answer.length,
     withheldCount:result.validation.withheldClaims,
     rejectionCounts:result.validation.rejectionCounts}));
   }
   if((research||config.clinicianLlama||briefGeneral||prepared.adaptive||medbrowse)&&!result.answer.generation){
    return reply(presentSymptomResult({...result,status:'sourced',protocol:'source-excerpts-v1',model:null,draftModel,
     reviewModel,...routing,...measured,retrieval:evidence.retrieval,
     code:result.answer.blocks.length?'partial_source_evidence':'no_supported_claims',message:result.answer.blocks.length?'No generated claim passed the source checks. Showing the cited evidence.':'The retrieved sources did not establish an answer to this question.'},b,evidence));
   }
   return reply(presentSymptomResult({...result,protocol:draft.config.protocol,...routing,...measured,
    ...(research||backup||userSelected||medbrowse||config.protocol===sarvamProtocol?{reviewModel}:{}),
    ...(!medbrowse&&config.protocol===sarvamProtocol?{usage:{generation:draft.usage||{},review:review?.usage||{}}}:{}),retrieval:evidence.retrieval},b,evidence));
  }
  let reason='';
  for(let attempt=0;attempt<2;attempt++){
   // Do not start another whole generation/review cycle when the first cycle
   // already consumed more than the remaining budget (plus a small margin).
   // This is a conservative estimate, not a latency guarantee.
   if(grounded&&attempt&&Date.now()-started+5000>=budget-(Date.now()-started))
    fail(503,'repair_budget_exhausted','The draft failed checks and there is insufficient time to recheck a replacement. Showing source excerpts instead.');
   try{
    if(grounded){
     const prepared=prepareGrounded(b,evidence,reason);
     phase='generation';
     const raw=await complete(config,advised(prepared.messages,b),signal,prepared.maxTokens,prepared.schema);
     const draft=decodeGrounded(raw,b,prepared),check=groundedReview(draft,prepared,b);
     phase='support_review';
     const review=await complete(reviewer,check.messages,signal,check.maxTokens,check.schema);
     if(!groundedReviewPasses(review,draft,prepared)){reason='Claim support or direct-answer facet coverage failed: '+JSON.stringify(review).slice(0,350);continue;}
     phase='presentation';
     return reply(presentSymptomResult({...presentGrounded(draft,prepared,b,config.model,attempt>0),...(isBuddyOverview(b)?{decks:buddyOverviewDecks(b,evidence)}:{}),visual:evidence.visual||null},b,evidence));
    }
    const prepared=config.compact?compactGeneration(b,evidence,reason,messages=>advised(messages,b)):{messages:generationMessages(b,evidence,reason),evidence,maxTokens:6000};
    phase='generation';
    const raw=await complete(config,config.compact?prepared.messages:advised(prepared.messages,b),signal,prepared.maxTokens);
    const draft=validateDraft(raw,b,prepared.evidence);
    const batches=(config.compact||reviewer.compact)?compactReviews(draft,prepared.evidence,b):[{draft,messages:reviewMessages(draft,prepared.evidence,b),maxTokens:2500}];
    let passed=true;
    for(const batch of batches){
     phase='support_review';
     const review=await complete(reviewer,batch.messages,signal,batch.maxTokens);
     if(!reviewPasses(review,batch.draft)){passed=false;reason='The direct answer was incomplete or a claim was unsupported. '+JSON.stringify(review).slice(0,300);break}
    }
    if(!passed)continue;
    return reply(presentSymptomResult({...presentDraft(draft,prepared.evidence,b,config.model,attempt>0),decks:buddyOverviewDecks(b,evidence),visual:evidence.visual||null,learningMode:!!evidence.learningMode,retrieval:evidence.retrieval},b,evidence));
   }catch(error){
    if(error instanceof ContextLimit)fail(422,'context_limit','This question and its evidence exceed the model context. Try asking about one part of the question.');
    if(signal.aborted){
     if(request.signal?.aborted)fail(499,'request_cancelled','The request was cancelled.');
     fail(503,'model_timeout','AI generation and verification exceeded the response deadline. Showing source excerpts instead.');
    }
    if(error instanceof Failure)throw error;
    reason='The draft failed validation: '+error.message;
   }
  }
  fail(502,'verification_failed','The generated answer did not pass source checks. Showing source excerpts instead.');
 }catch(error){
  const modelStage=phase==='generation'||phase==='support_review';
  const sharedService=phase==='authentication'||phase==='quota';
  if(sharedService){
   if(request.signal?.aborted)return reply({status:'unavailable',code:'request_cancelled',error:'The request was cancelled.'},499);
   if(!(error instanceof Failure)){
    if(phase==='authentication'){
     error=new Failure(503,'auth_unavailable','The sign-in service could not verify this request. Please try again shortly.');
    }else{
     const missingTable=[error?.message,error?.cause?.message].some(message=>/no such table:\s*(?:main\.)?hb_model_limits\b/i.test(message||''));
     error=missingTable
      ?new Failure(503,'quota_schema_missing','The service needs a database update before it can accept AI requests.')
      :new Failure(503,'quota_unavailable','The service could not check the request limit. Please try again shortly.');
    }
   }
   if(error.status>=500){
    routing.phase=phase;
    console.warn(JSON.stringify({event:'ai_request_failed',phase,code:error.code}));
   }
  }
  if(modelStage && request.signal?.aborted)return reply({status:'unavailable',code:'request_cancelled',error:'The request was cancelled.'},499);
  if(modelStage && error.name==='TimeoutError')
   error=new Failure(503,'model_timeout',phase==='support_review'?'Source review timed out. Showing cited source passages.':'Answer generation timed out. Showing cited source passages.');
  const failureStage=error instanceof CompletionError||error instanceof Failure?error.failureStage:undefined;
  if(modelStage && error instanceof CompletionError){
   const messages={
    provider_refusal:'The model declined this request.',
    provider_model_mismatch:'The provider reported a different model than requested.',
    provider_output_truncated:'The model stopped before completing its response.',
    provider_output_unexpected:'The model did not return a final structured response.',
    provider_output_invalid:'The model response could not be validated.'
   };
   error=new Failure(502,error.code,messages[error.code]+' Showing cited source passages.');
  }
  if(modelStage && attemptedModel){
   // Include only known route identifiers and stable error codes in diagnostics.
   routing.modelFailure={phase,model:attemptedModel,code:error instanceof Failure?error.code:'model_unavailable'};
   if(failureStage)routing.modelFailure.failureStage=failureStage;
   console.warn(JSON.stringify({event:'ai_completion_failed',...routing.modelFailure}));
  }
  // Never log questions, tokens, provider bodies, identities or error messages.
  if(error.code==='provider_busy')console.warn(JSON.stringify({event:'ai_provider_limited',phase,...(error.retryAfterSeconds!==undefined?{retryAfterSeconds:error.retryAfterSeconds}:{})}));
  if(!(error instanceof Failure))console.error(JSON.stringify({event:'ai_request_failed',phase,kind:['TypeError','SyntaxError','TimeoutError','AbortError'].includes(error?.name)?error.name:'Error'}));
  if(fallbackEvidence?.sources.length&&fallbackInput&&(fallbackEvidence.symptomPilot||routing.researchOnly||isBuddyOverview(fallbackInput)||fallbackEvidence.documentMode||usesRoleModels(env)||env.RETRIEVAL_LIVE!=='off')){
   const prepared=prepareCited(fallbackInput,fallbackEvidence,{clinicianLlama:attemptedModel===workersLlamaModel});const result=presentCited({answer:[]},prepared,fallbackInput,'');
   const message=error instanceof Failure?error.message:'AI synthesis could not finish. Retrieved source excerpts remain available.';
   return reply(presentSymptomResult({...result,protocol:'source-excerpts-v1',decks:buddyOverviewDecks(fallbackInput,fallbackEvidence),status:'sourced',code:error instanceof Failure?error.code:'model_unavailable',message,retrieval:fallbackEvidence.retrieval,...routing,...(error.retryAfterSeconds!==undefined?{retryAfterSeconds:error.retryAfterSeconds}:{})},fallbackInput,fallbackEvidence));
  }
  if(evidenceOnly&&phase==='evidence')return reply({query_decomposition:[],retrieved_sources:[],evidence_gaps:['Evidence retrieval could not be completed.']},503);
  if(!(error instanceof Failure)){
   if(request.signal?.aborted)return reply({status:'unavailable',code:'request_cancelled',error:'The request was cancelled.'},499);
   if(phase==='evidence')return reply({status:'unavailable',phase,code:'evidence_unavailable',error:'The service could not retrieve sources for this answer. Please try again shortly.'},503);
   return reply({status:'unavailable',phase,...routing,code:modelStage?'model_unavailable':'answer_unavailable',error:'The service could not complete your answer. Please try again shortly.'},503);
  }
  return reply({status:'unavailable',...routing,code:error.code,error:error.message,...(error.retryAfterSeconds!==undefined?{retryAfterSeconds:error.retryAfterSeconds}:{})},error.status)}
}
