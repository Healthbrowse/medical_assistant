import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareMedbrowseBrief,medbrowseBriefEnabled,requestMedbrowseBrief,decodeMedbrowseBrief,medbrowseHaikuModel,medbrowseMiniModel} from '../server/medbrowse-brief-pilot.mjs';
import {withModelFallback} from '../server/model-failover.mjs';
import {prepareCitedReview,applyCitedReview,presentCited} from '../server/model-cited.mjs';

const env={HEALTHBROWSE_ENV:'staging',MEDBROWSE_BRIEF_PILOT:'on',MEDBROWSE_ANTHROPIC_API_KEY:'fixture-anthropic',MEDBROWSE_OPENAI_API_KEY:'fixture-openai'};
const input={question:'What is itching?',topic:'Itching',role:'General reader',mode:'search',deck:0};
const index=new Map([['itching','Itching'],['scabies','Scabies']]);
const sources=Array.from({length:7},(_,i)=>({id:'S'+(i+1),text:'Itching is an irritating sensation that makes you want to scratch your skin.',heading:'Itching',title:'Itching',url:'https://medlineplus.gov/itching.html',sourceType:'patient-education',scopeTerms:[]}));
const prepared={evidence:{sources,style:'Plain-language answer',topic:'Itching'},schema:{properties:{answer:{maxItems:4}}},
 messages:[{role:'system',content:'Use only supplied evidence.'}],overviewDecks:[],deckEvidence:[]};
const prepare=(overrides={},request=input,p=prepared)=>prepareMedbrowseBrief({...env,...overrides},request,index,p);

