import test from 'node:test';
import assert from 'node:assert/strict';
import {translateAnswer} from '../server/translation.mjs';

test('translation uses a fixed Hindi target and preserves order',async()=>{
  const ai={run:async(model,input)=>{
    assert.equal(model,'@cf/meta/m2m100-1.2b');
    assert.equal(input.source_lang,'english');
    assert.equal(input.target_lang,'hindi');
    return {translated_text:input.text==='Day 2'?'दिन २':'जानकारी'};
  }};
  const result=await translateAnswer(ai,{texts:['Day 2','Information']});
  assert.deepEqual(result.body.translations,['दिन २','जानकारी']);
});

test('rejects sensitive or excessive input before inference',async()=>{
  let calls=0;
  for(const texts of [[],['MRN 1234'],[null],Array(5).fill('test'),['a'.repeat(1201)]]){
    assert.equal((await translateAnswer({run:()=>calls++},{texts})).status,422);
  }
  assert.equal(calls,0);
});

test('missing provider, changed numbers and provider errors leave English available',async()=>{
  const body={texts:['Day 2']};
  assert.equal((await translateAnswer(null,body)).status,503);
  for(const run of [()=>({translated_text:'दिन 3'}),()=>({translated_text:'Day 2'}),()=>{throw Error()}]){
    assert.deepEqual((await translateAnswer({run},body)).body.translations,[null]);
  }
});

test('rejects changed units, thresholds and lost quantities independently',async()=>{
  const outputs=['मात्रा 5g','सीमा >8','दिन','मात्रा ५ mg'];
  const ai={run:async()=>({translated_text:outputs.shift()})};
  const {body}=await translateAnswer(ai,{texts:['Amount 5mg','Limit <8','Day 2','Amount 5 mg']});
  assert.deepEqual(body.translations,[null,null,null,'मात्रा ५ mg']);
});
