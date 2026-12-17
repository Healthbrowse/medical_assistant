import test from 'node:test';
import assert from 'node:assert/strict';
import {symptomConcepts,isSymptomReport} from '../dist/symptom-concepts.js';
import {boundedDijkstra,graphRetrievalEnabled,rankEvidenceGraph} from '../server/evidence-graph.mjs';

const question = 'Symptoms: itching whole body, rashes, pigmentation on face and neck.';
const source = (id,text,extra={}) => ({id,text,title:'Patient information',url:'https://medlineplus.gov/'+id+'.html',deck:3,...extra});
const ids = value => symptomConcepts(value).map(concept => concept.id);

test('list-style and personal symptom reports retain separate public concepts',()=>{
  assert.deepEqual(ids(question),['itching','rash','pigmentation']);
  assert.deepEqual(ids('I have pruritus and a rash, with dark patches on my neck.'),['itching','rash','pigmentation']);
  assert.equal(isSymptomReport(question),true);
  assert.equal(isSymptomReport('I have itching'),true);
  assert.equal(isSymptomReport('I am itchy'),true);
  assert.equal(isSymptomReport('Itching all over my body'),true);
  assert.equal(isSymptomReport('I have a question about itching'),false);
  assert.equal(isSymptomReport('I have a question about itching and rash.'),false);
  assert.equal(isSymptomReport('What causes itching and rashes?'),false);
  assert.equal(isSymptomReport('Explain hyperpigmentation'),false);
  assert.deepEqual(ids('Explain diabetes'),[]);
  assert.deepEqual(ids('hypopigmentation'),['pigmentation']);
});

test('straightforward negation does not add unreported symptom concepts',()=>{
  assert.deepEqual(ids('I have itching but no rash.'),['itching']);
  assert.deepEqual(ids('No rash or itching. Pigmentation on my face.'),['pigmentation']);
  assert.deepEqual(ids('No rash, but I have itching.'),['itching']);
  assert.deepEqual(ids('Symptoms: itching, no rash, pigmentation.'),['itching','pigmentation']);
  assert.deepEqual(ids('Rash is absent; itching is present.'),['itching']);
  assert.deepEqual(ids('I do not have a rash. My skin is itchy.'),['itching']);
  assert.deepEqual(ids('No rash earlier. I have a rash now.'),['rash']);
});

test('Dijkstra chooses the lowest total cost rather than the cheapest first hop',()=>{
  const graph={nodes:['query','a','b','passage'],edges:[
    {from:'query',to:'a',cost:2},{from:'query',to:'b',cost:4},
    {from:'a',to:'passage',cost:6},{from:'b',to:'passage',cost:1}
  ]};
  const result=boundedDijkstra(graph,'query');
  assert.equal(result.distances.get('passage'),5);
  assert.deepEqual(result.paths.get('passage'),['query','b','passage']);
  assert.equal(result.truncated,false);
});

test('zero-cost cycles terminate and equal paths resolve deterministically',()=>{
  const graph={nodes:['q','a','b','p','unreachable'],edges:[
    {from:'q',to:'b',cost:1},{from:'q',to:'a',cost:1},
    {from:'a',to:'b',cost:0},{from:'b',to:'a',cost:0},
    {from:'a',to:'p',cost:1},{from:'b',to:'p',cost:1}
  ]};
  const result=boundedDijkstra(graph,'q');
  assert.deepEqual(result.paths.get('p'),['q','a','p']);
  assert.equal(result.distances.has('unreachable'),false);
  assert.equal(result.settledCount,4);
});

test('invalid weights, missing nodes and oversized graphs fail explicitly',()=>{
  for(const cost of [-1,Infinity,NaN,'2'])assert.throws(()=>boundedDijkstra({nodes:['a','b'],edges:[{from:'a',to:'b',cost}]},'a'),/finite nonnegative/);
  assert.throws(()=>boundedDijkstra({nodes:['a'],edges:[{from:'a',to:'missing',cost:1}]},'a'),/existing nodes/);
  assert.throws(()=>boundedDijkstra({nodes:['a','b'],edges:[]},'a',{maxNodes:1}),/budget/);
  assert.throws(()=>boundedDijkstra({nodes:['a'],edges:[]},'missing'),/Unknown graph start/);
});

test('settled and cost budgets never expose tentative paths as completed results',()=>{
  const graph={nodes:['q','a','p'],edges:[{from:'q',to:'a',cost:1},{from:'q',to:'p',cost:10},{from:'a',to:'p',cost:1}]};
  const stopped=boundedDijkstra(graph,'q',{maxSettled:1});
  assert.equal(stopped.truncated,true);
  assert.deepEqual([...stopped.distances],[['q',0]]);
  assert.equal(stopped.paths.has('p'),false);
  const cutoff=boundedDijkstra(graph,'q',{maxCost:1});
  assert.equal(cutoff.cutoffReached,true);
  assert.equal(cutoff.distances.has('a'),true);
  assert.equal(cutoff.distances.has('p'),false);
});

