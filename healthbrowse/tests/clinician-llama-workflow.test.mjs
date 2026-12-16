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
