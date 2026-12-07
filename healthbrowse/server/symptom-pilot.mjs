import {symptomGuidance,symptomEvidence} from '../dist/symptom-guidance.js';
import {graphRetrievalEnabled,rankEvidenceGraph} from './evidence-graph.mjs';
import {scopedLocalEvidence} from './live-evidence.mjs';
import {evidenceRankingStrategy,evidenceAssessmentEnabled} from './evidence-ranking-policy.mjs';
import {symptomEvidenceAssessment} from './symptom-evidence-assessment.mjs';

// Admission stays separate from pathfinding. The pilot never changes the
// clinician/document routes or turns a public topic question into a case.
export function addSymptomEvidence(input,base,env) {
 const guidance=graphRetrievalEnabled(env)?symptomGuidance(input):null;
 if(!guidance)return base;
 base=scopedLocalEvidence(input,base);
 const sources=[],seen=new Set();
 for(const source of [...symptomEvidence(input),...(base?.sources||[])]){
  const key=source.url+'|'+source.text+'|'+source.deck;
  if(seen.has(key))continue;
  seen.add(key);sources.push({...source,id:'S'+(sources.length+1)});
 }
 return {...base,topic:input.topic,role:input.role,sources,symptomPilot:true};
}

export function rankSymptomEvidence(input,evidence,env = {}) {
 if(!evidence?.symptomPilot)return evidence;
 const ranked=rankEvidenceGraph(input,evidence,{strategy:evidenceRankingStrategy(env)});
 // A second selection may follow education/deck preparation. Preserve an
 // earlier bounded search's truncation rather than presenting it as exhaustive.
 if(ranked.graph && evidence.graph?.truncated)ranked.graph={...ranked.graph,truncated:true};
 return {...ranked,evidenceAssessmentEnabled:evidenceAssessmentEnabled(env),
  retrieval:{...ranked.retrieval,graph:ranked.graph}};
}

// A remote timeout, empty draft or rejected claim must not remove the initial
// care guidance/questions. These summaries remain visibly distinct from AI.
export function presentSymptomResult(result,input,evidence) {
 const guidance=evidence?.symptomPilot?symptomGuidance(input):null;
 if(!guidance)return result;
 const assessment=symptomEvidenceAssessment(input,evidence,result);
 if(assessment)guidance.answer={...guidance.answer,evidenceAssessment:assessment};
 const generated=!!result.answer?.generation;
 if(!generated)return {...result,...guidance,retrieval:evidence.retrieval,
  ...(result.message?{message:result.message,answer:{...guidance.answer,modelNotice:result.message+' Source-linked guidance remains available.'}}:{})};
 const blocks=[...guidance.answer.blocks,...(result.answer.blocks||[])];
 const citations=[...new Map([...guidance.answer.citations,...(result.answer.citations||[])].map(ref=>[ref.id+'|'+ref.url,ref])).values()];
 return {...result,private:true,ephemeral:true,symptomGuidance:true,decks:guidance.decks,retrieval:evidence.retrieval,
  answer:{...guidance.answer,...result.answer,...(assessment?{evidenceAssessment:assessment}:{}),blocks,citations,
   text:blocks.map(block=>block.text).join('\n\n'),followUpQuestions:guidance.answer.followUpQuestions,
   ...(guidance.answer.careAdvice?{careAdvice:guidance.answer.careAdvice}:{}),
   ...(guidance.answer.diagnosisNotice?{diagnosisNotice:guidance.answer.diagnosisNotice}:{}),
   modelNotice:'Source-linked guidance with additional AI interpretation. A diagnosis has not been established.'}};
}
