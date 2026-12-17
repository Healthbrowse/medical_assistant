import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadDevelopmentCases,evaluateRankingCases,makeReviewPacket,rankingMetrics,sourceFingerprint} from '../scripts/evidence-ranking-evaluation.mjs';
import {validateReviewedRankingDataset,trainReviewedRankingWeights} from '../scripts/evidence-ranking-training.mjs';
import {evidenceRankingWeights} from '../server/evidence-graph.mjs';

// These attestations exercise validation and optimisation mechanics only. They
// are deliberately synthetic, never exported as actual human approvals.
function syntheticReviewedFixture(){
  const approval={status:'approved',reviewerId:'synthetic-test-reviewer-not-a-person',reviewedAt:'2000-01-01',reference:'synthetic-test-only'};
  return {schemaVersion:1,purpose:'retrieval-relevance-training',labelProvenance:'human-reviewed',
    testFixture:'Synthetic validator exercise; no real reviewer or clinical approval.',
    cases:['alpha','beta','gamma','delta'].map((name,index)=>{
      const sources=[
        {id:'negative-'+name,title:'Synthetic contrast '+name,url:'https://example.org/'+name+'/contrast',
          text:'Fixture '+name+': treatment of itching and rash is an artificial contrast for testing the ranking optimizer.'},
        {id:'positive-'+name,title:'Synthetic relevant '+name,url:'https://example.org/'+name+'/relevant',
          text:'Fixture '+name+': the causes of itching and rash are represented by an artificial relevance example.'}
      ];
      return {id:name,family:'synthetic-family-'+name,split:index<2?'train':index===2?'validation':'test',
        input:{question:'Symptoms: itching and rash. What causes them? Fixture '+name+'.',role:'General'},maxSources:2,
        sources,review:{...approval},
        judgments:sources.map((source,i)=>({sourceId:source.id,sourceSha256:sourceFingerprint(source),grade:i?3:0,
          rationale:'Synthetic optimizer expectation; not a medical judgment.'})),
        licenseReviews:sources.map(source=>({...approval,sourceId:source.id,sourceSha256:sourceFingerprint(source),
          license:'Synthetic test fixture text',policyUrl:'https://example.org/synthetic-test-policy'}))};
    })};
}
function rehash(row){for(const source of row.sources){const hash=sourceFingerprint(source);row.judgments.find(value=>value.sourceId===source.id).sourceSha256=hash;row.licenseReviews.find(value=>value.sourceId===source.id).sourceSha256=hash;}}

test('source-pinned development evaluation compares identical candidates and equivalent baselines',()=>{
  const data=loadDevelopmentCases(),before=JSON.stringify(data.cases),result=evaluateRankingCases(data.cases);
  assert.equal(result.baselineDirectEquivalent,true);assert.equal(result.rows.length,48);
  assert.equal(data.fixture.humanReviewed,false);assert.equal(data.fixture.trainingAllowed,false);
  // A development regression gate only; these authored cases are not an
  // independent benchmark and do not establish clinical performance.
  assert.ok(result.summary['weighted-v2'].meanNdcgAtK>=result.summary['dijkstra-v1'].meanNdcgAtK);
  assert.ok(result.summary['weighted-v2'].meanRecallAtK>=result.summary['dijkstra-v1'].meanRecallAtK);
  for(const row of result.rows){
    assert.deepEqual(row.results['dijkstra-v1'],row.results['direct-v1']);
    assert.deepEqual(row.results['weighted-v2'].covered,row.results['dijkstra-v1'].covered);
    for(const output of Object.values(row.results)){
      assert.ok(output.selectedIds.length<=row.k);
      assert.ok(output.ndcgAtK===null||output.ndcgAtK>=0&&output.ndcgAtK<=1);
      assert.ok(output.recallAtK===null||output.recallAtK>=0&&output.recallAtK<=1);
    }
  }
  assert.equal(JSON.stringify(data.cases),before);
  assert.match(result.interpretation,/No entailment/);
});

test('ranking metrics distinguish irrelevant selections and an undefined relevant-recall denominator',()=>{
  assert.deepEqual(rankingMetrics(['b'],{a:3,b:0},1),{ndcgAtK:0,recallAtK:0});
  assert.deepEqual(rankingMetrics(['a'],{a:3,b:0},1),{ndcgAtK:1,recallAtK:1});
  assert.deepEqual(rankingMetrics(['a'],{a:0,b:0},1),{ndcgAtK:null,recallAtK:null});
});

test('review exports leave judgments pending and cannot be used as training labels',()=>{
  const packet=makeReviewPacket(loadDevelopmentCases());
  assert.equal(packet.labelProvenance,'pending-human-review');
  for(const row of packet.cases){
    assert.equal(row.split,'unassigned');assert.equal(row.review.status,'pending');
    assert.ok(row.judgments.every(judgment=>judgment.grade===null));
    assert.ok(row.licenseReviews.every(review=>review.status==='pending'));
    assert.equal(row.grades,undefined);
  }
  assert.throws(()=>validateReviewedRankingDataset(packet),/human-reviewed/);
});

