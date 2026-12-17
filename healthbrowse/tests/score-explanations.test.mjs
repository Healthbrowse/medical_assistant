import test from 'node:test';
import assert from 'node:assert/strict';
import {explainScore} from '../dist/scores.js';

for(const [name,rows] of Object.entries({
 'CURB-65':[['00000','low'],['10000','low'],['11000','intermediate'],['11100','high'],['11101','high'],['11111','high']],
 HEART:[['21000','low'],['22000','moderate'],['22200','moderate'],['22210','high'],['22222','high']],
 'Wells (PE)':[ ['3000010','unlikely'],[['3','0','1.5','0','0','0','0'],'as likely'] ],
 'SOFA (original)':[ ['400000','baseline'],['111100','baseline'],['444444','baseline'] ]
})){
 test(name+' explains complete scores only',()=>{
  for(const [input,expected] of rows){
   const values=[...input];
   const result=explainScore(name,values);
   assert.ok(result.meaning.includes(expected));
   assert.equal(result.points,values.reduce((sum,v)=>sum+Number(v),0));
   assert.equal(result.contributors.length,values.filter(Number).length);
   for(const bad of ['','9'])assert.equal(explainScore(name,[bad,...values.slice(1)]),null);
  }
 });
}
