import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReview,bridge} from '../scripts/local-medgemma.mjs';
import {reportText,runReview} from '../dist/local-medgemma.js';
import {request} from 'node:http';

const origin='https://stage.example';
const report=reportText([{pages:[{number:1,text:'Synthetic CBC. Hb 13.1 g/dL. No interval change.'}]}]);
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
test('one checked report or one image, no arbitrary prompt or URL',()=>{
 assert.match(buildReview({report}).messages[0].content,/Section 1.*13.1 g\/dL/);
 assert.equal(buildReview({image}).messages[0].content[1].image_url.url,image);
 for(const input of [{},{report,image},{report:' '},{report:'a'.repeat(24001)},{image:'https://example.org'},{image:'data:image/png;base64,AAAA'},{report,model:'other'}])assert.throws(()=>buildReview(input));
 assert.throws(()=>reportText([]));
});
test('access can be revoked before sending or displaying, no network retry',async()=>{
 let calls=0;
 const send=async(url,opts)=>{
  calls++;
  assert.equal(url,'http://127.0.0.1:52726/review');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  return Response.json({answer:'mock'});
 };
 const review=verify=>runReview({report},'test',new AbortController().signal,verify,send);
 await assert.rejects(review(()=>false));assert.equal(calls,0);
 await assert.rejects(review(()=>calls===0));assert.equal(calls,1);
 assert.equal(await review(()=>true),'mock');
});
test('loopback HTTP bridge enforces origin, code, exact model and completed response',async t=>{
 let calls=0,mode='stop';
 const server=bridge(origin,'test',async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:52625/v1/chat/completions');
  const payload=JSON.parse(options.body);
  calls++;
  assert.equal(payload.model,'medgemma1.5:4b');
  return Response.json({model:mode==='wrong'?'other':payload.model,choices:[{finish_reason:mode==='wrong'?'stop':mode,message:{content:'mock draft'}}]});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 function post(data,headers={}){
  return new Promise((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/review',method:'POST',
    headers:{host:'127.0.0.1:52726',origin,'content-type':'application/json','x-review-code':'test',...headers}},res=>{
    res.resume();resolve(res.statusCode);
   });
   req.on('error',reject);req.end(JSON.stringify(data));
  });
 }
 assert.equal(await post({report},{origin:'https://other.example'}),403);
 assert.equal(await post({image},{'x-review-code':'bad'}),403);
 assert.equal(await post({image:'broken'}),400);assert.equal(calls,0);
 assert.equal(await post({report}),200);assert.equal(await post({image}),200);
 mode='length';assert.equal(await post({report}),502);
 mode='wrong';assert.equal(await post({image}),502);
});
