import test from 'node:test';
import assert from 'node:assert/strict';
import {dicomPreview} from '../dist/dicom-preview.js';
import {scanPreview} from '../dist/scan-preview.js';
import {prepareHosted} from '../server/hosted-review.mjs';
const word=x=>{const b=Buffer.alloc(2);b.writeUInt16LE(x);return b};
const long=x=>{const b=Buffer.alloc(4);b.writeUInt32LE(x);return b};
function fixture({modality='MR',bodyPart,photo='MONOCHROME2',implicit=false,frames=1,compressed=false,bits=16,signed=0}={}){
 const chunks=[Buffer.alloc(128),Buffer.from('DICM')];
 function add(g,k,vr,value){
  let data=typeof value==='number'?word(value):Buffer.from(value);
  if(data.length%2)data=Buffer.concat([data,Buffer.from(vr==='UI'?'\0':' ')]);
  chunks.push(word(g),word(k));
  if(g!==2&&implicit)chunks.push(long(data.length));
  else{
   chunks.push(Buffer.from(vr));
   if(vr==='OW'||vr==='OB')chunks.push(word(0),long(data.length));
   else chunks.push(word(data.length));
  }
  chunks.push(data);
 }
 add(2,16,'UI','1.2.840.10008.1.2'+(compressed?'.4.50':implicit?'':'.1'));
 add(8,96,'CS',modality);
 add(16,16,'PN','SYNTHETIC^TEST');
 if(bodyPart)add(24,21,'CS',bodyPart);
 add(40,2,'US',1);add(40,4,'CS',photo);add(40,8,'IS',String(frames));
 add(40,16,'US',2);add(40,17,'US',2);
 add(40,256,'US',bits);add(40,257,'US',bits);add(40,258,'US',bits-1);add(40,259,'US',signed);
 if(bits===8){add(40,0x1050,'DS','128');add(40,0x1051,'DS','256')}
 add(0x7fe0,16,bits===8?'OB':'OW',bits===8?[0,85,170,255]:Buffer.concat((signed?[65535,0,1,2]:[0,1,2,3]).map(word)));
 return Uint8Array.from(Buffer.concat(chunks)).buffer;
}
test('synthetic MRI and X-ray pixel order, signed values, window and inverse contrast',()=>{
 const mr=dicomPreview(fixture({signed:1}));
 assert.deepEqual([...mr.gray],[0,85,170,255]);
 assert.equal(mr.windowed,false);
 const dx=dicomPreview(fixture({implicit:true,modality:'DX',bits:8,photo:'MONOCHROME1'}));
 assert.deepEqual([...dx.gray],[255,170,85,0]);assert.equal(dx.windowed,true);
 assert.ok(!JSON.stringify(dx).includes('SYNTHETIC'));
});
test('reject truncated, multi-frame, compressed and non-target DICOM files',()=>{
 for(const input of [fixture().slice(0,-2),fixture({compressed:true}),fixture({frames:2}),fixture({modality:'CT'}),fixture({photo:'RGB'})])
  assert.throws(()=>dicomPreview(input));
});
test('oversize and unsupported uploads stop before inference',async()=>{
 await assert.rejects(scanPreview({size:25*1024*1024}),/24 MiB/);
 await assert.rejects(scanPreview(new File(['bad'],'fake.zip')),/unsupported/);
});
test('handwriting has transcription rules and scan instructions cannot be supplied by users',()=>{
 const payload={synthetic:true,consent:'cloudflare-qwen-v1',image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAALSURBVAiZY2BABwAAEgABb/pjtwAAAABJRU5ErkJggg=='};
 const prompt=task=>prepareHosted({...payload,task}).content[0].text;
 assert.match(prompt('handwriting'),/\[unclear\]/);
 assert.match(prompt('scan'),/MRI or X-ray/);
 assert.match(prompt('auto'),/prescription/);
 assert.throws(()=>prompt('invent medication'));
});

test('structured review supports native single grayscale CT and ultrasound only with explicit opt-in',()=>{
 for(const [modality,label] of [['CT','CT'],['US','Ultrasound'],['MG','Mammography']]){
  assert.equal(dicomPreview(fixture({modality}),{structured:true}).modality,label);
  assert.throws(()=>dicomPreview(fixture({modality,frames:2}),{structured:true}));
 }
});
test('display measurements describe pixels only and mark empty zones unavailable',async()=>{
 const {displayStats}=await import('../dist/scan-review.js');
 const frame={width:20,height:20,data:new Uint8ClampedArray(1600)};
 assert.equal(displayStats(frame)['Core high signal'],'Unavailable');
 frame.data.fill(255);
 assert.deepEqual(displayStats(frame),{'Mean luminance':'255 / 255','Contrast spread':'SD 0','Core high signal':'100.0%','Rim high signal':'100.0%'});
});
test('structured scan derives fixed modality and site labels without disclosing DICOM metadata',()=>{
 for(const [modality,bodyPart,type,site] of [
  ['CT','CHEST','CT','Thoracic / Lung'],['MR','BRAIN','MRI','Brain / CNS'],
  ['CR','KNEE','X-ray','Musculoskeletal'],['US','KIDNEY','Ultrasound','Kidney / Urinary'],
  ['MG','BREAST','Mammography','Breast / Axilla'],['PT','WHOLEBODY','PET','Whole body'],
  ['RF','CSPINE','Fluoroscopy','Spine'],['NM','HEART','Nuclear medicine','Cardiac / Vascular']
 ]){
  for(const implicit of [true,false]){
   const frame=dicomPreview(fixture({modality,bodyPart,implicit}),{structured:true});
   assert.equal(frame.modality,type);assert.equal(frame.site,site);
   assert.doesNotMatch(JSON.stringify(frame),/SYNTHETIC/);
  }
 }
 for(const bodyPart of [undefined,'UNKNOWN','CHESTABDOMEN','CHEST\\BRAIN','SYNTHETIC^TEST','x'.repeat(300)]){
  const frame=dicomPreview(fixture({bodyPart}),{structured:true});
  assert.equal(frame.site,undefined);
  assert.doesNotMatch(JSON.stringify(frame),/SYNTHETIC/);
 }
});
