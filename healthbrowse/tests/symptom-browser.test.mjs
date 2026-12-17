import test from 'node:test';
import assert from 'node:assert/strict';
import {requestSynthesis} from '../dist/model-client.js';
import {symptomGuidance} from '../dist/symptom-guidance.js';
import {inspectQuery} from '../dist/clinical-engine.js';

test('Browser-to-Buddy symptom context keeps educational warning prose distinct from reported emergencies',async()=>{
  for(const question of [
    'Symptoms: itching whole body, rashes, pigmentation on face and neck.',
    'I have itching all over my body and a rash with darker patches on my neck.'
  ]){
    const input={question,topic:'Itching, Rash, Skin pigmentation changes',role:'General reader',mode:'chat',deck:0};
    const guidance=symptomGuidance(input);
    assert.ok(guidance);
    const context={...input,query:question,evidenceGraph:true,private:true,
      answerSummary:guidance.answer.text,directAnswer:guidance.answer,browserSources:guidance.answer.citations};
    let sent;
    const result=await requestSynthesis(context,question,{mode:'chat',deck:0,
      history:[{question,text:guidance.answer.text}],tokenProvider:async()=>'test-session',
      fetcher:async(endpoint,options)=>{
        assert.equal(endpoint,'/api/ai/answer');
        sent=JSON.parse(options.body);
        return Response.json(symptomGuidance(sent));
      }});
    assert.match(sent.browserContext,/seek emergency medical help/);
    assert.equal(inspectQuery(sent.browserContext),'ok');
    assert.ok(sent.browserContext.length<=1200);
    assert.equal(result.status,'sourced');
    assert.equal(result.private,true);
    assert.equal(result.decks.length,6);
    assert.equal(result.answer.followUpQuestions.length,4);
    assert.equal(symptomGuidance({...sent,question:'I have itching and a rash and cannot breathe.'}),null);
  }
});
