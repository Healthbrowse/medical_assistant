import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleSymptomInput,symptomEvidence,symptomGuidance} from '../dist/symptom-guidance.js';
import {renderAnswer} from '../dist/answer-view.js';
import {domainTitle} from '../dist/disease-framework.js';

const question = 'Symptoms: itching whole body, rashes, pigmentation on face and neck.';
const input = {question,topic:'Itching rash and pigmentation',role:'General reader',mode:'chat',deck:0};

test('the reported symptom list receives immediate sourced guidance, four questions and six meaningful decks',()=>{
  const result = symptomGuidance(input);
  assert.equal(result.status,'sourced');
  assert.equal(result.model,null);
  assert.equal(result.answer.generation,undefined);
  assert.equal(result.private,true);
  assert.equal(result.ephemeral,true);
  assert.equal(result.answer.supported,true);
  assert.equal(result.answer.followUpQuestions.length,4);
  assert.match(result.answer.blocks[0].text,/emergency medical help immediately/);
  assert.match(result.answer.text,/does not establish a diagnosis/);
  assert.match(result.answer.text,/darker or lighter/);
  assert.match(result.answer.text,/before or after/);
  assert.match(result.answer.careAdvice.text,/whole body/);
  assert.match(result.answer.careAdvice.text,/cool damp cloth/);
  assert.deepEqual(result.decks.map(deck=>deck.deck),[1,2,3,4,5,6]);
  assert.deepEqual(result.decks.map(deck=>deck.title),Array.from({length:6},(_,i)=>domainTitle(i+1,'General reader')));
  assert.ok(result.decks.every(deck=>deck.blocks.length));
  assert.equal(result.decks[5].state,'needs_clarification');
  assert.match(result.decks[5].gap,/timeline have not been established/);
  assert.doesNotMatch(result.answer.text,/you (?:have|likely have) (?:eczema|scabies|urticaria|postinflammatory)|take \d|\d\s*(?:mg|mcg)|clinically validated/i);
});

test('equivalent first-person reports stay private and browser uses the same source-linked answer',()=>{
  for(const mode of ['chat','search'])for(const role of ['General','Patient','General reader']){
    const result = symptomGuidance({...input,mode,role,question:'I have itching all over my body, a rash and dark patches on my neck.'});
    assert.ok(result);
    assert.equal(result.private,true);
    assert.equal(result.answer.private,true);
    assert.equal(result.answer.followUpQuestions.length,4);
    assert.ok(result.answer.citations.some(source=>source.url.includes('dermnetnz.org')));
  }
});

test('ordinary educational questions and unsupported or negated symptom combinations retain their original routes',()=>{
  for(const question of ['What causes itching and rashes?','Explain itching, rash and pigmentation.',
    'Compare eczema and scabies.','I have a question about itching and rash.',
    'I have itching but no rash.','No rash or itching. Pigmentation on my face.',
    'I have a headache.','I have itching.']){
    assert.equal(eligibleSymptomInput({...input,question}),false,question);
    assert.equal(symptomGuidance({...input,question}),null,question);
    assert.deepEqual(symptomEvidence({...input,question}),[],question);
  }
  const withoutPigment = symptomGuidance({...input,question:'I have itching and a rash, but no pigmentation changes.'});
  assert.ok(withoutPigment);
  assert.ok(withoutPigment.answer.citations.every(source=>!source.url.includes('dermnetnz.org')));
  assert.doesNotMatch(withoutPigment.answer.text,/colour changes|darker or lighter/);
});

test('the pilot never bypasses clinician, attachment, feature, emergency or identifier gates',()=>{
  assert.equal(symptomGuidance(input,{enabled:false}),null);
  for(const role of ['Medical professional','Clinicians','Advanced professional','Medical student'])
    assert.equal(symptomGuidance({...input,role}),null);
  assert.equal(symptomGuidance({...input,attachments:[]}),null);
  assert.equal(symptomGuidance({...input,attachments:[{text:'report'}]}),null);
  for(const question of [
    'I have itching, rash and pigmentation. I cannot breathe.',
    'My name is Jane Smith. I have itching and a rash.',
    'I have itching and a rash. Email jane@example.org.',
    'I have itching and a rash. My DOB is 1990-01-01.'
  ])assert.equal(symptomGuidance({...input,question}),null,question);
  for(const extra of [{topic:'Patient name: Jane Smith'},{searchQuery:'My name is Jane Smith'},
    {query:'Email jane@example.org'},{browserContext:'DOB: 1990-01-01'},
    {history:['My name is Jane Smith']},{history:[{question:'Email jane@example.org'}]}])
    assert.equal(symptomGuidance({...input,...extra}),null,JSON.stringify(extra));
});

test('symptom evidence keeps checked source attribution and never labels summaries as verbatim quotations',()=>{
  const sources = symptomEvidence(input);
  assert.equal(sources.length,6);
  assert.equal(new Set(sources.map(source=>source.id)).size,sources.length);
  const allowed = new Set(['www.nhs.uk','www.aad.org','dermnetnz.org']);
  for(const source of sources){
    assert.ok(allowed.has(new URL(source.url).hostname));
    assert.equal(source.quote,undefined);
    assert.equal(source.summary,true);
    assert.match(source.sourceType,/summary/i);
    assert.match(source.date,/2026-12-07/);
    assert.ok(source.text.length>30&&source.text.length<1000);
    assert.ok(source.conceptIds.length);
  }
  const result=symptomGuidance(input);
  for(const item of [...result.answer.blocks.filter(block=>block.references.length),...result.decks.flatMap(deck=>deck.blocks)]){
    assert.match(item.verification,/Summary/);
    assert.doesNotMatch(item.verification,/verbatim|clinician-validated/i);
    for(const ref of item.references)assert.ok(sources.some(source=>source.id===ref.id&&source.url===ref.url));
  }
  sources[0].text='mutated';sources[0].conceptIds.push('unrelated');
  assert.notEqual(symptomEvidence(input)[0].text,'mutated');
  assert.ok(!symptomEvidence(input)[0].conceptIds.includes('unrelated'));
});

test('a response does not echo or persist the raw personal narrative',()=>{
  const privatePhrase='an unusual purple-label soap bought yesterday';
  const result=symptomGuidance({...input,question:'I have itching, a rash and pigmentation after using '+privatePhrase+'.'});
  assert.ok(result);
  assert.doesNotMatch(JSON.stringify(result),new RegExp(privatePhrase));
  assert.equal(result.private,true);
  assert.equal(result.ephemeral,true);
});

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.textContent='';}
  append(...children){this.children.push(...children);}
  setAttribute(){}
  addEventListener(){}
}

test('existing answer renderer shows safety first and renders all four questions once',t=>{
  const previous=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag)};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  const root=new Element('div'),answer=symptomGuidance(input).answer;
  renderAnswer(root,answer);
  assert.equal(root.children[0].className,'answer-block');
  assert.equal(root.children[0].children[0].textContent,'Check urgent warning signs');
  const questions=root.children.filter(node=>node.className==='symptom-follow-up');
  assert.equal(questions.length,1);
  assert.equal(questions[0].children[1].children.length,4);
  assert.equal(root.children.filter(node=>node.className==='care-next-step').length,1);
  const legacyText=answer.blocks.map(block=>block.text).join('\n');
  for(const question of answer.followUpQuestions)assert.ok(legacyText.includes(question));
});
