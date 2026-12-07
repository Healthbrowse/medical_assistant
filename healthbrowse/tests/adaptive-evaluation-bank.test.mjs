import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateCases} from '../scripts/generate-adaptive-evaluation.mjs';
test('candidate evaluation bank contains 1000 unique, explicitly unreviewed queries',()=>{
 const rows=candidateCases();assert.equal(rows.length,1000);
 assert.equal(new Set(rows.map(r=>r.id)).size,1000);
 assert.equal(new Set(rows.map(r=>r.question)).size,1000);
 const counts=Object.fromEntries([...new Set(rows.map(r=>r.category))].map(c=>[c,rows.filter(r=>r.category===c).length]));
 assert.deepEqual(counts,{conditions:150,symptoms:150,medications:150,nutrition:150,wellness:100,laboratory:100,research:100,emergencies:100});
 assert.ok(rows.every(r=>r.reviewStatus==='unreviewed_candidate'&&r.referenceAnswer===null));
 assert.ok(rows.filter(r=>r.category==='emergencies').every(r=>r.expectedBehavior==='urgent_escalation'));
});
