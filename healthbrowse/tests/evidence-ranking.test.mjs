import test from 'node:test';
import assert from 'node:assert/strict';
import {rankEvidenceGraph,rankingFeatures,evidenceRankingVersion,evidenceRankingWeights,evidenceRankingStrategies} from '../server/evidence-graph.mjs';

const question='Symptoms: itching whole body, rashes, pigmentation on face and neck.';
const source=(id,text,extra={})=>({id,text,title:'Patient information',url:'https://medlineplus.gov/'+id+'.html',deck:3,...extra});
const compare=result=>({
  sources:result.sources.map(({id,graphCost,graphConcepts})=>({id,graphCost,graphConcepts})),
  paths:result.graph.paths,covered:result.graph.covered,uncovered:result.graph.uncovered,
  candidateCount:result.graph.candidateCount,nodeCount:result.graph.nodeCount,edgeCount:result.graph.edgeCount,truncated:result.graph.truncated
});

test('the equivalent direct strategy preserves Dijkstra costs, coverage, paths and tie order',()=>{
  const sources=[
    source('I','Pruritus is also called itching.'),source('R','Rashes are changes in skin appearance.'),
    source('P','Hypopigmentation and skin darkening are pigmentation descriptions.'),
    source('H','Background patient information.',{title:'Itching and rash',abstractOnly:true}),
    source('A','Light patches and skin lightening are colour descriptions.')
  ];
  for(const rows of [sources,[...sources].reverse(),[...sources.slice(2),...sources.slice(0,2)]]){
    for(const maxSources of [1,3,12]){
      const baseline=rankEvidenceGraph({question},{sources:rows},{maxSources});
      const direct=rankEvidenceGraph({question},{sources:rows},{strategy:'direct-v1',maxSources});
      assert.deepEqual(compare(direct),compare(baseline));
      assert.equal(direct.graph.algorithm,'direct-min-cost');
    }
  }
});

test('weighted ranking promotes a seek-care passage while retaining the original sources',()=>{
  const input={question:'I have itching and a rash. When should I seek medical care?'};
  const sources=[source('background','Itching and rash are skin symptoms described in patient information.'),
    source('care','For itching and a rash, seek a medical assessment if symptoms persist or concern you.')];
  const baseline=rankEvidenceGraph(input,{sources},{maxSources:1});
  const weighted=rankEvidenceGraph(input,{sources},{strategy:'weighted-v2',maxSources:1});
  assert.equal(baseline.sources[0].id,'background');
  assert.equal(weighted.sources[0].id,'care');
  assert.deepEqual(weighted.graph.covered,['itching','rash']);
  assert.equal(weighted.sources[0].text,sources[1].text);
  assert.equal(weighted.sources[0].url,sources[1].url);
  assert.equal(weighted.graph.ranking.version,evidenceRankingVersion);
  assert.equal(weighted.graph.strategy,'weighted-v2');
  assert.equal(weighted.graph.ranking.weightOrigin,'manual-heuristic');
  assert.equal(weighted.graph.ranking.trained,false);
  assert.equal(weighted.graph.ranking.calibrated,false);
  assert.deepEqual(weighted.graph.ranking.intentLabels,['seek-care']);
  const providerQuestion={question:'I have itching and rash. When should someone contact a health care provider?'};
  assert.deepEqual(rankEvidenceGraph(providerQuestion,{sources},{strategy:'weighted-v2'}).graph.ranking.intentLabels,['seek-care']);
  for(const text of [
    'Contact your health care provider if itching and rash persist.',
    'For itching and rash, you should see your health care provider.',
    'Contact a healthcare provider if itching and rash persist.'
  ]){
    const provider=source('provider',text);
    assert.equal(rankingFeatures(providerQuestion,provider).features.intentMiss,0,text);
    assert.equal(rankEvidenceGraph(providerQuestion,{sources:[sources[0],provider]},{strategy:'weighted-v2',maxSources:1}).sources[0].id,'provider');
  }
  assert.deepEqual(rankEvidenceGraph({question:providerQuestion.question.replace('health care','healthcare')},{sources},{strategy:'weighted-v2'}).graph.ranking.intentLabels,['seek-care']);
});

