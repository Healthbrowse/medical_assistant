import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceIntents} from '../dist/query-understanding.js';
import {guidelineEvidence} from '../server/literature-guidelines.mjs';
import {prepareCitedReview,applyCitedReview,presentCited} from '../server/model-cited.mjs';

// Public synthetic passages: tests check retrieval, scope and rejection, not
// whether a language model has independently learned clinical facts.
const questions=[
 ['Treatment of scabies',['treatment']],
 ['What can I eat during scabies treatment?',['treatment','nutrition']],
 ['Diet and nutrition for scabies',['nutrition']],
 ['What foods should I avoid when I have scabies?',['nutrition','prevention']],
 ['What vegetarian meals provide enough protein?',['nutrition']],
 ['How can diet, exercise and sleep improve general wellness?',['nutrition','wellness']],
 ['What symptoms can scabies cause?',['symptoms']],
];
test('intent detection preserves treatment, nutrition, symptom and general wellness facets',()=>{
 for(const [question,intents] of questions){
  const found=evidenceIntents(question);
  for(const name of intents)assert.ok(found.includes(name),question+' missing '+name);
 }
 assert.ok(!evidenceIntents('What is scabies?').includes('nutrition'));
 assert.ok(!evidenceIntents('What is scabies?').includes('treatment'));
});

function page(url){
 const mapping=[
  [/clinical-care/, 'Clinical Care of Scabies','Treatment options',
   'Permethrin cream is a medicine used to treat scabies mites when prescribed by a qualified healthcare professional.'],
  [/scabies\/treatment/, 'Treatment of Scabies','Treatment overview',
   'A healthcare professional may prescribe scabicides to treat scabies.'],
  [/scabies\/prevention/, 'Preventing Scabies','Prevention',
   'Treating close household contacts together and cleaning clothing can reduce the spread of scabies.'],
  [/medlineplus\.gov\/nutrition/, 'Nutrition','Healthy eating',
   'A healthy balanced diet can include vegetables, fruit, pulses and whole-grain foods.'],
  [/healthy-diet/, 'Healthy diet','Healthy eating',
   'Eating a variety of nutritious foods contributes to a balanced healthy diet.'],
  [/vegetarian-diet/, 'The vegetarian diet','Healthy eating',
   'A vegetarian diet can include beans, lentils, whole grains and vegetables.'],
  [/physical-activity/, 'Physical activity','Overview',
   'Regular physical activity can support general health and wellbeing.']
 ];
 const [,title,heading,claim]=mapping.find(([pattern])=>pattern.test(url))||[null,'Unknown','Overview','The evidence source was not recognized.'];
 return '<html><head><link rel="canonical" href="'+url+'"></head><body>'+
  '<main><h1>'+title+'</h1><nav><p>Join our newsletter to read more.</p></nav>'+
  '<h2>'+heading+'</h2>'+
  // Include only list items: p-only extractors must fail this regression.
  '<ul><li>'+claim+'</li></ul></main></body></html>';
}
const request=async url=>page(url);

test('scabies treatment plus nutrition selects condition-specific and general diet references',async()=>{
 const r=await guidelineEvidence({terms:'scabies nutrition treatment',subject:'Scabies',
  intents:['treatment','nutrition'],assets:{},request});
 assert.ok(r.searches.some(url=>url.includes('/scabies/treatment/')||url.includes('/scabies/hcp/clinical-care/')));
 assert.ok(r.searches.some(url=>url.includes('/nutrition.html')||url.includes('/healthy-diet')));
 assert.ok(r.sources.some(s=>s.title.includes('Scabies')));
 assert.ok(r.sources.some(s=>/nutrition|diet/i.test(s.title)));
 assert.ok(r.sources.some(s=>s.extracted_findings.some(f=>/Permethrin cream/.test(f.text))));
 assert.ok(r.sources.some(s=>s.extracted_findings.some(f=>/balanced diet|nutritious foods/.test(f.text))));
 assert.doesNotMatch(JSON.stringify(r.sources),/Join our newsletter/);
});

test('scabies treatment alone does not retrieve unrelated diet advice',async()=>{
 const r=await guidelineEvidence({terms:'scabies',subject:'Scabies',intents:['treatment'],assets:{},request});
 assert.ok(r.searches.some(url=>url.includes('/scabies/treatment/')));
 assert.ok(r.searches.every(url=>!url.includes('nutrition.html')&&!url.includes('vegetarian-diet')));
});

test('general wellness and vegetarian questions retrieve nutrition or activity evidence, not scabies',async()=>{
 for(const [terms,intents] of [
  ['vegetarian diet protein',['nutrition']],
  ['healthy diet exercise and sleep',['nutrition','wellness']],
  ['general wellness physical activity',['wellness']]
 ]){
  const r=await guidelineEvidence({terms,intents,assets:{},request});
  assert.ok(r.searches.length>0,terms);
  assert.ok(r.searches.every(url=>!url.includes('/scabies/')),terms);
  assert.ok(r.sources.length>0,terms);
 }
 const wellness=await guidelineEvidence({terms:'general wellness physical activity',intents:['wellness'],assets:{},request});
 assert.ok(wellness.sources.some(s=>/Physical activity/.test(s.title)));
});

const answerInput={topic:'Scabies',question:'Treatment of scabies and what can I eat?',
 role:'General reader',mode:'search',deck:0};
const evidence={topic:'Scabies',style:'General',sources:[
 {id:'S1',title:'Treatment of Scabies',url:'https://www.cdc.gov/scabies/treatment/',
  heading:'Treatment overview',scopeTerms:[],text:'Scabies treatment involves prescribed scabicides and measures to avoid reinfestation.'},
 {id:'S2',title:'Nutrition',url:'https://medlineplus.gov/nutrition.html',
  heading:'Healthy eating',scopeTerms:[],text:'A balanced diet includes a variety of vegetables, fruits, beans and whole grains.'}
]};

test('an unsupported food-as-cure claim is withheld, with private-data-free rejection counts',()=>{
 const prepared={evidence,overviewDecks:[],briefGeneral:false};
 const input={...answerInput,question:'Can garlic cure scabies? What can I eat?'};
 const draft={answer:[{text:'Eating garlic cures scabies.',sources:['S2']}]};
 const check=prepareCitedReview(draft,prepared,input);
 assert.equal(check.claims.length,1);
 const result=applyCitedReview({checks:[{id:check.claims[0].id,verdict:'unsupported',sources:[]}]},check,prepared,input);
 assert.equal(result.answer.length,0);
 assert.equal(result.rejectionCounts.unsupported_claim,1);
 const presented=presentCited(result,prepared,input,'test');
 assert.doesNotMatch(presented.answer.text,/garlic cures scabies/i);
 assert.equal(presented.validation.rejectionCounts.unsupported_claim,1);
 const bad=prepareCitedReview({answer:[{text:'A balanced diet is useful.',sources:['INVENTED']}]},prepared,input);
 assert.equal(bad.rejectionCounts.unknown_source,1);
});

test('source-only recovery keeps distinct treatment and nutrition passages without invented synthesis',()=>{
 const prepared={evidence,overviewDecks:[],briefGeneral:false};
 const r=presentCited({answer:[],rejectionCounts:{empty_draft:1}},prepared,answerInput,'test');
 const text=r.answer.blocks.map(x=>x.text).join('\n');
 assert.match(text,/scabicides/);
 assert.match(text,/vegetables/);
 assert.equal(r.answer.generation,undefined);
 assert.equal(r.validation.rejectionCounts.empty_draft,1);
});
