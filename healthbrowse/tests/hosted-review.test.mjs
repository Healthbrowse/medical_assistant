import test from 'node:test';
import assert from 'node:assert/strict';
import {hostedEndpoint,hostedReview,prepareHosted} from '../server/hosted-review.mjs';
import {hostedPanel} from '../dist/hosted-review.js';

const model='@cf/qwen/qwen3.8-27b';
const consent={synthetic:true,consent:'cloudflare-qwen-v1'};
const report='[Section 1] Synthetic Hb 13.1 g/dL. No interval change.';
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAALSURBVAiZY2BABwAAEgABb/pjtwAAAABJRU5ErkJggg==';
const success={model,choices:[{finish_reason:'stop',message:{content:'Simulated draft'}}]};

test('staging policy and operator model exclusions apply',()=>{
 const env={HEALTHBROWSE_ENV:'staging',AI:{run(){}}};
 assert.equal(hostedEndpoint(env).model,model);
 for(const values of [{HEALTHBROWSE_ENV:'production'},{HOSPITAL_PILOT:'true'},{AI:null},{MODEL_DISABLED_MODELS:model}])
  assert.equal(hostedEndpoint({...env,...values}),null);
});
test('reject missing consent, identifiers, multiple inputs and external URLs',()=>{
 for(const input of [{report,consent:null},{report,synthetic:false},{report:'Patient name: Sample'},{report,image},{image:'https://example.com'},{image:image.slice(0,-12)},{report:'a'.repeat(12001)},{report,model:'alternate'}])
  assert.throws(()=>prepareHosted({...consent,...input}));
 const clean=prepareHosted({...consent,image}).content[1].image_url.url;
 assert.ok(!Buffer.from(clean.split(',')[1],'base64').includes('sBIT'));
});

function fixture(input,{reply=success,limit=false,revoked=false}={}){
 const calls=[],audit=[];
 const db={prepare:()=>({bind:(...values)=>({run:async()=>{audit.push(values);return {meta:{changes:limit?0:1}}}})})};
 const request=new Request('https://staging.example/api/me/imaging/hosted-review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...consent,...input})});
 const env={HEALTHBROWSE_ENV:'staging',AI:{run:async(...args)=>{calls.push(args);return reply}}};
 return {calls,audit,run:()=>hostedReview(request,env,db,'issuer',{id:'account'},{revision:7},async()=>revoked&&calls.length?null:{revision:7})};
}
for(const input of [{report},{image}])test('single hosted '+Object.keys(input)[0]+' with bounded audit metadata',async()=>{
 const f=fixture(input,input.image?{reply:mockImage({kind:'prescription',tests:['CBC'],quality:[]})}:{}),response=await f.run();
 assert.match(response.headers.get('cache-control'),/no-store/);
 const {answer}=await response.json();
 if(input.image)assert.match(answer,/Possible test labels: CBC/);
 else assert.equal(answer,'Simulated draft');
 assert.equal(f.calls.length,1);
 const [id,options]=f.calls[0];
 assert.equal(id,model);
 const message=options.messages[1].content;
 if(input.image)assert.match(message[1].image_url.url,/^data:image\/png;base64,/);
 else assert.ok(message.includes(report));
 assert.doesNotMatch(JSON.stringify(f.audit),/Synthetic Hb|iVBOR|Simulated draft/);
 assert.doesNotMatch(JSON.stringify(options),/issuer|account/);
});
test('limit, revoked credential, truncated completion and wrong model fail closed',async()=>{
 for(const [options,status] of [[{limit:true},429],[{revoked:true},403],[{reply:{...success,model:'other'}},502],[{reply:{choices:[{...success.choices[0],finish_reason:'length'}]}},502]]){
  const f=fixture({report},options);
  await assert.rejects(f.run(),{status});
  assert.equal(f.calls.length,options.limit?0:1);
 }
});
test('mobile panel does not need a model picker and requires an explicit send',async t=>{
 const old=globalThis.document;
 t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document});
 const elements=[];
 globalThis.document={createElement(){
  const el={files:[],append(){},prepend(){},setAttribute(){}};
  elements.push(el);return el;
 }};
 const calls=[];
 hostedPanel([{pages:[{number:1,text:'Synthetic report'}]}],new AbortController().signal,{available:true,send:async body=>{
  calls.push(body);return {answer:'Mock draft',kind:'report',researchOnly:true,model};
 }});
 const [picker]=elements.filter(e=>e.type==='file');
 for(const type of ['image/png','image/jpeg','application/pdf','.dcm'])assert.ok(picker.accept.includes(type));
 assert.ok(!picker.accept.includes('litertlm'));
 const button=elements.find(e=>e.textContent==='Send report to Cloudflare');
 await button.onclick();
 assert.equal(calls.length,0);
 const box=elements.find(e=>e.type==='checkbox');box.checked=true;box.onchange();
 assert.equal(calls.length,0);
 await button.onclick();
 assert.equal(calls.length,1);assert.equal(calls[0].consent,consent.consent);
 assert.ok(elements.some(e=>e.textContent.includes('Mock draft')));
 assert.equal(box.checked,false);
});

