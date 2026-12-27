import {scanErrorMessage,scanErrors} from '../dist/scan-contract.js';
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
 return {env,calls,audit,run:()=>hostedReview(request,env,db,'issuer',{id:'account'},{revision:7},async()=>revoked&&calls.length?null:{revision:7})};
}
for(const input of [{report},{image}])test('single hosted '+Object.keys(input)[0]+' with bounded audit metadata',async()=>{
 const f=fixture(input),response=await f.run();
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal((await response.json()).answer,'Simulated draft');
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
  const el={files:[],append(){},replaceChildren(){},prepend(){},setAttribute(){}};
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

const oncology={image,task:'oncology',modality:'CT',site:'Thoracic / Lung'};
const findings={deep:'Central variation in brightness.',superficial:'Outer edges are cropped.',indeterminate:'Motion blur limits detail.',result:'Single frame with limited visibility.'};
const structured=value=>({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
test('oncology passes the selected synthetic image and bounded context, not a template',async()=>{
 const f=fixture(oncology,{reply:structured(findings)});
 const response=await f.run();
 assert.deepEqual((await response.json()).findings,findings);
 const [system,user]=f.calls[0][1].messages;
 assert.match(system.content,/not anatomical depth/);
 assert.match(user.content[0].text,/CT.*Thoracic/);
 assert.match(user.content[1].image_url.url,/^data:image\/png/);
 assert.doesNotMatch(JSON.stringify(f.audit),/Thoracic|Central variation/);
 for(const changes of [{site:'arbitrary text'},{modality:'unknown'},{image:undefined},{extra:true},{synthetic:false}])
  assert.throws(()=>prepareHosted({...consent,...oncology,...changes}));
});
test('oncology rejects missing fields, identifiers, diagnosis and lost access',async()=>{
 for(const value of [{...findings,result:''},{...findings,other:'text'}])
  await assert.rejects(fixture(oncology,{reply:structured(value)}).run(),{status:502});
 for(const result of ['Patient name: Sample','Stage IV carcinoma.'])
  await assert.rejects(fixture(oncology,{reply:structured({...findings,result})}).run(),{status:422});
 await assert.rejects(fixture(oncology,{reply:structured(findings),revoked:true}).run(),{status:403});
});

test('shared scan review accepts every listed modality and preserves all four sections',async()=>{
 const {modalities,sections}=await import('../dist/scan-contract.js');
 assert.deepEqual(Object.keys(sections),['deep','superficial','indeterminate','result']);
 assert.match(sections.indeterminate,/Idiopathic.*indeterminate/);
 for(const modality of modalities){
  const f=fixture({image,task:'structured-scan',modality,site:'Spine'},{reply:structured(findings)});
  assert.deepEqual((await (await f.run()).json()).findings,findings);
  const [system,user]=f.calls[0][1].messages;
  assert.match(system.content,/Do not infer etiology/);
  assert.ok(user.content[0].text.includes(modality));
  assert.match(user.content[0].text,/Spine/);
 }
});
test('shared scan review fails closed for invalid context, incomplete draft, or revoked clinician',async()=>{
 const payload={image,task:'structured-scan',modality:'Ultrasound',site:'Cardiac / Vascular'};
 assert.throws(()=>prepareHosted({...payload,...consent,site:'request arbitrary text'}));
 await assert.rejects(fixture(payload,{reply:structured({...findings,deep:''})}).run(),{status:502});
 await assert.rejects(fixture(payload,{reply:structured(findings),revoked:true}).run(),{status:403});
});

test('one consented scan request can infer both labels or just the missing one',async()=>{
 for(const detected of [{modality:'MRI',site:'Spine'},{site:'Other / Unknown'},{modality:'CT'}]){
  const body={image,task:'structured-scan',modality:'CT',site:'Spine'};
  for(const key of Object.keys(detected))body[key]='auto';
  const f=fixture(body,{reply:structured({...findings,...detected})});
  const response=await (await f.run()).json();
  assert.deepEqual(response.detected,detected);
  assert.deepEqual(response.findings,findings);
  assert.equal(f.calls.length,1);
  const prompt=f.calls[0][1].messages[0].content;
  assert.match(prompt,/Never guess/);
  for(const key of ['modality','site'])assert.equal(prompt.includes(key+' must equal'),key in detected);
  assert.doesNotMatch(JSON.stringify(f.audit),/Spine|MRI|Unknown/);
 }
});
test('automatic scan classification rejects invented labels, missing fields and override attempts',async()=>{
 const body={image,task:'structured-scan',modality:'auto',site:'auto'};
 for(const detected of [{},{site:'Spine',modality:'CT with name'},{site:'Case 001',modality:'MRI'},{site:'Spine',modality:'CT',text:'extra'}]){
  await assert.rejects(fixture(body,{reply:structured({...findings,...detected})}).run(),{status:502});
 }
 await assert.rejects(fixture({...body,modality:'MRI'},{reply:structured({...findings,modality:'CT',site:'Spine'})}).run(),{status:502});
 assert.throws(()=>prepareHosted({...body,...consent,synthetic:false}));
});

test('native Workers AI objects and strings use the exact missing-label schema',async()=>{
 const body={image,task:'structured-scan',modality:'MRI',site:'auto'};
 const data={...findings,site:'Spine'};
 for(const response of [data,JSON.stringify(data)]){
  const f=fixture(body,{reply:{response}});
  const output=await (await f.run()).json();
  assert.deepEqual(output.detected,{site:'Spine'});
  assert.deepEqual(output.findings,findings);
  const format=f.calls[0][1].response_format;
  assert.equal(format.type,'json_schema');
  const {schema,strict}=format.json_schema;
  assert.equal(strict,true);
  assert.equal(schema.additionalProperties,false);
  assert.deepEqual(schema.required,['site',...Object.keys(findings)]);
  assert.ok(schema.properties.site.enum.includes('Other / Unknown'));
  assert.ok(!Object.hasOwn(schema.properties,'modality'));
  assert.equal(f.calls.length,1);
 }
});

test('scan failures expose only safe messages and never use partial drafts',async()=>{
 const body={image,task:'structured-scan',modality:'auto',site:'auto'};
 const response={...findings,modality:'MRI',site:'Spine'};
 for(const reply of [{response,finish_reason:'length'},{response,model:'other'},{response,error:'private'},
  {response:'{'},{response:{...response,site:'unknown site'}},{response:{...response,deep:''}}]){
  await assert.rejects(fixture(body,{reply}).run(),{status:502,message:scanErrors.incomplete});
 }
 for(const [reply,message] of [
  [{response,refusal:true},scanErrors.refused],
  [{response,finish_reason:'content_filter'},scanErrors.refused],
  [{response:{...response,result:'Stage IV carcinoma.'}},scanErrors.clinical],
  [{response:{...response,result:'Patient name: Sample'}},scanErrors.privacy]]){
  await assert.rejects(fixture(body,{reply}).run(),{status:422,message});
  assert.equal(scanErrorMessage({status:422,message}),message);
 }
 assert.doesNotMatch(scanErrorMessage({status:422,message:'private'}),/private/);
 assert.equal(scanErrorMessage({status:504}),scanErrors.timeout);
 assert.doesNotMatch(scanErrorMessage({status:502,message:'private'}),/private/);
});

test('brain MRI labels and standalone limitations are not clinical claims',async()=>{
 const labels={modality:'MRI',site:'Brain / CNS'};
 for(const auto of [true,false]){
  const body={image,task:'structured-scan',...(auto?{modality:'auto',site:'auto'}:labels)};
  const response={...findings,...(auto?labels:{}),
   result:'The image is consistent with a brain MRI. Single frame with limited visibility. No diagnosis can be made.'};
  const f=fixture(body,{reply:{response}});
  const review=await (await f.run()).json();
  assert.deepEqual(review.detected,auto?labels:{});
  assert.match(review.findings.result,/Single frame with limited visibility/);
  assert.doesNotMatch(review.findings.result,/consistent with|diagnosis/i);
  assert.equal(f.calls.length,1);
  assert.doesNotMatch(f.calls[0][1].messages[0].content,/\d%/);
 }
});
test('clinical assertions near metadata or disclaimers remain blocked',async()=>{
 for(const result of ['Consistent with a brain MRI showing hemorrhage.', 'No diagnosis can be made. Consistent with infarct.',
  'The image is consistent with a brain MRI. Stage IV carcinoma.', 'No evidence of disease.', 'Area measures 7 mm.', 'Focus covers 20%.']){
  const f=fixture({image,task:'structured-scan',modality:'MRI',site:'Brain / CNS'},{reply:structured({...findings,result})});
  await assert.rejects(f.run(),{status:422,message:scanErrors.clinical});
  assert.doesNotMatch(JSON.stringify(f.audit),/carcinoma|hemorrhage|infarct/);
 }
});

test('production allows only consented synthetic structured scans and keeps Qwen out of chat',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {vars}=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
 const {workersEndpoint}=await import('../server/workers-ai.mjs');
 const input={image,task:'structured-scan',modality:'MRI',site:'Brain / CNS'};
 const f=fixture(input,{reply:{response:findings}});
 Object.assign(f.env,vars);
 assert.equal(workersEndpoint(f.env,'professional'),null);
 assert.equal(workersEndpoint({...f.env,SYNTHETIC_SCAN_REVIEW:'false'},'professional'),null);
 assert.deepEqual((await (await f.run()).json()).findings,findings);
 assert.equal(f.calls.length,1);
 for(const options of [{HOSPITAL_PILOT:'true'},{MODEL_DISABLED_MODELS:model},{SYNTHETIC_SCAN_REVIEW:'false'},{AI:null}])
  assert.equal(hostedEndpoint({...f.env,...options}),null);
 for(const data of [{report},{image},{...input,synthetic:false},{...input,consent:null}]){
  const rejected=fixture(data);
  Object.assign(rejected.env,vars);
  await assert.rejects(rejected.run(),{status:400});
  assert.equal(rejected.calls.length,0);
 }
});
