import {hostedEndpoint} from './hosted-review.mjs';
import {isStagingWorkspace} from './staging-schema.mjs';
import {openBioEnabled,openBioModel} from './openbiollm.mjs';
import {llamaPilotModel,llamaPilotLabel,llamaProductionLabel,workersLlamaModel} from '../dist/llama-pilot.js';
import {buddyModelRoutes,medicalBuddyModels,clinicianLlamaChoice} from './model-provider.mjs';
import {accountNotificationsEnabled} from './account-notifications.mjs';
import {resolveAuthConfig} from './auth-config.mjs';
import {graphRetrievalEnabled} from './evidence-graph.mjs';
import {evidenceRankingStrategy} from './evidence-ranking-policy.mjs';

export function buddyModelNames(env){
  const general=buddyModelRoutes(env,'general'),professional=buddyModelRoutes(env,'professional');
  const names=choice=>({general:general.get(choice)?.model||null,professional:professional.get(choice)?.model||null});
  const choices=[...new Set([...general.keys(),...professional.keys()])];
  const preferred=choices.includes(env.MODEL_PROVIDER)?env.MODEL_PROVIDER:choices[0];
  return {
    ...names('deepseek'),
    ...(choices.includes('groq')?{groq:general.get('groq')?.model||professional.get('groq').model}:{}),
    ...(choices.includes('workers-ai')?{workers:names('workers-ai')}:{}),
    ...(choices.includes('sarvam')?{sarvam:names('sarvam')}:{}),
    ...(choices.includes(clinicianLlamaChoice)?{clinicianLlama:{general:null,professional:clinicianLlamaChoice,label:'Llama 3.3 70B Instruct · Clinicians (base model)'}}:{}),
    ...(general.has(llamaPilotModel)?{llamaPilot:{...names(llamaPilotModel),
      label:env.HEALTHBROWSE_ENV==='production'?llamaProductionLabel:llamaPilotLabel}}:{}),
    ...(general.has(workersLlamaModel)?{workersLlama:names(workersLlamaModel)}:{}),
    ...Object.fromEntries(Object.keys(medicalBuddyModels).filter(choice=>choices.includes(choice)).map(choice=>[choice,names(choice)])),
    ...(preferred?{preferred}:{})
  };
}

// Reject accidentally supplied secret/service-role keys before returning any browser config.
export function browserConfig(env){
  const {url,key,authConfig}=resolveAuthConfig(env);
  const scanOnly=env.HEALTHBROWSE_ENV==='production'&&env.DB&&hostedEndpoint(env);
  return {...(scanOnly?{syntheticScanReview:true}:{}),supabaseUrl:url,supabaseAnonKey:key,authConfig,...(isStagingWorkspace(env)?{clinicianValidation:true}:{}),...(graphRetrievalEnabled(env)?{evidenceGraph:true,evidenceRanking:evidenceRankingStrategy(env)}:{}),...(accountNotificationsEnabled(env)?{accountNotifications:true}:{}),...(openBioEnabled(env)?{clinicianResearchModel:openBioModel}:{})};
}