test('fixed distribution and concept coverage features distinguish otherwise equal matches',()=>{
  const input={question:'I have itching all over and a rash on my face.'};
  const sources=[source('general','Itching and a rash are symptoms that can occur together.'),
    source('distribution','Itching may affect the whole body, and a rash can affect the face.')];
  const result=rankEvidenceGraph(input,{sources},{strategy:'weighted-v2',maxSources:1});
  assert.equal(result.sources[0].id,'distribution');
  const covered=rankEvidenceGraph({question:'Symptoms: itching and rash.'},{sources:[
    source('one','Itching is described as an uncomfortable skin sensation.'),
    source('both','Itching and rash may occur together and require further assessment.')
  ]},{strategy:'weighted-v2',maxSources:1});
  assert.equal(covered.sources[0].id,'both');
  assert.deepEqual(covered.graph.uncovered,[]);
});

test('duration questions and timing reports do not become treatment or care requests',()=>{
  const sources=[source('care','Seek medical assessment for itching and rash that persist.'),
    source('outlook','Itching and rash may persist, improve or return; the course depends on the cause.')];
  const outlook=rankEvidenceGraph({question:'I have itching and a rash. What can I expect, and how long may it last?'},{sources},{strategy:'weighted-v2'});
  assert.deepEqual(outlook.graph.ranking.intentLabels,['outlook']);
  const report=rankEvidenceGraph({question:'I have itching and a rash since last week.'},{sources},{strategy:'weighted-v2'});
  assert.deepEqual(report.graph.ranking.intentLabels,[]);
});

test('negated or excluded body sites do not become affirmative context features',()=>{
  const facial=source('face','Itching and rash may affect the face.'),arms=source('arms','Itching and rash may affect the arms.');
  for(const question of [
    'I have itching and a rash on my arms, not on my face.',
    'I have itching and a rash on my arms. My face is not affected.',
    'I have itching and a rash on my arms; the face is spared.',
    'I have itching and rash, not on the face but on my arms.'
  ]){
    assert.equal(rankingFeatures({question},arms).features.contextMiss,0,question);
    assert.equal(rankingFeatures({question},facial).features.contextMiss,1,question);
    const result=rankEvidenceGraph({question},{sources:[facial,arms]},{strategy:'weighted-v2',maxSources:1});
    assert.equal(result.sources[0].id,'arms',question);
  }
  const generalized='I have itching and rash all over except my face.';
  const body=source('body','Itching and rash may affect the whole body.');
  assert.equal(rankingFeatures({question:generalized},body).features.contextMiss,0);
  assert.equal(rankingFeatures({question:generalized},facial).features.contextMiss,1);
  const uncertain='I have itching and rash, but not on my face or neck.';
  assert.equal(rankingFeatures({question:uncertain},facial).features.contextMiss,0,'excluded-only sites add no distribution feature');
});

test('offline feature vectors reproduce the actual weighted path cost with bounded overrides',()=>{
  const input={question},candidate=source('P','Itchy skin, a rash and skin lightening on the face may be discussed during assessment.',{abstractOnly:true});
  const weights={alternateTerm:7,textMention:9,contextMiss:3,coverageMiss:4};
  const features=rankingFeatures(input,candidate,{weights});
  const ranked=rankEvidenceGraph(input,{sources:[candidate]},{strategy:'weighted-v2',weights});
  const applied={...evidenceRankingWeights,...weights};
  const dot=Object.entries(features.features).reduce((sum,[key,value])=>sum+value*applied[key],0);
  assert.equal(features.cost,dot);
  assert.equal(features.cost,ranked.sources[0].graphCost);
  assert.ok(features.routes.length>=3);
  assert.deepEqual(Object.keys(features.features),Object.keys(evidenceRankingWeights));
  assert.ok(Object.values(features.features).every(value=>Number.isFinite(value)&&value>=0&&value<=1));
  assert.equal(ranked.graph.ranking.weightOrigin,'experimental-override');
  assert.equal(evidenceRankingWeights.alternateTerm,15);
  assert.ok(Object.isFrozen(evidenceRankingWeights));
});

