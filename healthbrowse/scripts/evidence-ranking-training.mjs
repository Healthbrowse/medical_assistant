import {rankingFeatures,evidenceRankingVersion,evidenceRankingWeights,rankEvidenceGraph} from '../server/evidence-graph.mjs';
import {inspectQuery} from '../dist/clinical-engine.js';
import {digest,sourceFingerprint,rankingMetrics,evaluateRankingCases} from './evidence-ranking-evaluation.mjs';

const fields=Object.keys(evidenceRankingWeights),partitions=['train','validation','test'];
const normalized=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const nonempty=value=>typeof value==='string'&&value.trim().length>0&&value.length<=500;
const mean=values=>values.length?values.reduce((total,value)=>total+value,0)/values.length:0;
const reviewComplete=value=>value?.status==='approved'&&nonempty(value.reviewerId)&&nonempty(value.reference)&&
  typeof value.reviewedAt==='string'&&/^\d{4}-\d{2}-\d{2}(?:T.*Z)?$/.test(value.reviewedAt)&&Number.isFinite(Date.parse(value.reviewedAt));
function publicURL(value){
  try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port)return url;}catch{}
  throw Error('Expected a public HTTPS source or policy URL');
}
function sourcePage(value){const url=publicURL(value);return url.origin.replace('://www.','://')+url.pathname.replace(/\/$/,'');}

// The attestations are supplied by the review team. This validates their format
// and consistency; it cannot authenticate the reviewer or replace that review.
export function validateReviewedRankingDataset(dataset){
  if(dataset?.schemaVersion!==1||dataset.purpose!=='retrieval-relevance-training'||dataset.labelProvenance!=='human-reviewed')
    throw Error('Training requires independently human-reviewed relevance labels; development fixtures and pending review packets are not training data');
  if(!Array.isArray(dataset.cases)||dataset.cases.length<4||dataset.cases.length>2000)throw Error('Expected 4–2000 reviewed cases, with all three disjoint splits');
  const splits={train:[],validation:[],test:[]},ids=new Set(),owners=new Map(),nearIndex=new Map();
  let reviewedSources=0,passageCharacters=0;
  function own(key,split){const previous=owners.get(key);if(previous&&previous!==split)throw Error('Cross-split leakage: '+key.slice(0,100));owners.set(key,split);}
  function textOwnership(text,split){
    passageCharacters+=text.length;
    if(passageCharacters>4*1024*1024)throw Error('Reviewed source passages exceed the 4 MiB offline comparison bound');
    const value=normalized(text),words=value.split(' '),key='passage:'+digest(value),previous=owners.get(key);
    own(key,split);if(previous===split)return;
    if(words.length<25)return;
    const shingles=new Set(words.slice(0,-3).map((_,index)=>words.slice(index,index+4).join(' '))),near=new Set();
    for(const shingle of shingles)for(const [owner,records] of nearIndex.get(shingle)||[])
      if(owner!==split)for(const record of records)near.add(record);
    for(const record of near){
      let overlap=0;for(const shingle of shingles)if(record.shingles.has(shingle))overlap++;
      if(overlap/(shingles.size+record.shingles.size-overlap)>=.85)throw Error('Cross-split leakage: near-duplicate source passage');
    }
    const record={split,shingles};
    for(const shingle of shingles){
      if(!nearIndex.has(shingle))nearIndex.set(shingle,new Map());
      const owners=nearIndex.get(shingle);if(!owners.has(split))owners.set(split,new Set());owners.get(split).add(record);
    }
  }
  for(const row of dataset.cases){
    if(!nonempty(row.id)||ids.has(row.id)||!nonempty(row.family)||!partitions.includes(row.split))throw Error('Cases require unique IDs, an assigned family and train/validation/test split');
    ids.add(row.id);
    if(!reviewComplete(row.review))throw Error('Incomplete human review for '+row.id);
    if(typeof row.input?.question!=='string'||row.input.question.length>1600||inspectQuery(row.input.question)!=='ok'||
       row.input.attachments||row.input.documentMode||!['General','General reader'].includes(row.input.role))throw Error('Expected a public, supported General question for '+row.id);
    if(!Number.isInteger(row.maxSources)||row.maxSources<1||row.maxSources>24||!Array.isArray(row.sources)||row.sources.length<2||row.sources.length>24)
      throw Error('Cases need 2–24 bounded candidate passages and a valid selection budget');
    own('family:'+normalized(row.family),row.split);own('question:'+digest(normalized(row.input.question)),row.split);
    if(!Array.isArray(row.judgments)||!Array.isArray(row.licenseReviews)||row.judgments.length!==row.sources.length||row.licenseReviews.length!==row.sources.length)
      throw Error('Every source needs a relevance judgment and reuse-rights review');
    const sourceIds=new Set(),grades={};
    for(const source of row.sources){
      if(!nonempty(source.id)||sourceIds.has(source.id)||typeof source.text!=='string'||source.text.length<20||source.text.length>12000||!nonempty(source.title))
        throw Error('Invalid or duplicated candidate source in '+row.id);
      sourceIds.add(source.id);own('source-page:'+sourcePage(source.url),row.split);textOwnership(source.text,row.split);
      const judgments=row.judgments.filter(value=>value.sourceId===source.id),rights=row.licenseReviews.filter(value=>value.sourceId===source.id);
      if(judgments.length!==1||rights.length!==1)throw Error('Each source must have exactly one judgment and rights review');
      const judgment=judgments[0],license=rights[0],hash=sourceFingerprint(source);
      if(judgment.sourceSha256!==hash||license.sourceSha256!==hash)throw Error('Reviewed source changed: '+row.id+' / '+source.id);
      if(!Number.isInteger(judgment.grade)||judgment.grade<0||judgment.grade>3||!nonempty(judgment.rationale))throw Error('Incomplete relevance judgment for '+row.id+' / '+source.id);
      if(!reviewComplete(license)||!nonempty(license.license))throw Error('Reuse-rights review required for '+row.id+' / '+source.id);
      publicURL(license.policyUrl);grades[source.id]=judgment.grade;reviewedSources++;
    }
    if(!Object.values(grades).some(value=>value>=2)||new Set(Object.values(grades)).size<2)throw Error('Each training/evaluation case needs a relevant source and a graded comparison');
    splits[row.split].push({...row,grades});
  }
  if(splits.train.length<2||!splits.validation.length||!splits.test.length)throw Error('Need at least two training cases and separate validation and test cases');
  return {splits,reviewedSources,datasetSha256:sourceFingerprint(dataset)};
}

