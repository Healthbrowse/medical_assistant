import test from 'node:test';
import assert from 'node:assert/strict';
import {renderEvidenceAssessment,validEvidenceAssessment} from '../dist/evidence-assessment-view.js';
import {renderAnswer} from '../dist/answer-view.js';

const assessment = {
  version:'evidence-assessment-v1',scope:'symptom-guidance',
  concepts:['itching','rash','pigmentation'],matchedConcepts:['itching','rash'],missingConcepts:['pigmentation'],
  selectedPassageCount:8,limited:false,answerBasis:'source_guidance',supportReview:'not_requested',
  withheldClaims:0,gaps:['cause','recovery_timeline']
};

function dom(t) {
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.attributes={};}
    append(...children){this.children.push(...children);}
    setAttribute(key,value){this.attributes[key]=value;}
    addEventListener(){}
    all(tag='*'){return [this,...this.children.flatMap(child=>child.all())].filter(child=>tag==='*'||child.tag===tag);}
  }
  const previous=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag)};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  return new Element('main');
}
const copy = root => root.all().map(node=>node.textContent||'').join('\n');

test('coverage view separates matched topics, source summaries and unresolved questions without confidence scores',t=>{
  const parent=dom(t);
  assert.equal(renderEvidenceAssessment(parent,{...assessment,diagnosticConfidence:.99,label:'Private narrative'}),true);
  const text=copy(parent);
  assert.match(text,/Matching source material for recognised symptom topics: itching, rash/);
  assert.match(text,/No matching source material was selected for: skin pigmentation changes/);
  assert.match(text,/HealthBrowse summaries of linked guidance/);
  assert.match(text,/Still unresolved: the cause of the symptoms and the recovery timeline/);
  assert.doesNotMatch(text,/99|confidence|Private narrative|passed automated/i);
  assert.equal(parent.all('details')[0].attributes['aria-label'],'Evidence and remaining gaps');
  assert.match(parent.all('summary')[0].textContent,/1 topic without a match/);
  assert.equal(parent.all('a').length,0,'the panel uses fixed status text, not supplied URLs');
});

test('automated AI review, withheld statements and bounded selection have separate visible states',t=>{
  const parent=dom(t);
  renderEvidenceAssessment(parent,{...assessment,answerBasis:'guidance_with_ai',supportReview:'completed',withheldClaims:1,limited:true});
  const text=copy(parent);
  assert.match(text,/included AI additions passed automated citation and claim-support checks/);
  assert.match(text,/1 proposed AI statement was left out/);
  assert.match(text,/source selection was limited/);
  assert.match(text,/Automated checks are not independent clinical validation/);
  const fallback=new parent.constructor('main');
  renderEvidenceAssessment(fallback,{...assessment,supportReview:'not_completed',withheldClaims:2});
  assert.match(copy(fallback),/claim-support review was not completed/);
  assert.doesNotMatch(copy(fallback),/passed automated/);
  const noAdditions=new parent.constructor('main');
  renderEvidenceAssessment(noAdditions,{...assessment,supportReview:'completed'});
  assert.match(copy(noAdditions),/no AI additions are included/);
  assert.doesNotMatch(copy(noAdditions),/included AI additions passed/);
});

test('malformed, out-of-scope or inconsistent assessment metadata is ignored',t=>{
  const parent=dom(t);
  for(const value of [undefined,{},
    {...assessment,version:'future'}, {...assessment,scope:'diagnosis'},
    {...assessment,concepts:['unknown']}, {...assessment,matchedConcepts:['rash','rash']},
    {...assessment,missingConcepts:['rash']}, {...assessment,missingConcepts:[]},
    {...assessment,selectedPassageCount:0}, {...assessment,selectedPassageCount:25},
    {...assessment,selectedPassageCount:'8'}, {...assessment,withheldClaims:-1},
    {...assessment,limited:'false'}, {...assessment,supportReview:'clinically_verified'},
    {...assessment,answerBasis:'diagnostic_prediction'}, {...assessment,gaps:['unknown']}
  ]) {
    assert.equal(validEvidenceAssessment(value),false);
    assert.equal(renderEvidenceAssessment(parent,value),false);
  }
  assert.equal(parent.children.length,0);
});

test('shared Browser and Buddy answer renderer places assessment after guidance and leaves other answers unchanged',t=>{
  const parent=dom(t);
  const answer={text:'Source-linked guidance.',symptomGuidance:true,evidenceAssessment:assessment,
    followUpQuestions:['When did this start?'],modelNotice:'Additional lookup completed.'};
  renderAnswer(parent,answer);
  assert.equal(parent.children[0].textContent,'Source-linked guidance.');
  const panel=parent.children.findIndex(node=>node.className==='evidence-assessment');
  assert.ok(panel>parent.children.findIndex(node=>node.className==='symptom-follow-up'));
  assert.ok(panel<parent.children.findIndex(node=>node.className==='model-notice'));
  for(const extra of [{symptomGuidance:false},{safety:'emergency'}]) {
    const other=new parent.constructor('main');renderAnswer(other,{...answer,...extra});
    assert.equal(other.all('details').length,0);
    assert.match(copy(other),/Source-linked guidance/);
  }
});
