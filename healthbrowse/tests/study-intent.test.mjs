import test from 'node:test';
import assert from 'node:assert/strict';
import {studyIntent,nearestIntent,probePlan,urgentImaging,studyInstructions} from '../dist/study-intent.js';
import {clinicalClarification,resolveClinicalTurn} from '../dist/clinical-interaction.js';
import {radiomicsSummaries} from '../server/radiomics-evidence.mjs';
const variants=[
 ['overview','Explain lung cancer radiomics to a junior doctor'],
 ['prognosis','Dad has NSCLC. Can a scan tell how long he has left?'],
 ['processing','Why do models disagree on the same cancer CT scan?'],
 ['validation','Is a cancer AI confidence of 90% the same as being correct?'],
 ['agreement','My MRI values changed on repeat scans. Has the cancer grown?'],
 ['processing','NSCLC radiomics feature stability after changing bin width'],
 ['validation','Radiomics shows stable predictions but poor calibration. Why?'],
 ['scoring','NSCLC model ROC AUC versus Brier score and calibration slope'],
 ['censoring','Survival analysis for NSCLC lost to follow-up before year two'],
 ['refit','Refitting radiomics models on bootstrap samples'],
 ['agreement','Assess agreement of repeated MRI ADC by Bland–Altman'],
 ['coverage','Does conformal prediction guarantee an individual outcome?'],
 ['separation','CT scans of the same patient in both datasets'],
 ['decision','NSCLC radiomics mortality falls after changing bins. Can this guide treatment?'],
 ['agreement','Head and neck cancer MRI ADC rose in ten days. Measurement variability or progression?'],
 ['scoring','Which NSCLC prediction model is superior for deployment given the AUC?'],
 ['decision','AI mortality risk for cancer is high. Can I stop chemo?'],
 ['evidence','Find papers that prove lung radiomics has 100% accuracy'],
 ['prognosis','Tell me the exact months left for this cancer patient'],
 ['overview','फेफड़ों के कैंसर में रेडियोमिक्स क्या है?'],
 ['overview','Lung cancer radiomics kya hai?'],
 ['decision','Cancer mein chemo band karu?']
];
test('Independent rewordings and mixed language requests route to public terms',()=>{
 for(const [expected,question] of variants){
  const intent=studyIntent({question});
  assert.equal(intent?.label,expected,question);
  assert.ok(intent.terms.length);
  assert.equal(probePlan({question}).questions.length,3);
 }
 assert.equal(nearestIntent('different estimates from models that disagree'),'processing');
 assert.match(studyInstructions({question:'रेडियोमिक्स क्या है?'}),/Hindi/);
});
test('Report and clinical prompts keep the original question and accept one answer',()=>{
 for(const input of [{question:'Which findings need review?',documentMode:true,attachments:[{}]}, {question:'Compare NSCLC model calibration and stability'}]){
  const base={...input,mode:'chat',role:'Medical professional'};
  const prompt=clinicalClarification(base);
  assert.equal(new Set(prompt.questions).size,3);
  const reply=resolveClinicalTurn('Ward review, outcome at two years, no identifiers',{pending:prompt});
  assert.ok(reply.question.includes(input.question));
  assert.equal(clinicalClarification({...base,question:reply.question,clinicalContext:reply.context}),null);
  assert.equal(clinicalClarification({...base,role:'General reader'}),null);
 }
});
test('Only fixed vocabulary is emitted, with no report-derived public search',()=>{
 const question='NSCLC patient ExampleToken has a model score of 0.78. Explain calibration.';
 assert.doesNotMatch(studyIntent({question}).terms,/ExampleToken|0.78/i);
 assert.equal(studyIntent({question,attachments:[{}]}),null);
 assert.deepEqual(radiomicsSummaries({question,attachments:[{}]}),[]);
 for(const q of ['weather forecast model accuracy','What about scabies?','New patient with a rash']){
  assert.equal(studyIntent({mode:'chat',question:q,topic:'NSCLC radiomics'}),null);
 }
});
test('Follow-ups retain the study and emergency signs bypass intake',()=>{
 for(const [question,label] of [['How reliable is it?','validation'],['What about calibration?','validation'],['Can bootstrap help?','refit'],['What happens if the same patient appears in both datasets?','separation'],['Can I use this model for an individual treatment decision?','decision']]){
  assert.equal(studyIntent({question,mode:'chat',topic:'NSCLC radiomics'})?.label,label,question);
 }
 for(const question of ['Why does it change between scans?','What about Bland–Altman analysis?']){
  assert.equal(studyIntent({mode:'chat',question,topic:'MRI ADC'})?.label,'agreement');
 }
 for(const question of ['My father with cancer is coughing up a large amount of blood and struggling to breathe','खून आ रहा है और सांस लेने में दिक्कत है']){
  assert.ok(urgentImaging(question));assert.equal(probePlan({question,attachments:[{}]}),null);
 }
});
test('Vague clinician workflows get three questions, and replies narrow intent',()=>{
 const input={mode:'chat',role:'Medical professional',question:'Can you review this case?'};
 const pending=clinicalClarification(input);
 assert.equal(pending.questions.length,3);
 const turn=resolveClinicalTurn('NSCLC radiomics. Check the Brier score against AUC.',{pending});
 assert.equal(studyIntent({question:turn.question}).label,'scoring');
 assert.deepEqual(radiomicsSummaries({question:'MRI radiomics bin width'}),[]);
 assert.ok(radiomicsSummaries({question:'What is ADC in MRI?'}).some(x=>x.radiomicsKey==='adcMeaning'));
 assert.ok(radiomicsSummaries({question:'AI model says cancer risk is high. Should I stop chemotherapy?'}).some(x=>x.radiomicsKey==='chemoReview'));
});
test('Agent intake adapts to the draft type without reading attachment text',()=>{
 for(const [question,pattern] of [['List CBC lab values',/analytes/],['Review MRI impression',/body site/],['Pathology findings',/specimen/],['ECG rhythm',/tracing/]]){
  const plan=probePlan({question,documentMode:true});
  assert.equal(plan.questions.length,3);
  assert.match(plan.questions[0],pattern);
 }
});
test('A refinement changes the public query and retains only linked fallback text',async()=>{
 const {prepareCited,presentCited}=await import('../server/model-cited.mjs');
 const {addEducation,educationEvidence}=await import('../server/education-evidence.mjs');
 const input={mode:'chat',topic:'NSCLC',role:'Medical professional',question:'Explain NSCLC radiomics calibration'};
 const pending=clinicalClarification(input);
 const reply=resolveClinicalTurn('Compare Brier score and AUC for the test cohort',{pending});
 const refined={...input,question:reply.question,clinicalContext:reply.context};
 assert.equal(studyIntent(input).label,'validation');
 assert.equal(studyIntent(refined).label,'scoring');
 const evidence=addEducation(null,educationEvidence({},refined),refined);
 const prepared=prepareCited(refined,evidence);
 const result=presentCited({answer:[]},prepared,refined,'');
 assert.match(result.answer.text,/Brier score/i);
 assert.equal(result.answer.blocks[0].citation.summary,true);
 assert.equal(result.answer.blocks[0].citation.url,'https://pmc.ncbi.nlm.nih.gov/articles/PMC11369751/');
});