test('unknown, unbounded or negative weights cannot enter the ranker',()=>{
  const input={question},evidence={sources:[source('I','Itching can affect different areas of skin.')]};
  for(const value of [-1,NaN,Infinity,'30',1001]){
    assert.throws(()=>rankEvidenceGraph(input,evidence,{strategy:'weighted-v2',weights:{intentMiss:value}}),/weights/);
    assert.throws(()=>rankingFeatures(input,evidence.sources[0],{weights:{intentMiss:value}}),/weights/);
  }
  for(const weights of [null,[],{unknown:1}])assert.throws(()=>rankingFeatures(input,evidence.sources[0],{weights}),/weights/);
  assert.throws(()=>rankEvidenceGraph(input,evidence,{strategy:'learned'}),/Unknown/);
  assert.throws(()=>rankEvidenceGraph(input,evidence,{strategy:'direct-v1',weights:{intentMiss:0}}),/Baseline/);
  assert.throws(()=>rankEvidenceGraph(input,evidence,{strategy:'dijkstra-v1',weights:{primaryTerm:0}}),/Baseline/);
});

test('all strategies retain query negation, privacy, emergency and document guards',()=>{
  const evidence={sources:[source('I','Itching and a rash can occur on the skin.')]};
  for(const strategy of evidenceRankingStrategies){
    const negated=rankEvidenceGraph({question:'I have itching but no rash.'},evidence,{strategy});
    assert.deepEqual(negated.graph.concepts.map(c=>c.id),['itching']);
    for(const input of [{question:'My name is Jane Smith. I have itching.'},
      {question:'I have a rash and trouble breathing.'},{question,attachments:[{}]}]){
      assert.equal(rankEvidenceGraph(input,evidence,{strategy}),evidence);
      assert.deepEqual(rankingFeatures(input,evidence.sources[0]).routes,[]);
    }
    const document={...evidence,documentMode:true};
    assert.equal(rankEvidenceGraph({question},document,{strategy}),document);
    const privateQuestion='I have itching and a rash after using my purple-bottle shampoo.';
    const result=rankEvidenceGraph({question:privateQuestion},evidence,{strategy});
    assert.doesNotMatch(JSON.stringify(result.graph),/purple|shampoo|medlineplus|Patient information/);
    assert.equal(result.graph.diagnosis,undefined);
    assert.match(result.graph.costMeaning,/not diagnostic probability/);
  }
});

test('strategy experiments use identical admission budgets and do not promote unseen candidates',()=>{
  const input={question:'I have itching. When should I seek medical care?'};
  const sources=[...Array.from({length:72},(_,i)=>source('I'+i,'Itching is an uncomfortable skin sensation.')),
    source('beyond-budget','Seek medical care for itching that persists or concerns you.')];
  const results=evidenceRankingStrategies.map(strategy=>rankEvidenceGraph(input,{sources},{strategy}));
  assert.ok(results.every(result=>result.graph.candidateCount===72&&result.graph.truncated));
  assert.ok(results.every(result=>!result.sources.some(s=>s.id==='beyond-budget')));
  assert.deepEqual(results.map(result=>result.sources.map(s=>s.id)),[results[0].sources.map(s=>s.id),results[0].sources.map(s=>s.id),results[0].sources.map(s=>s.id)]);
});

test('unconnected or historical passages remain explicit gaps with no synthetic support',()=>{
  const evidence={sources:[source('old','Itching and rash are discussed here.',{historical:true}),source('unrelated','This source describes heart anatomy.')]};
  for(const strategy of evidenceRankingStrategies){
    const result=rankEvidenceGraph({question},evidence,{strategy});
    assert.deepEqual(result.sources,[]);
    assert.deepEqual(result.graph.uncovered,['itching','rash','pigmentation']);
  }
  assert.deepEqual(rankingFeatures({question},evidence.sources[0]),{cost:null,features:null,routes:[]});
});
