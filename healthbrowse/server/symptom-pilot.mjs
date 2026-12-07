import {symptomGuidance,symptomEvidence} from '../dist/symptom-guidance.js';
import {graphRetrievalEnabled,rankEvidenceGraph} from './evidence-graph.mjs';
import {scopedLocalEvidence} from './live-evidence.mjs';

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

export function rankSymptomEvidence(input,evidence) {
 if(!evidence?.symptomPilot)return evidence;
 const ranked=rankEvidenceGraph(input,evidence);
 return {...ranked,retrieval:{...ranked.retrieval,graph:ranked.graph}};
}

// A remote timeout, empty draft or rejected claim must not remove the initial
// care guidance/questions. These summaries remain visibly distinct from AI.
export function presentSymptomResult(result,input,evidence) {
 const guidance=evidence?.symptomPilot?symptomGuidance(input):null;
 if(!guidance)return result;
 const generated=!!result.answer?.generation;
 if(!generated)return {...result,...guidance,retrieval:evidence.retrieval,
  ...(result.message?{message:result.message,answer:{...guidance.answer,modelNotice:result.message+' Source-linked guidance remains available.'}}:{})};
 const blocks=[...guidance.answer.blocks,...(result.answer.blocks||[])];
 const citations=[...new Map([...guidance.answer.citations,...(result.answer.citations||[])].map(ref=>[ref.id+'|'+ref.url,ref])).values()];
 return {...result,private:true,ephemeral:true,symptomGuidance:true,decks:guidance.decks,retrieval:evidence.retrieval,
  answer:{...guidance.answer,...result.answer,blocks,citations,
   text:blocks.map(block=>block.text).join('\n\n'),followUpQuestions:guidance.answer.followUpQuestions,
   ...(guidance.answer.careAdvice?{careAdvice:guidance.answer.careAdvice}:{}),
   ...(guidance.answer.diagnosisNotice?{diagnosisNotice:guidance.answer.diagnosisNotice}:{}),
   modelNotice:'Source-linked guidance with additional AI interpretation. A diagnosis has not been established.'}};
}
