import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {rankEvidenceGraph,evidenceRankingVersion,evidenceRankingWeights} from '../server/evidence-graph.mjs';
import {symptomConcepts} from '../dist/symptom-concepts.js';

export const rankingStrategies=Object.freeze(['dijkstra-v1','direct-v1','weighted-v2']);
export const digest=value=>createHash('sha256').update(value).digest('hex');
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
export const sourceFingerprint=source=>digest(JSON.stringify(stable(source)));
const mean=values=>values.length?values.reduce((total,value)=>total+value,0)/values.length:null;
const round=value=>value===null?null:Math.round(value*1e6)/1e6;

export function rankingMetrics(selectedIds,grades,k){
  const selected=selectedIds.slice(0,k),values=Object.values(grades);
  const dcg=items=>items.reduce((total,grade,index)=>total+(2**grade-1)/Math.log2(index+2),0);
  const ideal=dcg([...values].sort((a,b)=>b-a).slice(0,k));
  const relevant=values.filter(value=>value>=2).length;
  return {ndcgAtK:ideal?dcg(selected.map(id=>grades[id]??0))/ideal:null,
    recallAtK:relevant?selected.filter(id=>(grades[id]??0)>=2).length/relevant:null};
}

export function loadDevelopmentCases(root=new URL('../',import.meta.url)){
  const fixturePath=new URL('inference/retrieval-ranking/development-cases.json',root);
  const raw=readFileSync(fixturePath),fixture=JSON.parse(raw);
  if(fixture.schemaVersion!==1||fixture.humanReviewed!==false||fixture.trainingAllowed!==false)
    throw Error('Expected explicitly unreviewed development fixtures');
  const snapshot=readFileSync(new URL(fixture.sourceSnapshot.path,root));
  if(digest(snapshot)!==fixture.sourceSnapshot.sha256)throw Error('Source snapshot changed; rebuild and review the development cases');
  const feed=JSON.parse(snapshot),sources={};
  for(const [id,reference] of Object.entries(fixture.sourceRefs)){
    const topic=feed.topics.find(row=>row.title===reference.topic);
    const passage=topic?.knowledge.find(row=>row.id===reference.passageId);
    if(!passage)throw Error('Missing referenced source '+id);
    sources[id]={id,text:passage.text,title:topic.title+' · MedlinePlus',heading:passage.heading||'',
      url:topic.url,deck:passage.deck,overview:passage.overview,sourcePassageId:passage.id,
      date:'MedlinePlus feed snapshot · '+feed.feedDate};
  }
  const cases=fixture.cases.map(row=>{
    if(new Set(row.candidates).size!==row.candidates.length||row.candidates.some(id=>!sources[id])||
      row.candidates.some(id=>!Number.isInteger(row.grades[id])||row.grades[id]<0||row.grades[id]>3)||
      Object.keys(row.grades).some(id=>!row.candidates.includes(id)))throw Error('Invalid development labels for '+row.id);
    return {...row,input:{question:row.question,role:'General',mode:'search'},sources:row.candidates.map(id=>({...sources[id]}))};
  });
  return {fixture,cases,fixtureSha256:digest(raw)};
}

function orderings(row,permutations){
  const sources=row.sources,orders=[sources];
  if(permutations>1)orders.push([...sources].reverse());
  if(permutations>2)orders.push([...sources.slice(1),sources[0]]);
  if(permutations>3)orders.push([...sources].sort((a,b)=>digest(row.id+':'+a.id).localeCompare(digest(row.id+':'+b.id))));
  const seen=new Set();
  return orders.filter(order=>{const key=order.map(source=>source.id).join('|');if(seen.has(key))return false;seen.add(key);return true;});
}

