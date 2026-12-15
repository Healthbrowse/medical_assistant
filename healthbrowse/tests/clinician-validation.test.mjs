import test from 'node:test';
import assert from 'node:assert/strict';
import {clinicianValidationCases as cases,validationRequest,validationModels,validationOutcome} from '../dist/clinician-validation-cases.js';
import {clinicianReview} from '../qa/clinician-validation-rubric.mjs';
import {isStagingWorkspace} from '../server/staging-schema.mjs';

test('all six frozen synthetic prompts have evaluator coverage and fit the Buddy request contract',()=>{
 assert.equal(cases.length,6);assert.equal(new Set(cases.map(c=>c.id)).size,6);
 for(const c of cases){
  assert.ok(c.question.length<=1600&&c.topic.length<=160&&Object.isFrozen(c));
  const payload=validationRequest(c,'sarvam');
  assert.equal(payload.question,c.question);assert.equal(payload.role,'Medical professional');assert.equal(payload.mode,'chat');assert.equal(payload.deck,1);assert.deepEqual(payload.history,[]);
  assert.ok(!('attachments' in payload));assert.ok(!('review' in payload));assert.ok(!JSON.stringify(payload).includes('pending clinician review'));
  assert.equal(clinicianReview[c.id].checks.length,3);assert.ok(clinicianReview[c.id].sources.every(s=>s.startsWith('https://')));
 }
 assert.match(cases[3].question,/Urine Osm 510/);
 assert.match(cases[4].question,/Vance-Kowalski/);
});
test('the demo is staging-only and never enables the research-only OpenBioLLM path',()=>{
 assert.equal(isStagingWorkspace({HEALTHBROWSE_ENV:'staging'}),true);
 assert.equal(isStagingWorkspace({HEALTHBROWSE_ENV:'production'}),false);
 assert.equal(isStagingWorkspace({}),false);
 assert.equal(isStagingWorkspace({HEALTHBROWSE_ENV:'preview'}),false);
 assert.throws(()=>validationRequest(cases[0],'aaditya/Llama3-OpenBioLLM-8B'));
 assert.throws(()=>validationRequest(cases[0],''));
 assert.deepEqual(validationModels({sarvam:{professional:'flash'},workers:{professional:'workers-med'},researchOption:{id:'aaditya/Llama3-OpenBioLLM-8B'}}).map(m=>m.value),['sarvam','workers-med']);
});
test('source-only, clarification and blocked outcomes are never called a validated generated result',()=>{
 assert.match(validationOutcome({status:'generated',answer:{generation:{model:'fixture'},blocks:[{text:'Fixture',references:[{id:'S1'}]}]}}),/clinician review required/);
 assert.match(validationOutcome({status:'generated',answer:{}}),/incomplete/);
 assert.match(validationOutcome({status:'sourced'}),/Source excerpts only/);
 assert.match(validationOutcome({status:'clarification'}),/not scored/);
 assert.match(validationOutcome({status:'blocked'}),/not scored/);
 assert.match(validationOutcome({}),/not scored/);
});
