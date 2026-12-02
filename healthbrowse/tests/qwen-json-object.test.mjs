import test from 'node:test';
import assert from 'node:assert/strict';
import {runWorkersCompletion,workersModels} from '../server/workers-ai.mjs';
import {readDeepSeekResult,CompletionError} from '../server/deepseek-client.mjs';

const schema={
 type:'object',properties:{
  answer:{type:'array',items:{type:'object',properties:{
   text:{type:'string'},sources:{type:'array',items:{type:'string'}}
  },required:['text','sources'],additionalProperties:false}}
 },required:['answer'],additionalProperties:false
};
const messages=[
 {role:'system',content:'Only cite explicitly supplied passages.'},
 {role:'user',content:JSON.stringify({evidence:[{id:'S1',text:'Synthetic evidence sentence.'}]})}
];

test('Qwen uses JSON-object mode with explicit schema but locally validates every field',async()=>{
 const requests=[];
 const result={answer:[{text:'Synthetic evidence sentence.',sources:['S1']}]};
 const ai={async run(model,payload,options){
  requests.push({model,payload,options});
  return Response.json({model,response:result});
 }};
 const signal=AbortSignal.timeout(2000);
 const response=await runWorkersCompletion({model:workersModels.professional,ai},messages,1024,schema,signal);
 assert.equal(response.ok,true);
 assert.deepEqual(readDeepSeekResult(await response.json(),workersModels.professional,schema),result);
 assert.equal(requests.length,1);
 const [{model,payload,options}]=requests;
 assert.equal(model,workersModels.professional);
 assert.deepEqual(payload.response_format,{type:'json_object'});
 assert.equal(payload.reasoning_effort,'medium');
 assert.equal(payload.max_completion_tokens,1024);
 assert.equal(payload.stream,false);
 assert.equal(payload.messages[1].content,messages[1].content);
 assert.equal(payload.messages[0].content.startsWith(messages[0].content),true);
 assert.ok(payload.messages[0].content.includes(JSON.stringify(schema)));
 assert.equal(options.signal,signal);
 assert.equal(options.returnRawResponse,true);
 assert.equal(JSON.stringify(payload).includes('Bearer'),false);
});

test('Qwen JSON-only output cannot bypass exact schema, model identity, or refusals',()=>{
 const model=workersModels.professional;
 const accepted=({response,...other})=>({model,response,...other});
 assert.throws(()=>readDeepSeekResult(accepted({response:{answer:[{text:'Unverified',sources:['S1'],extra:true}]}}),model,schema),
  error=>error instanceof CompletionError&&error.code==='provider_output_invalid');
 assert.throws(()=>readDeepSeekResult(accepted({response:{answer:[{text:'Claim',sources:'S1'}]}}),model,schema),
  error=>error instanceof CompletionError&&error.code==='provider_output_invalid');
 assert.throws(()=>readDeepSeekResult(accepted({response:{answer:[]},model:'unexpected/model'}),model,schema),
  error=>error instanceof CompletionError&&error.code==='provider_model_mismatch');
 assert.throws(()=>readDeepSeekResult(accepted({response:{refusal:true}}),model,schema),
  error=>error instanceof CompletionError&&error.code==='provider_refusal');
});

test('Gemma retains its independent disabled-thinking JSON-object adapter',async()=>{
 let body;
 const ai={async run(_model,payload){body=payload;return Response.json({response:{answer:[]}})}};
 const response=await runWorkersCompletion({model:workersModels.general,ai},messages,512,schema,AbortSignal.timeout(2000));
 assert.equal(response.status,200);
 assert.deepEqual(body.response_format,{type:'json_object'});
 assert.equal(body.chat_template_kwargs.enable_thinking,false);
 assert.equal(body.reasoning_effort,undefined);
});
