import test from 'node:test';
import assert from 'node:assert/strict';
import {mobileReviewDevice,reviewIssue} from '../dist/review-access.js';

test('phone and iPad users get written report actions, desktop can check access',()=>{
 for(const device of [{userAgent:'iPhone'},{userAgent:'Linux Android'},{platform:'MacIntel',maxTouchPoints:5},{userAgentData:{mobile:true}}])
  assert.equal(mobileReviewDevice(device),true);
 assert.equal(mobileReviewDevice({userAgent:'Windows NT',maxTouchPoints:5}),false);
});
test('only an explicit missing agreement prompts for consent',()=>{
 assert.equal(reviewIssue({status:403,reason:'agreement'}).agreement,true);
 assert.equal(reviewIssue({status:403,reason:'credentials'}).href,'/account.html#clinician-access');
 const failures=[{status:401},{status:403},{status:404},{status:409},{status:503},{moduleFailed:true},{name:'TimeoutError'}];
 const states=failures.map(reviewIssue);
 assert.equal(new Set(states.map(x=>x.message)).size,failures.length);
 assert.ok(states.every(x=>!x.agreement&&!x.message.includes('credentials')));
});