test('pilot is off by default, staging only, and requires its own primary credential',()=>{
 assert.equal(medbrowseBriefEnabled({}),false);
 assert.equal(prepare({HEALTHBROWSE_ENV:'production'}),null);
 assert.equal(prepare({MEDBROWSE_BRIEF_PILOT:'off'}),null);
 assert.equal(prepare({MEDBROWSE_ANTHROPIC_API_KEY:'',SARVAM_API_KEY:'not-a-claude-key'}),null);
 assert.equal(prepare({MODEL_DISABLED_MODELS:medbrowseHaikuModel}),null);
 assert.equal(prepare({MEDBROWSE_OPENAI_API_KEY:''}).backup,null);
 assert.equal(prepare({MODEL_DISABLED_MODELS:medbrowseMiniModel}).backup,null);
});
test('public medical brief has six passages, bounded answer shape, and no context or deck changes',()=>{
 const pilot=prepare(),packet=JSON.parse(pilot.messages[1].content);
 assert.equal(pilot.primary.model,medbrowseHaikuModel);
 assert.equal(pilot.backup.model,medbrowseMiniModel);
 assert.equal(packet.question,'What is Itching?');
 assert.equal(packet.evidence.length,6);
 assert.deepEqual(Object.keys(packet).sort(),['evidence','question','topic']);
 assert.deepEqual(pilot.schema.properties.answer.items.properties.sources.items.enum,['S1','S2','S3','S4','S5','S6']);
 assert.match(pilot.messages[0].content,/up to 4 concise complete sentences/);
 for(const change of [{role:'Medical professional'},{deck:2},{browserModel:'existing-model'},
   {mode:'chat',buddyModel:'sarvam'},{mode:'chat',history:['private follow-up']},
   {browserContext:'private context'},{attachments:[]},{clinicalContext:{}},
   {question:'What is itching? An unrelated private detail follows.'}]){
  assert.equal(prepare({}, {...input,...change}),null,JSON.stringify(change));
 }
 for(const change of [{overviewDecks:[{deck:1}]},{deckEvidence:[{deck:1}]},{briefGeneral:true}]){
  assert.equal(prepare({},input,{...prepared,...change}),null);
 }
 for(const change of [{documentMode:true},{symptomPilot:true},{dailyPressure:true}]){
  assert.equal(prepare({},input,{...prepared,evidence:{...prepared.evidence,...change}}),null);
 }
 assert.equal(prepare({}, {...input,mode:'chat'}).primary.model,medbrowseHaikuModel);
});
test('provider-specific strict schema requests keep keys separate and prevent redirects',async()=>{
 const pilot=prepare(),signal=new AbortController().signal,calls=[];
 const fetcher=async(url,init)=>{calls.push({url,init,body:JSON.parse(init.body)});return new Response('{}')};
 for(const config of [pilot.primary,pilot.backup])await requestMedbrowseBrief(config,pilot.messages,signal,pilot.maxTokens,pilot.schema,fetcher);
 assert.equal(calls[0].url,'https://api.anthropic.com/v1/messages');
 assert.equal(calls[0].init.headers['x-api-key'],'fixture-anthropic');
 assert.equal(calls[0].init.headers.Authorization,undefined);
 assert.deepEqual(calls[0].body.output_config.format.schema,pilot.schema);
 assert.equal(calls[1].url,'https://api.openai.com/v1/chat/completions');
 assert.equal(calls[1].init.headers.Authorization,'Bearer fixture-openai');
 assert.equal(calls[1].init.headers['x-api-key'],undefined);
 assert.equal(calls[1].body.response_format.json_schema.strict,true);
 assert.equal(calls[1].body.max_completion_tokens,900);
 assert.equal(calls.every(c=>c.init.redirect==='manual'&&c.init.signal===signal),true);
});
const good={answer:[{text:'Itching is a sensation that makes you want to scratch your skin.',sources:['S1']}]};
const anthropic=(value,extra={})=>({model:medbrowseHaikuModel,stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(value)}],...extra});
const openai=(value,extra={})=>({model:medbrowseMiniModel,choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}],...extra});
test('model identity, strict shape, citation IDs, size and refusals are checked',()=>{
 const p=prepare(),read=value=>decodeMedbrowseBrief(p.primary,value,p.schema);
 assert.deepEqual(read(anthropic(good)),good);
 assert.deepEqual(decodeMedbrowseBrief(p.backup,openai(good),p.schema),good);
 assert.throws(()=>read(anthropic(good,{model:'another-model'})),{code:'provider_model_mismatch'});
 assert.throws(()=>read(anthropic(good,{stop_reason:'refusal'})),{code:'provider_refusal'});
 assert.throws(()=>read(anthropic(good,{stop_reason:'max_tokens'})),{code:'provider_output_truncated'});
 for(const bad of [{answer:[{text:'Unsupported claim.',sources:['S7']}]},{answer:[{text:'No citations.',sources:[]}]},
   {answer:[{text:'x'.repeat(321),sources:['S1']}]},{answer:Array(5).fill(good.answer[0])},
   {answer:good.answer,deckClaims:[]}]){
  assert.throws(()=>read(anthropic(bad)),{code:'provider_output_invalid'});
 }
});
test('existing failover retries infrastructure failures, not safety refusals',async()=>{
 const p=prepare(),signal=new AbortController().signal,calls=[];
 const success=await withModelFallback(p.primary,p.backup,signal,2000,async(config)=>{
  calls.push(config.model);
  return config===p.primary?{response:new Response(null,{status:429})}:{response:new Response(null),value:good};
 });
 assert.deepEqual(calls,[medbrowseHaikuModel,medbrowseMiniModel]);
 assert.equal(success.config.model,medbrowseMiniModel);
 calls.length=0;
 await assert.rejects(()=>withModelFallback(p.primary,p.backup,signal,2000,async(config)=>{
  calls.push(config.model);
  return {response:new Response(null),value:decodeMedbrowseBrief(config,anthropic(good,{stop_reason:'refusal'}),p.schema)};
 }),{code:'provider_refusal'});
 assert.deepEqual(calls,[medbrowseHaikuModel]);
});
test('a brief still needs the existing citation/support review to display as generated',()=>{
 const p=prepare(),reviewPrepared={...prepared,evidence:{...prepared.evidence,sources:p.sources}};
 const draft=decodeMedbrowseBrief(p.primary,anthropic(good),p.schema);
 const check=prepareCitedReview(draft,reviewPrepared,input);
 assert.equal(check.claims.length,1);
 const rejected=applyCitedReview({checks:[{id:'C1',verdict:'unsupported',sources:[]}]},check,reviewPrepared,input);
 assert.equal(rejected.answer.length,0);
 const fallback=presentCited(rejected,prepared,input,medbrowseHaikuModel);
 assert.equal(fallback.answer.generation,undefined);
 const approved=applyCitedReview({checks:[{id:'C1',verdict:'supported',sources:['S1']}]},check,reviewPrepared,input);
 const generated=presentCited(approved,prepared,input,medbrowseHaikuModel);
 assert.equal(generated.answer.generation.model,medbrowseHaikuModel);
 assert.equal(generated.answer.blocks[0].references[0].id,'S1');
 assert.deepEqual(generated.decks,[]);
});