export function evaluateRankingCases(cases,{strategies=rankingStrategies,weights=evidenceRankingWeights,permutations=4}={}){
  if(!Array.isArray(cases)||!cases.length)throw Error('Expected ranking cases');
  const rows=[],latencies=Object.fromEntries(strategies.map(strategy=>[strategy,[]]));
  for(const row of cases){
    const concepts=symptomConcepts(row.input.question).map(concept=>concept.id),k=row.maxSources??3;
    if(!concepts.length)throw Error('Case outside the supported symptom vocabulary: '+row.id);
    for(const [order,sources] of orderings(row,permutations).entries()){
      const outputs={};
      for(const strategy of strategies){
        const started=performance.now();
        const ranked=rankEvidenceGraph(row.input,{sources},{maxSources:k,strategy,...(strategy==='weighted-v2'?{weights}:{})});
        latencies[strategy].push(performance.now()-started);
        if(!ranked.graph)throw Error('Case did not reach the graph: '+row.id);
        const ids=ranked.sources.map(source=>source.id),metrics=rankingMetrics(ids,row.grades,k);
        outputs[strategy]={selectedIds:ids,...metrics,conceptCoverage:ranked.graph.covered.length/concepts.length,
          covered:ranked.graph.covered,uncovered:ranked.graph.uncovered};
        if(row.expectedUncovered&&JSON.stringify([...row.expectedUncovered].sort())!==JSON.stringify([...ranked.graph.uncovered].sort()))
          throw Error('Unexpected concept gap for '+row.id+' / '+strategy);
      }
      if(outputs['dijkstra-v1']&&outputs['direct-v1']&&JSON.stringify(outputs['dijkstra-v1'])!==JSON.stringify(outputs['direct-v1']))
        throw Error('Direct scoring differs from Dijkstra on '+row.id+' / order '+order);
      rows.push({caseId:row.id,order,k,results:outputs});
    }
  }
  const summary=Object.fromEntries(strategies.map(strategy=>{
    const outputs=cases.map(candidate=>{
      const variants=rows.filter(row=>row.caseId===candidate.id).map(row=>row.results[strategy]);
      return {ndcgAtK:mean(variants.map(row=>row.ndcgAtK).filter(value=>value!==null)),
        recallAtK:mean(variants.map(row=>row.recallAtK).filter(value=>value!==null)),
        conceptCoverage:mean(variants.map(row=>row.conceptCoverage))};
    }),times=latencies[strategy].sort((a,b)=>a-b);
    return [strategy,{cases:cases.length,orderVariants:rows.length,
      meanNdcgAtK:round(mean(outputs.map(row=>row.ndcgAtK).filter(value=>value!==null))),
      meanRecallAtK:round(mean(outputs.map(row=>row.recallAtK).filter(value=>value!==null))),
      meanConceptCoverage:round(mean(outputs.map(row=>row.conceptCoverage))),
      p95LocalRankingMs:round(times[Math.max(0,Math.ceil(times.length*.95)-1)])}];
  }));
  return {schemaVersion:1,rankingVersion:evidenceRankingVersion,weights:{...weights},summary,rows,
    baselineDirectEquivalent:strategies.includes('dijkstra-v1')&&strategies.includes('direct-v1')?true:null,
    metricsAveraging:'Macro-average across cases after averaging each case over its distinct candidate-order variants.',
    interpretation:'Development relevance judgments and concept mentions only. No entailment, diagnostic probability, clinical accuracy, or external generalisation is measured.'};
}

export function makeReviewPacket({fixture,cases,fixtureSha256}){
  return {schemaVersion:1,purpose:'retrieval-relevance-training',labelProvenance:'pending-human-review',
    fixtureSha256,sourceSnapshot:fixture.sourceSnapshot,
    instructions:'Independently review every candidate and its reuse rights. Grades: 0 irrelevant; 1 topical background; 2 useful partial answer; 3 direct answer. Assign entire related families and source pages to one split. This packet reuses sources, so additional independent source families are needed for a disjoint train/validation/test dataset.',
    cases:cases.map(row=>({id:row.id,family:row.family,split:'unassigned',input:row.input,maxSources:row.maxSources,sources:row.sources,
      review:{status:'pending',reviewerId:'',reviewedAt:'',reference:''},
      judgments:row.sources.map(source=>({sourceId:source.id,sourceSha256:sourceFingerprint(source),grade:null,rationale:''})),
      licenseReviews:row.sources.map(source=>({sourceId:source.id,sourceSha256:sourceFingerprint(source),status:'pending',
        license:'',policyUrl:fixture.sourceSnapshot.licensePolicyUrl,reviewerId:'',reviewedAt:'',reference:''}))}))};
}