test('training rejects missing reviews, unknown rights, partial labels and changed source records',()=>{
  for(const mutate of [
    data=>data.cases[0].review.status='pending',
    data=>data.cases[0].licenseReviews[0].status='pending',
    data=>data.cases[0].judgments.pop(),
    data=>data.cases[0].judgments[0].grade=null,
    data=>data.cases[0].sources[0].text+=' Changed after review.',
    data=>data.cases[0].judgments[0].sourceId='unknown',
    data=>data.cases[0].licenseReviews[0].policyUrl='http://example.org/rights'
  ]){const data=syntheticReviewedFixture();mutate(data);assert.throws(()=>validateReviewedRankingDataset(data));}
});

test('training detects family, question, source-page, exact-text and near-duplicate leakage',()=>{
  for(const mutate of [
    data=>data.cases[2].family=data.cases[0].family,
    data=>data.cases[2].input.question=data.cases[0].input.question,
    data=>{data.cases[2].sources[0].url=data.cases[0].sources[0].url+'?view=other#fragment';rehash(data.cases[2]);},
    data=>{data.cases[2].sources[0].text=data.cases[0].sources[0].text;rehash(data.cases[2]);},
    data=>{
      const text='Synthetic passage '+Array.from({length:70},(_,index)=>'token'+index).join(' ');
      data.cases[0].sources[0].text=text;data.cases[2].sources[0].text=text+' additional';
      rehash(data.cases[0]);rehash(data.cases[2]);
    }
  ]){const data=syntheticReviewedFixture();mutate(data);assert.throws(()=>validateReviewedRankingDataset(data),/Cross-split leakage/);}
});

test('pairwise training learns bounded costs and chooses by validation before evaluating the separate test split',()=>{
  const data=syntheticReviewedFixture(),before=JSON.stringify(data);
  const artifact=trainReviewedRankingWeights(data,{epochs:30,initialWeights:{...evidenceRankingWeights,intentMiss:0}});
  assert.ok(artifact.weights.intentMiss>0);
  assert.ok(Object.values(artifact.weights).every(value=>Number.isFinite(value)&&value>=0&&value<=200));
  assert.ok(artifact.training.selectedValidation.ndcgAtK>artifact.training.initialValidation.ndcgAtK);
  assert.deepEqual(artifact.splitCounts,{train:2,validation:1,test:1});
  assert.equal(artifact.runtimeEnabled,false);assert.equal(artifact.promotionAllowed,false);
  assert.equal(artifact.clinicalReleaseApproved,false);assert.equal(artifact.diagnosticProbability,false);
  assert.equal(artifact.evaluation.test['weighted-v2'].meanNdcgAtK,1);
  assert.equal(JSON.stringify(data),before);
  const changedTest=structuredClone(data);
  changedTest.cases[3].judgments.forEach(judgment=>{judgment.grade=3-judgment.grade;});
  const alternate=trainReviewedRankingWeights(changedTest,{epochs:30,initialWeights:{...evidenceRankingWeights,intentMiss:0}});
  assert.deepEqual(alternate.weights,artifact.weights,'test labels cannot influence fitted weights or validation selection');
  assert.equal(alternate.training.selectedEpoch,artifact.training.selectedEpoch);
  assert.notEqual(alternate.evaluation.test['weighted-v2'].meanNdcgAtK,artifact.evaluation.test['weighted-v2'].meanNdcgAtK);
});

test('later overlapping training passages cannot hide an earlier passage from the near-duplicate check',()=>{
  const data=syntheticReviewedFixture(),original=Array.from({length:70},(_,index)=>'original'+index).join(' ');
  data.cases[0].sources[0].text=original;
  data.cases[1].sources[0].text=original+' '+Array.from({length:70},(_,index)=>'extension'+index).join(' ');
  data.cases[2].sources[0].text=original+' small change';
  for(const row of data.cases.slice(0,3))rehash(row);
  assert.throws(()=>validateReviewedRankingDataset(data),/near-duplicate/);
});

test('a pending dataset makes the training CLI fail before creating a candidate file',t=>{
  const directory=mkdtempSync(join(tmpdir(),'hb-ranking-training-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const input=join(directory,'pending.json'),output=join(directory,'candidate.json');
  writeFileSync(input,JSON.stringify(makeReviewPacket(loadDevelopmentCases())));
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/train-evidence-ranking.mjs',import.meta.url)),
    '--dataset',input,'--output',output],{encoding:'utf8'});
  assert.notEqual(run.status,0);assert.match(run.stderr,/human-reviewed/);assert.equal(existsSync(output),false);
});
