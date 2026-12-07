import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {trainReviewedRankingWeights} from './evidence-ranking-training.mjs';

const args=process.argv.slice(2),options={};
for(let index=0;index<args.length;index+=2){
  if(!['--dataset','--output'].includes(args[index])||!args[index+1]||options[args[index]])
    throw Error('Usage: node scripts/train-evidence-ranking.mjs --dataset REVIEWED.json --output NEW-CANDIDATE.json');
  options[args[index]]=args[index+1];
}
if(!options['--dataset']||!options['--output'])throw Error('Both --dataset and --output are required');
const input=resolve(options['--dataset']),output=resolve(options['--output']);
if(input===output||existsSync(output))throw Error('Choose a new candidate file; source datasets and previous candidates are never overwritten');
const data=readFileSync(input);if(data.length>16*1024*1024)throw Error('Reviewed dataset exceeds the 16 MiB offline training bound');
const artifact=trainReviewedRankingWeights(JSON.parse(data));
mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(artifact,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({artifact:output,id:artifact.id,splitCounts:artifact.splitCounts,selectedEpoch:artifact.training.selectedEpoch,
  promotionAllowed:false,runtimeEnabled:false,test:artifact.evaluation.test},null,2));