const dot=(weights,features)=>fields.reduce((total,key)=>total+weights[key]*features[key],0);
function cheapest(routes,weights){
  let best=null;
  for(const route of routes){const cost=dot(weights,route.features);if(best===null||cost<best.cost)best={cost,features:route.features};}
  return best;
}
function comparisons(cases){
  const pairs=[];
  for(const row of cases){
    const candidates=row.sources.map(source=>({id:source.id,grade:row.grades[source.id],routes:rankingFeatures(row.input,source).routes}));
    for(const candidate of candidates)if(candidate.grade>=2&&!candidate.routes.length)throw Error('Relevant candidate outside the supported graph: '+row.id+' / '+candidate.id);
    for(const good of candidates)for(const bad of candidates){
      if(good.grade<=bad.grade||!good.routes.length||!bad.routes.length)continue;
      pairs.push({good:good.routes,bad:bad.routes,importance:(good.grade-bad.grade)/3});
    }
  }
  if(!pairs.length||pairs.length>50000)throw Error('Expected 1–50000 reachable pairwise training comparisons');
  return pairs;
}
function pairwiseLoss(pairs,weights){
  return mean(pairs.map(pair=>{
    const difference=cheapest(pair.good,weights).cost-cheapest(pair.bad,weights).cost;
    return pair.importance*(Math.max(difference,0)+Math.log1p(Math.exp(-Math.abs(difference))));
  }));
}
function validationScore(cases,pairs,weights){
  const ndcg=mean(cases.map(row=>{
    const result=rankEvidenceGraph(row.input,{sources:row.sources},{strategy:'weighted-v2',maxSources:row.maxSources,weights});
    return rankingMetrics(result.sources.map(source=>source.id),row.grades,row.maxSources).ndcgAtK??0;
  }));
  return {ndcgAtK:ndcg,pairwiseLoss:pairwiseLoss(pairs,weights)};
}

