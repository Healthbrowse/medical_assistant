import test from 'node:test';
import assert from 'node:assert/strict';
import {clinicalClarification} from '../dist/clinical-interaction.js';
import {clinicianProtocol} from '../server/clinician-synthesis.mjs';

test('ambiguous clinician cases prioritize missing decision variables and respect follow-ups',()=>{
 const input={mode:'chat',role:'Medical professional',question:'How should we manage anticoagulation for a patient with atrial fibrillation, CKD and acute bleeding?'};
 const {questions}=clinicalClarification(input);
 assert.equal(questions.length,3);
 assert.match(questions[0],/hemodynamically/);
 assert.match(questions[1],/eGFR/);
 assert.match(questions[2],/last dose/);
 assert.equal(clinicalClarification({...input,clinicalContext:{clarified:true}}),null);
 assert.equal(clinicalClarification({...input,role:'General reader'}),null);
 assert.match(clinicianProtocol,/Lead with the decision/);
 assert.match(clinicianProtocol,/Never prescribe an individualized dose/);
});

import {prepareCited,prepareCitedReview,presentCited} from '../server/model-cited.mjs';
import {clinicalSections} from '../dist/clinical-sections.js';
import {readFileSync} from 'node:fs';
import {readingProfile} from '../dist/reading-profiles.js';

test('Clinicians mode uses the same audience in the guide and ward menu',()=>{
 assert.match(readingProfile('Medical professional').guide,/For clinicians/);
 assert.match(readFileSync(new URL('../dist/pilot-ui.js',import.meta.url),'utf8'),/Clinicians · Ward checks/);
});

for(const mode of ['search','chat'])test(mode+' clinician Llama grounds a simple definition and distinguishes excerpts from synthesis',()=>{
 const input={mode,topic:'Hypertension',question:'What is hypertension?',role:'Medical professional',deck:0};
 const source={id:'S1',heading:'Hypertension',title:'Hypertension',text:'Hypertension is high blood pressure.',url:'https://example.org/source',sourceType:'patient-education'};
 const prepared=prepareCited(input,{sources:[source]},{clinicianLlama:true});
 const schema=prepared.schema.properties.answer;
 assert.equal(schema.maxItems,1);
 assert.deepEqual(schema.items.properties.section.enum,['synthesis']);
 assert.deepEqual(schema.items.properties.sources.items.enum,['S1']);
 const draft={answer:[{text:source.text,section:'synthesis',sources:['S1']}]};
 const review=prepareCitedReview(draft,prepared,input,{sentenceReferences:true});
 assert.deepEqual(review.sentencesBySource.get('S1'),[source.text]);
 const {answer}=presentCited({answer:[],supportReview:'completed'},prepared,input,'test');
 assert.ok(!answer.generation);
 const [summary,evidence]=clinicalSections(answer);
 assert.match(summary.notes.join(' '),/Evidence Breakdown/);
 assert.equal(evidence.blocks[0].text,source.text);
 assert.match(clinicalSections({})[0].notes[0],/do not establish/);
});

import {definitionScore} from '../dist/answer-relevance.js';
import {applyCitedReview} from '../server/model-cited.mjs';
import {clinicianLlamaTiming} from '../dist/llama-pilot.js';

test('textbook naming clauses survive clinical generation, review and timeout fallback',()=>{
 const question='What is hypertension?',topic='Hypertension';
 const source={id:'S1',heading:'Homeostasis',title:'Homeostasis',text:'Chronically elevated blood pressure is known clinically as hypertension.',url:'https://example.org/source',sourceType:'foundational medical education'};
 for(const text of ['This is not known clinically as hypertension.','This is called hypertension risk.','A treatment for hypertension.','Is this known clinically as hypertension?']){
  assert.equal(definitionScore({text},question,topic),0);
 }
 for(const mode of ['chat','search']){
  const input={role:'Medical professional',mode,topic,question,deck:0};
  const prepared=prepareCited(input,{sources:[source],learningMode:true},{clinicianLlama:true});
  assert.equal(prepared.clinicalDefinition,true);
  const draft={answer:[{text:'Hypertension is persistently elevated blood pressure.',sources:['S1'],section:'synthesis'}]};
  const check=prepareCitedReview(draft,prepared,input,{sentenceReferences:true});
  assert.deepEqual(check.schema.properties.checks.items.properties.id.enum,['C1']);
  const review=quote=>applyCitedReview({checks:[{id:'C1',verdict:'supported',sources:['S1'],quotes:[quote]}]},check,prepared,input);
  assert.equal(review('@S1:2').answer.length,0);
  assert.ok(presentCited(review('@S1:1'),prepared,input,'test').answer.generation);
  const fallback=presentCited({answer:[]},prepared,input,'').answer;
  assert.ok(!fallback.generation);
  assert.equal(fallback.blocks[0].text,source.text);
 }
});
test('clinician chat reserves time for both passes before client cancellation',()=>{
 const {generation,review,request,client}=clinicianLlamaTiming;
 assert.ok(generation+review+7000<request);
 assert.ok(request<client);
});