test('graph selection reserves evidence for every reported concept',()=>{
  const sources=[...Array.from({length:15},(_,i)=>source('S'+i,'Itching can affect different areas of skin.')),
    source('R','Rashes vary in appearance and distribution.'),source('P','Pigmentation changes describe changes in skin colour.',{abstractOnly:true}),
    source('U','This unrelated source describes heart anatomy.')];
  const evidence={sources,retrieval:{providers:[{name:'Fixture',status:'available'}]}};
  const result=rankEvidenceGraph({question},evidence,{maxSources:3});
  assert.equal(result.sources.length,3);
  assert.deepEqual(result.graph.covered,['itching','rash','pigmentation']);
  assert.deepEqual(result.graph.uncovered,[]);
  assert.ok(result.sources.some(s=>s.id==='P'));
  assert.ok(result.sources.some(s=>s.id==='R'));
  assert.ok(result.sources.every(s=>Number.isFinite(s.graphCost)&&s.graphCost>=0));
  assert.ok(result.graph.paths.every(route=>route.path[0]==='concept:'+route.concept));
  assert.equal(result.retrieval,evidence.retrieval);
  assert.equal(sources[0].graphCost,undefined);
  assert.equal(result.sources.find(s=>s.id==='P').text,sources.find(s=>s.id==='P').text);
});

test('alias paths retain the original source and do not introduce a diagnosis',()=>{
  const evidence={sources:[source('S1','Pruritus is the term used for itching.'),source('S2','Rashes describe changes in skin appearance.')]};
  const result=rankEvidenceGraph({question},evidence);
  assert.deepEqual(result.graph.uncovered,['pigmentation']);
  assert.ok(result.graph.paths.some(route=>route.concept==='itching'));
  assert.ok(result.sources.every(s=>evidence.sources.some(original=>original.id===s.id&&original.url===s.url&&original.text===s.text)));
  assert.ok(!JSON.stringify(result.graph).includes('face and neck'));
  assert.equal(result.graph.diagnosis,undefined);
});

test('no connected evidence gives explicit uncovered concepts and no invented source',()=>{
  const result=rankEvidenceGraph({question},{sources:[source('U','A source about lung anatomy.')]});
  assert.deepEqual(result.sources,[]);
  assert.deepEqual(result.graph.uncovered,['itching','rash','pigmentation']);
  assert.deepEqual(result.graph.paths,[]);
});

test('graph diagnostics contain only public concepts, and blocked input and documents remain outside the pilot',()=>{
  const evidence={sources:[source('S1','Itching may have several causes.')]};
  const result=rankEvidenceGraph({question:'I have itching after using my private secret-colour soap.'},evidence);
  assert.ok(result.graph);
  assert.doesNotMatch(JSON.stringify(result.graph),/private|secret-colour|soap/);
  for(const input of [{question:'My name is Jane Smith. I have itching.'},{question:'Email jane@example.org about my rash.'},
    {question:'I have trouble breathing and a rash.'},{question:'Explain diabetes'},{question,attachments:[{}]}])
    assert.equal(rankEvidenceGraph(input,evidence),evidence);
  const document={...evidence,documentMode:true};assert.equal(rankEvidenceGraph({question},document),document);
});

test('large candidate sets remain bounded while preserving concept diversity',()=>{
  const sources=[...Array.from({length:150},(_,i)=>source('S'+i,'Itching is a symptom affecting skin.')),
    source('R','A rash can have many appearances.'),source('P','Pigmentation may change skin colour.')];
  const result=rankEvidenceGraph({question},{sources});
  assert.equal(result.graph.truncated,true);
  assert.ok(result.graph.nodeCount<=256&&result.graph.edgeCount<=2048);
  assert.deepEqual(result.graph.covered,['itching','rash','pigmentation']);
});

test('pilot needs explicit flag and never enables production or unrelated preview branches',()=>{
  assert.equal(graphRetrievalEnabled({HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'true'}),true);
  for(const env of [{HEALTHBROWSE_ENV:'production',EVIDENCE_GRAPH_ENABLED:'true'},
    {HEALTHBROWSE_ENV:'staging'},{HEALTHBROWSE_ENV:'staging',EVIDENCE_GRAPH_ENABLED:'false'},
    {HEALTHBROWSE_ENV:'preview',EVIDENCE_GRAPH_ENABLED:'true'}])assert.equal(graphRetrievalEnabled(env),false);
  const previous=globalThis.HEALTHBROWSE_BUILD_BRANCH;
  try{
    for(const branch of ['staging','feat/staging-evidence-graph-20261207']){
      globalThis.HEALTHBROWSE_BUILD_BRANCH=branch;
      assert.equal(graphRetrievalEnabled({HEALTHBROWSE_ENV:'preview',EVIDENCE_GRAPH_ENABLED:'true'}),true);
      assert.equal(graphRetrievalEnabled({HEALTHBROWSE_ENV:'production',EVIDENCE_GRAPH_ENABLED:'true'}),false);
    }
    globalThis.HEALTHBROWSE_BUILD_BRANCH='feat/unrelated';
    assert.equal(graphRetrievalEnabled({HEALTHBROWSE_ENV:'preview',EVIDENCE_GRAPH_ENABLED:'true'}),false);
  }finally{if(previous===undefined)delete globalThis.HEALTHBROWSE_BUILD_BRANCH;else globalThis.HEALTHBROWSE_BUILD_BRANCH=previous;}
});
