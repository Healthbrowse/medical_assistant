import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceRankingStrategy,evidenceAssessmentEnabled} from '../server/evidence-ranking-policy.mjs';
import {symptomEvidenceAssessment} from '../server/symptom-evidence-assessment.mjs';
import {browserConfig} from '../server/public-config.mjs';

const enabled={HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'true',EVIDENCE_RANKING_STRATEGY:'weighted-v2'};
const input={role:'General reader',question:'Symptoms: itching whole body, rash and pigmentation on the face.'};
const evidence=()=>({symptomPilot:true,evidenceAssessmentEnabled:true,sources:[{id:'S1'},{id:'S2'}],
 graph:{strategy:'weighted-v2',covered:['itching','rash'],truncated:false}});

test('runtime weighted ranking requires the existing staging gate and an exact policy selection',()=>{
 assert.equal(evidenceRankingStrategy(enabled),'weighted-v2');
 assert.equal(evidenceAssessmentEnabled(enabled),true);
 for(const env of [
  {...enabled,HEALTHBROWSE_ENV:'production'},
  {...enabled,HEALTHBROWSE_ENV:'preview'},
  {...enabled,EVIDENCE_GRAPH_ENABLED:'false'},
  {...enabled,EVIDENCE_RANKING_STRATEGY:'direct-v1'},
  {...enabled,EVIDENCE_RANKING_STRATEGY:'learned'},
  {...enabled,EVIDENCE_RANKING_STRATEGY:undefined},{}
 ]) {
  assert.equal(evidenceRankingStrategy(env),'dijkstra-v1');
  assert.equal(evidenceAssessmentEnabled(env),false);
 }
 assert.equal(browserConfig({...enabled,HEALTHBROWSE_ENV:'production'}).evidenceRanking,undefined);
 assert.equal(browserConfig({...enabled,EVIDENCE_RANKING_STRATEGY:'dijkstra-v1'}).evidenceRanking,'dijkstra-v1');
});

test('assessment reports recognised mention coverage and explicit gaps without a diagnostic score',()=>{
 const value=symptomEvidenceAssessment(input,evidence());
 assert.deepEqual(value.concepts,['itching','rash','pigmentation']);
 assert.deepEqual(value.matchedConcepts,['itching','rash']);
 assert.deepEqual(value.missingConcepts,['pigmentation']);
 assert.equal(value.selectedPassageCount,2);
 assert.equal(value.answerBasis,'source_guidance');
 assert.equal(value.supportReview,'not_requested');
 assert.deepEqual(value.gaps,['cause','recovery_timeline']);
 assert.doesNotMatch(JSON.stringify(value),/face|whole body|confidence|probability|https:/);
});

test('only explicit server support review marks AI additions as checked',()=>{
 const generated={answer:{generation:{model:'fixture'},blocks:[{text:'Fixture addition.'}]}};
 assert.equal(symptomEvidenceAssessment(input,evidence(),generated).supportReview,'not_completed');
 const reviewed={...generated,validation:{supportReview:'completed',withheldClaims:2}};
 const value=symptomEvidenceAssessment(input,evidence(),reviewed);
 assert.equal(value.answerBasis,'guidance_with_ai');assert.equal(value.supportReview,'completed');
 assert.equal(value.withheldClaims,2);
 const citationOnly={...generated,validation:{citationCheck:'server-resolved passages',semanticReview:'not independently validated'}};
 assert.equal(symptomEvidenceAssessment(input,evidence(),citationOnly).supportReview,'not_completed');
 const oldMessage={...generated,validation:{semanticReview:'automated support review; not independent clinical validation'}};
 assert.equal(symptomEvidenceAssessment(input,evidence(),oldMessage).supportReview,'not_completed');
 const incomplete={answer:{blocks:[]},validation:{supportReview:'not_completed',withheldClaims:1}};
 assert.equal(symptomEvidenceAssessment(input,evidence(),incomplete).supportReview,'not_completed');
 const failed={modelFailure:{phase:'support_review'},answer:{blocks:[]}};
 assert.equal(symptomEvidenceAssessment(input,evidence(),failed).supportReview,'not_completed');
});

test('completed review with no retained AI claims stays distinct from guidance validation',()=>{
 const result={answer:{blocks:[]},validation:{supportReview:'completed',withheldClaims:3}};
 const value=symptomEvidenceAssessment(input,evidence(),result);
 assert.equal(value.answerBasis,'source_guidance');assert.equal(value.supportReview,'completed');
 assert.equal(value.withheldClaims,3);
});

test('assessment stays absent outside the accepted symptom route and bounds supplied metadata',()=>{
 for(const [candidate,packet] of [
  [input,{...evidence(),evidenceAssessmentEnabled:false}],
  [input,{...evidence(),symptomPilot:false}],
  [input,{...evidence(),graph:{strategy:'dijkstra-v1'}}],
  [{...input,role:'Medical professional'},evidence()],
  [{...input,question:'Explain itching and rash.'},evidence()],
  [{...input,question:'Symptoms: itching, no rash.'},evidence()],
  [{...input,question:'I have itching, a rash and trouble breathing.'},evidence()],
  [{...input,question:'My name is Jane Smith. I have itching and rash.'},evidence()],
  [{...input,attachments:[{name:'report.pdf'}]},evidence()]
 ])assert.equal(symptomEvidenceAssessment(candidate,packet),null);
 const value=symptomEvidenceAssessment(input,{...evidence(),sources:Array(50).fill({}),
  graph:{strategy:'weighted-v2',covered:['itching','rash','an injected label'],truncated:true}},
  {validation:{withheldClaims:99}});
 assert.equal(value.selectedPassageCount,24);assert.equal(value.withheldClaims,24);
 assert.equal(value.limited,true);assert.deepEqual(value.matchedConcepts,['itching','rash']);
});