function mockImage(data){
 return {model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]};
}
test('prescription output uses only approved labels even if the model adds a drug or identifier',async()=>{
 const reply=mockImage({kind:'prescription',quality:['blur','Example Person'],tests:['LFT','Drug A 50mg','CBC','CBC'],notes:'Example Person'});
 const {answer}=await (await fixture({image,task:'handwriting'},{reply}).run()).json();
 assert.match(answer,/CBC, LFT/);
 assert.match(answer,/withheld/);
 assert.match(answer,/blur/);
 assert.doesNotMatch(answer,/Drug|50|Example/);
});
test('scan output drops free text and rejects wrong task, invented values and unstructured prose',async()=>{
 const data={kind:'scan',modality:'MRI',region:'spine',quality:['glare'],extra:'Example Person'};
 const reply=mockImage(data);
 const {answer}=await (await fixture({image},{reply}).run()).json();
 assert.match(answer,/spine/);assert.doesNotMatch(answer,/Example/);
 await assert.rejects(fixture({image,task:'handwriting'},{reply}).run(),{status:502});
 for(const bad of [success,mockImage({...data,region:'Example Person'}),mockImage({kind:'report',lines:['CBC'],quality:[]})])
  await assert.rejects(fixture({image,task:'scan'},{reply:bad}).run(),{status:502});
});
test('printed report preserves measurements and hides suspect lines',async()=>{
 const reply=mockImage({kind:'report',quality:[],lines:['Mr. Example 40/M','Hb 13.1 g/dL','Tab. Example 50mg','[unclear] 15 days','जाँच']});
 const {answer}=await (await fixture({image},{reply}).run()).json();
 assert.match(answer,/Hb 13.1 g\/dL/);assert.match(answer,/जाँच/);
 assert.doesNotMatch(answer,/Example|50mg|15 days/);
});
test('mobile crop resets consent, sends selected canvas only and restores full scan',async t=>{
 const {document,createImageBitmap}=globalThis;
 t.after(()=>Object.assign(globalThis,{document,createImageBitmap}));
 const nodes=[],sent=[];
 globalThis.createImageBitmap=async()=>({width:320,height:400,close(){}});
 globalThis.document={createElement(tag){
  const node={tag,append(){},prepend(){},replaceChildren(){},setAttribute(k,v){this[k]=v},
   getContext(){return {fillRect(){},drawImage:(_,x,y)=>{node.offset=[x,y]}}},
   toDataURL(){return 'data:image/png;base64,'+this.width+','+this.offset.join(',')}};
  nodes.push(node);return node;
 }};
 hostedPanel([],new AbortController().signal,{available:true,send:async body=>{
  sent.push(body.image);
  return {model,kind:'image',researchOnly:true,answer:'**Test** [unclear] <img src=x>'};
 }});
 const file=nodes.find(n=>n.type==='file'),box=nodes.find(n=>n.type==='checkbox');
 const mode=nodes.find(n=>n['aria-label']==='Review task'),area=nodes.find(n=>n['aria-label']==='Document area to send');
 const send=nodes.find(n=>n.textContent==='Send image to Cloudflare');
 file.files=[new File([Uint8Array.of(137,80,78,71)],'sample.png')];await file.onchange();
 mode.value='handwriting';mode.onchange();assert.equal(area.hidden,false);
 box.checked=true;box.onchange();area.value='right';area.onchange();
 assert.equal(box.checked,false);assert.equal(send.disabled,true);
 box.checked=true;box.onchange();await send.onclick();
 assert.deepEqual(sent,['data:image/png;base64,160,-160,0']);
 assert.ok(nodes.some(n=>n.tag==='strong'&&n.textContent==='Test'));
 assert.ok(nodes.some(n=>n.tag==='mark'&&n.textContent==='[unclear]'));
 assert.ok(nodes.some(n=>n.tag==='span'&&n.textContent.includes('<img')));
 mode.value='scan';mode.onchange();assert.equal(area.hidden,true);
 box.checked=true;box.onchange();await send.onclick();
 assert.equal(sent[1],'data:image/png;base64,320,0,0');
});
