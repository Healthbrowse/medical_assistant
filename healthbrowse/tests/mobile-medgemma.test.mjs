import test from 'node:test';
import assert from 'node:assert/strict';
import {modelCandidate,deviceReview} from '../dist/mobile-medgemma.js';
import {messageFor,generate} from '../dist/medgemma-device-worker.js';

const model={name:'medgemma-2-e4b-it.litertlm',size:4690000000};
const report='[Section 1] Synthetic Hb 13.1 g/dL. No interval change.';
const image=new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),c=>c.charCodeAt(0))],{type:'image/png'});

test('rejects incomplete downloads, wrong model names, mixed and oversized inputs',()=>{
 assert.ok(modelCandidate(model));
 assert.ok(!modelCandidate({...model,size:3000}));
 assert.ok(!modelCandidate({...model,name:'unrelated.litertlm'}));
 for(const input of [{},{report,image},{report:'x'.repeat(5001)},{image:'https://example.org'}])assert.throws(()=>messageFor(input));
});

for(const input of [{report},{image}])test('mobile LiteRT adapter uses a local '+(input.report?'report':'image')+' and releases resources',async()=>{
 const events=[];
 const runtime={Backend:{GPU:'gpu'},Engine:{async create(settings){
  assert.equal(settings.model,model);
  assert.equal(settings.visionBackend,input.image?'gpu':undefined);
  return {delete(){events.push('engine')},async createConversation(){
   return {delete(){events.push('chat')},async *sendMessageStreaming(message){
    if(input.image){
     assert.equal(message.content[0].type,'image');
     assert.equal(message.content[0].data,image);
    }else assert.ok(message.includes(report));
    yield {content:[{type:'text',text:'Synthetic '},{type:'other',text:'skip'}]};
    yield {content:[{type:'text',text:'draft'}]};
   }};
  }};
 }}};
 assert.equal(await generate(runtime,model,input,s=>events.push(s)),'Synthetic draft');
 assert.deepEqual(events,['generating','chat','engine']);
});

test('worker is never started on denied access and output is withheld on revocation',async()=>{
 let checks=0,started=0,ended=0;
 const opts={model,input:{report},status(){},signal:new AbortController().signal,
  spawn(){started++;return {terminate(){ended++},postMessage(data){
   assert.deepEqual(Object.keys(data),['model','input']);
   this.onmessage({data:{answer:'mock'}});
  }}}
 };
 await assert.rejects(deviceReview({...opts,verify:async()=>false}),/access/);
 assert.equal(started,0);
 await assert.rejects(deviceReview({...opts,verify:async()=>++checks===1}),/access/);
 assert.equal(ended,1);
 assert.equal(await deviceReview({...opts,verify:async()=>true}),'mock');
 assert.equal(ended,2);
});

test('cancel and model failures terminate the worker without fallback',async()=>{
 for(const mode of ['cancelled','loading','runtime']){
  const controller=new AbortController();
  let ended=0;
  const spawn=()=>({terminate(){ended++},postMessage(){
   if(mode==='cancelled')controller.abort();
   else this.onmessage({data:{failure:mode}});
  }});
  await assert.rejects(deviceReview({model,input:{report},signal:controller.signal,verify:async()=>true,spawn,status(){}}),new RegExp(mode));
  assert.equal(ended,1);
 }
});
