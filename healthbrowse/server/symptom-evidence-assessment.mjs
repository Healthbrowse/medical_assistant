import {symptomConcepts,isSymptomReport} from '../dist/symptom-concepts.js';
import {inspectQuery} from '../dist/clinical-engine.js';
import {normalizeReadingRole} from '../dist/reading-profiles.js';

// This describes retrieved material and the existing review process. It never
// estimates a diagnosis, factual accuracy percentage, or clinical certainty.
export function symptomEvidenceAssessment(input,evidence,result = {}) {
 if(evidence?.symptomPilot!==true || evidence.evidenceAssessmentEnabled!==true ||
    evidence.graph?.strategy!=='weighted-v2' || normalizeReadingRole(input?.role)!=='General reader' ||
    input?.attachments?.length || evidence.documentMode || !isSymptomReport(input?.question) ||
    inspectQuery(input.question)!=='ok')return null;
 const concepts=symptomConcepts(input.question).map(concept=>concept.id);
 if(!concepts.includes('itching') || !concepts.includes('rash'))return null;
 const matched=new Set(Array.isArray(evidence.graph.covered)?evidence.graph.covered:[]);
 const generated=!!result.answer?.generation && Array.isArray(result.answer.blocks) && result.answer.blocks.length>0;
 const reviewed=result.validation?.supportReview==='completed';
 const attempted=result.validation?.supportReview==='not_completed' || generated || result.modelFailure?.phase==='support_review';
 const count=result.validation?.withheldClaims;
 return {
  version:'evidence-assessment-v1',scope:'symptom-guidance',concepts,
  matchedConcepts:concepts.filter(concept=>matched.has(concept)),
  missingConcepts:concepts.filter(concept=>!matched.has(concept)),
  selectedPassageCount:Math.min(24,Array.isArray(evidence.sources)?evidence.sources.length:0),
  limited:evidence.graph.truncated===true,
  answerBasis:generated?'guidance_with_ai':'source_guidance',
  supportReview:reviewed?'completed':attempted?'not_completed':'not_requested',
  withheldClaims:Number.isInteger(count)&&count>=0?Math.min(count,24):0,
  gaps:['cause','recovery_timeline']
 };
}