export function trainReviewedRankingWeights(dataset,{epochs=150,learningRate=.5,initialWeights=evidenceRankingWeights}={}){
  const reviewed=validateReviewedRankingDataset(dataset),{train,validation,test}=reviewed.splits;
  if(!Number.isInteger(epochs)||epochs<1||epochs>300||!Number.isFinite(learningRate)||learningRate<=0||learningRate>2)
    throw Error('Invalid bounded training settings');
  if(Object.keys(initialWeights).length!==fields.length||fields.some(key=>!Number.isFinite(initialWeights[key])||initialWeights[key]<0||initialWeights[key]>200))
    throw Error('Training weights must match the known features and lie in [0,200]');
  const trainingPairs=comparisons(train),validationPairs=comparisons(validation);
  let weights={...initialWeights},best={...weights},bestEpoch=0,bestValidation=validationScore(validation,validationPairs,best);
  const initialValidation={...bestValidation},history=[];
  for(let epoch=1;epoch<=epochs;epoch++){
    const gradient=Object.fromEntries(fields.map(key=>[key,0]));let mass=0;
    for(const pair of trainingPairs){
      const good=cheapest(pair.good,weights),bad=cheapest(pair.bad,weights),difference=good.cost-bad.cost;
      const sigmoid=1/(1+Math.exp(-Math.max(-40,Math.min(40,difference))));
      for(const key of fields)gradient[key]+=pair.importance*sigmoid*(good.features[key]-bad.features[key]);
      mass+=pair.importance;
    }
    weights=Object.fromEntries(fields.map(key=>[key,Math.max(0,Math.min(200,
      weights[key]-learningRate*(gradient[key]/mass+.0001*(weights[key]-initialWeights[key]))))]));
    const score=validationScore(validation,validationPairs,weights);
    if(score.ndcgAtK>bestValidation.ndcgAtK+1e-12||
       (Math.abs(score.ndcgAtK-bestValidation.ndcgAtK)<=1e-12&&score.pairwiseLoss<bestValidation.pairwiseLoss-1e-12)){
      best={...weights};bestValidation=score;bestEpoch=epoch;
    }
    if(epoch===1||epoch%10===0||epoch===epochs)history.push({epoch,trainingLoss:pairwiseLoss(trainingPairs,weights),validation:score});
  }
  // The test split is evaluated only after validation has selected the candidate.
  const heldOut=evaluateRankingCases(test,{weights:best});
  const artifact={schemaVersion:1,kind:'retrieval-weight-candidate',rankingVersion:evidenceRankingVersion,
    algorithm:'nonnegative-pairwise-linear-cost',weights:best,datasetSha256:reviewed.datasetSha256,
    splitCounts:Object.fromEntries(partitions.map(name=>[name,reviewed.splits[name].length])),
    splitCaseIds:Object.fromEntries(partitions.map(name=>[name,reviewed.splits[name].map(row=>row.id)])),
    reviewedSourceRecords:reviewed.reviewedSources,trainingComparisons:trainingPairs.length,
    training:{epochs,learningRate,selectedEpoch:bestEpoch,initialValidation,selectedValidation:bestValidation,history},
    evaluation:{test:heldOut.summary},runtimeEnabled:false,promotionAllowed:false,clinicalReleaseApproved:false,
    diagnosticProbability:false,
    limitations:['Review attestations are validated structurally; reviewer identity and review quality require independent verification.',
      'Case-count checks are engineering safeguards, not evidence of adequate statistical sample size or clinical validity.',
      'Relevance labels and costs do not measure diagnostic probability or clinical correctness.',
      'This candidate is not loaded by the application. Independent evaluation and an explicit reviewed code change are required for promotion.']};
  artifact.id='ranking-candidate-'+digest(JSON.stringify({dataset:artifact.datasetSha256,version:artifact.rankingVersion,weights:artifact.weights})).slice(0,16);
  return artifact;
}
