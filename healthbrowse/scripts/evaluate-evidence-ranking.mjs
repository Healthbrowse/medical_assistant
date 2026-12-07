import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadDevelopmentCases,evaluateRankingCases,makeReviewPacket} from './evidence-ranking-evaluation.mjs';

const args=process.argv.slice(2);
if(args.some((value,index)=>index%2===0&&!['--output-dir'].includes(value))||args.length%2)throw Error('Usage: node scripts/evaluate-evidence-ranking.mjs [--output-dir DIRECTORY]');
const directory=resolve(args[0]==='--output-dir'?args[1]:'qa-results/retrieval-ranking');
const data=loadDevelopmentCases(),report=evaluateRankingCases(data.cases);
Object.assign(report,{fixtureId:data.fixture.id,fixtureSha256:data.fixtureSha256,sourceSnapshot:data.fixture.sourceSnapshot,
  labelProvenance:data.fixture.labelProvenance,humanReviewed:false,trainingAllowed:false,promotionAllowed:false,
  limitations:['Developer-authored cases influenced implementation; these are development regressions, not an independent held-out benchmark.',
    'Sources and question families are reused between cases. Do not use these development labels for weight training.',
    'Local ranking timings exclude retrieval, network and model latency.']});
mkdirSync(directory,{recursive:true});
writeFileSync(resolve(directory,'development-report.json'),JSON.stringify(report,null,2)+'\n');
writeFileSync(resolve(directory,'review-packet.json'),JSON.stringify(makeReviewPacket(data),null,2)+'\n');
console.log(JSON.stringify({report:resolve(directory,'development-report.json'),reviewPacket:resolve(directory,'review-packet.json'),
  humanReviewed:false,promotionAllowed:false,summary:report.summary},null,2));
