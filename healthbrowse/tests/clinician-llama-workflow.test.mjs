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
