// Narrow Part 10 preview for one native grayscale image. Only return allowlisted labels, never raw metadata.
// DICOM PS3.16 Annex L, mapped to the viewer's broad site choices.
// Exact matches only. Do not use names, free-text descriptions or filenames.
const regions=new Map();
for(const [label,terms] of [
 ['Thoracic / Lung','CHEST THORAX LUNG LUNGS MEDIASTINUM'],
 ['Breast / Axilla','BREAST AXILLA'],
 ['Brain / CNS','BRAIN CEREBRUM CEREBELLUM'],
 ['Head and neck','HEAD HEADNECK NECK FACE SKULL SINUS SINUSES ORBIT THYROID'],
 ['Abdomen / Liver','ABDOMEN LIVER PANCREAS SPLEEN GALLBLADDER'],
 ['Pelvis','PELVIS UTERUS PROSTATE OVARY'],
 ['Cardiac / Vascular','HEART CARDIAC AORTA CAROTID'],
 ['Spine','SPINE CSPINE TSPINE LSPINE CTSPINE TLSPINE LSSPINE'],
 ['Kidney / Urinary','KIDNEY KIDNEYS BLADDER URINARYTRACT'],
 ['Musculoskeletal','KNEE HIP SHOULDER ELBOW ANKLE FOOT HAND WRIST ARM LEG HUMERUS FEMUR TIBIA FIBULA FOREARM THIGH PATELLA'],
 ['Whole body','WHOLEBODY'],['Skin','SKIN']
])for(const code of terms.split(' '))regions.set(code,label);
const scanTypes=new Map(Object.entries({MR:'MRI',CT:'CT',MG:'Mammography',US:'Ultrasound',DX:'X-ray',CR:'X-ray',XR:'X-ray',DR:'X-ray',PT:'PET',NM:'Nuclear medicine',RF:'Fluoroscopy'}));
const fail=message=>{throw Error(message||'Invalid or incomplete DICOM image. Export one synthetic frame as PNG.')};
const longVR=new Set(['OB','OD','OF','OL','OV','OW','SQ','SV','UC','UN','UR','UT','UV']);
export function dicomPreview(buffer,{structured=false}={}){
 const v=new DataView(buffer),length=v.byteLength;
 const u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);
 const ascii=(p,n)=>new TextDecoder().decode(new Uint8Array(buffer,p,n)).replaceAll('\0','').trim();
 if(length<144||length>24*1024*1024||ascii(128,4)!=='DICM')fail();
 let p=132,syntax='',start=0,size=0;
 const fields=new Map();
 for(let count=0;count<20000&&p+8<=length;count++){
  const group=u16(p),tag=group*65536+u16(p+2);
  if(group!==2&&!syntax)fail();
  const explicit=group===2||syntax==='1.2.840.10008.1.2.1';
  const wide=explicit&&longVR.has(ascii(p+4,2));
  if(wide&&p+12>length)fail();
  const n=wide?u32(p+8):explicit?u16(p+6):u32(p+4);
  p+=wide?12:8;
  if(n===0xffffffff)fail('Undefined-length sequences and compressed frames need a PNG export.');
  if(n%2||p+n>length)fail();
  if(tag===0x00020010){
   if(n>66)fail();
   syntax=ascii(p,n);
   if(!['1.2.840.10008.1.2','1.2.840.10008.1.2.1'].includes(syntax))
    fail('Use uncompressed little-endian DICOM or export a single PNG.');
  }
  if(tag===0x7fe00010){start=p;size=n;break}
  if(group===0x28||tag===0x00080060||(structured&&tag===0x00180015)){
   if(fields.has(tag))fail();
   fields.set(tag,{p,n});
  }
  p+=n;
 }
 if(!start)fail();
 const number=id=>{
  const field=fields.get(0x280000+id);
  if(field?.n!==2)fail();
  return u16(field.p);
 };
 const text=(tag,fallback='')=>{
  const f=fields.get(tag);
  if(!f)return fallback;
  if(f.n>256)fail();
  return ascii(f.p,f.n).split('\\')[0];
 };
 const modality=text(0x80060),photo=text(0x280004);
 if(structured?!scanTypes.has(modality):!['MR','DX','CR','XR','DR','MG'].includes(modality))fail('Unsupported DICOM modality. Export a single frame as PNG.');
 const body=fields.get(0x00180015);
 const site=body&&body.n<=16?regions.get(ascii(body.p,body.n).toUpperCase()):undefined;
 if(Number(text(0x280008,'1'))!==1)fail('Select a single DICOM frame. Multi-frame studies are unsupported.');
 if(!['MONOCHROME1','MONOCHROME2'].includes(photo)||number(2)!==1)fail('Only grayscale DICOM is supported.');
 const height=number(16),width=number(17),pixels=width*height;
 const bits=number(256),stored=number(257),high=number(258),signed=number(259);
 if(!pixels||pixels>16000000||Math.max(width,height)>8192||![8,16].includes(bits)||!stored||stored>bits||
    high!==stored-1||signed>1||size!==Math.ceil(pixels*bits/16)*2)fail();
 if(fields.has(0x283000)||fields.has(0x283010)||text(0x281056,'LINEAR')!=='LINEAR')
  fail('Unsupported display transform. Export an already windowed PNG.');
 const slope=Number(text(0x281053,'1')),offset=Number(text(0x281052,'0'));
 if(!Number.isFinite(slope)||!slope||!Number.isFinite(offset))fail();
 const range=2**stored;
 function value(i){
  let raw=(bits===8?v.getUint8(start+i):u16(start+i*2))&(range-1);
  if(signed&&raw>=range/2)raw-=range;
  return raw*slope+offset;
 }
 let low=Infinity,highValue=-Infinity,windowed=false;
 if(fields.has(0x281050)&&fields.has(0x281051)){
  const center=Number(text(0x281050)),span=Number(text(0x281051));
  if(!Number.isFinite(center)||!Number.isFinite(span)||span<1)fail();
  low=center-span/2;highValue=low+span-1;windowed=true;
 }else{
  for(let i=0;i<pixels;i++){const x=value(i);low=Math.min(low,x);highValue=Math.max(highValue,x)}
 }
 if(!Number.isFinite(low)||!Number.isFinite(highValue))fail();
 const scale=Math.min(1,2048/Math.max(height,width));
 const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
 const gray=new Uint8ClampedArray(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const z=value(Math.floor((y+.5)*height/h)*width+Math.floor((x+.5)*width/w));
  const tone=highValue===low?(z>low?255:0):255*(z-low)/(highValue-low);
  gray[y*w+x]=photo==='MONOCHROME1'?255-tone:tone;
 }
 return {gray,width:w,height:h,windowed,...(structured?{modality:scanTypes.get(modality),site}:{})};
}
