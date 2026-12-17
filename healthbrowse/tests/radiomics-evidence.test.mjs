import {classifyResponseMode} from '../dist/response-mode.js';
import {clarifyQuery} from '../dist/query-understanding.js';
import {prepareCited,presentCited} from '../server/model-cited.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {radiomicsSummaries} from '../server/radiomics-evidence.mjs';
import {educationEvidence,addEducation} from '../server/education-evidence.mjs';
const keys=(question,opts={})=>radiomicsSummaries({question,...opts}).map(x=>x.radiomicsKey);
test('separate repeated measurements, cohort identity and model validation',()=>{
 assert.deepEqual(keys('Why does CT radiomics bin width affect model accuracy?'),['processing','validation']);
 assert.deepEqual(keys('What is radiomics?'),['definition']);
 assert.deepEqual(keys('Three views, one scan'),['cohort','processing','validation']);
 assert.deepEqual(keys('Bland-Altman limits of agreement for MRI ADC'),['diffusion','agreement']);
 assert.deepEqual(keys('Clinical conformal prediction sets'),['coverage']);
 assert.deepEqual(keys('What about calibration?',{mode:'chat',topic:'NSCLC'}),['validation']);
});
test('avoid unrelated evidence and document contamination',()=>{
 assert.deepEqual(keys('Small cell lung cancer prognosis'),['prognosis']);
 assert.deepEqual(keys('NSCLC survival'),['prognosis','nsclc']);
 assert.deepEqual(keys('NSCLC survival',{attachments:[{}]}),[]);
 assert.deepEqual(keys('What about scabies?',{mode:'chat',topic:'Lung cancer'}),[]);
 assert.deepEqual(keys('How accurate is my weather model?'),[]);
 assert.deepEqual(keys('MRI radiomics bin width'),[]);
});
test('research questions stay scoped to the relevant measurement or endpoint',()=>{
 assert.deepEqual(keys('NSCLC survival if censored before day 730?'),['censoring']);
 assert.deepEqual(keys('Can MRI scans from one person appear in training and test sets?'),['separation']);
 assert.deepEqual(keys('What about bootstrap refits?',{mode:'chat',topic:'lung cancer'}),['refit','validation']);
 assert.deepEqual(keys('Brier score vs AUC in clinical prediction'),['scoring']);
 assert.deepEqual(keys('MRI ADC repeatability in brain tumors'),['agreement']);
 assert.deepEqual(keys('OncoUQ MRI ADC test-retest'),['diffusion','agreement']);
 assert.deepEqual(keys('AUC in weather prediction'),[]);
 assert.deepEqual(keys('Data leakage in a database'),[]);
 assert.deepEqual(keys('Clinical bootstrap',{attachments:[{}]}),[]);
});
test('summaries pass passage safety, preserve live sources and have unique citation IDs',()=>{
 for(const question of ['Three views, one scan','Clinical conformal prediction sets','MRI ADC test retest','NSCLC survival','Clinical Brier score','NSCLC censored','Clinical bootstrap','MRI data leakage']){
  const input={question,mode:'search',role:'General reader'};
  const rows=educationEvidence({},input);
  assert.deepEqual([...new Set(rows.map(x=>x.radiomicsKey))],keys(question));
  assert.ok(rows.every(x=>x.summary===true&&x.url.startsWith('https://')&&x.text.length>35));
  const live={url:'https://example.org',text:'existing',id:'S1'};
  const result=addEducation({sources:[live]},rows,input);
  assert.equal(result.sources.at(-1).text,'existing');
  assert.equal(new Set(result.sources.map(x=>x.id)).size,result.sources.length);
 }
});

test('cited generation receives prognosis limits and source IDs for search and chat',()=>{
 for(const [mode,role] of [['search','General reader'],['chat','Medical professional']]){
  const input={question:'Does a stable NSCLC radiomics model predict my survival?',topic:'NSCLC',role,mode};
  const evidence=addEducation(null,educationEvidence({},input),input);
  const prepared=prepareCited(input,evidence);
  assert.match(prepared.messages[0].content,/Never infer an individual diagnosis/);
  for(const key of ['validation','prognosis']){
   const row=prepared.evidence.sources.find(x=>x.radiomicsKey===key);
   assert.ok(row?.summary);
   assert.ok(prepared.messages[1].content.includes(row.id));
  }
 }
});

test('G01 returns a cited explanation in Browser and Buddy even without approved model claims',()=>{
 const question='What is lung cancer radiomics, and how does it help doctors?';
 assert.equal(classifyResponseMode(question),'medical');
 assert.equal(clarifyQuery(question,{browser:true}),null);
 for(const mode of ['search','chat']){
  const input={mode,question,topic:'Lung cancer radiomics help doctors',role:'General reader'};
  const rows=educationEvidence({},input);
  assert.ok(rows.some(x=>x.radiomicsKey==='lungIntroduction'));
  const evidence=addEducation(null,rows,input);
  evidence.retrieval={strategy:'adaptive-public-evidence-v1'};
  for(const briefGeneral of [true,false]){
   const prepared=prepareCited(input,evidence,{briefGeneral});
   assert.ok(prepared.messages[1].content.includes('help doctors'));
   const {answer}=presentCited({answer:[],withheldClaims:1},prepared,input,'');
   assert.match(answer.text,/shape/i);
   assert.match(answer.text,/responds to treatment/i);
   assert.equal(answer.blocks[0].citation.url,'https://pmc.ncbi.nlm.nih.gov/articles/PMC13834797/');
   assert.equal(answer.blocks[0].citation.summary,true);
   assert.ok(!answer.generation);
  }
 }
});
test('lung introductions do not replace personal or specialist questions',()=>{
 for(const q of ['What is lung cancer radiomics?', 'How does lung radiomics help doctors?', 'Explain radiomics in lung cancer']){
  assert.deepEqual(keys(q),['lungIntroduction']);
 }
 for(const q of ['What is lung cancer radiomics and should I stop therapy?', 'Lung cancer radiomics bin width','MRI radiomics bin width']){
  assert.ok(!keys(q).includes('lungIntroduction'));
 }
});
