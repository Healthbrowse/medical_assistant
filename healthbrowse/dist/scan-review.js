import {scanPreview,scanTypes} from './scan-preview.js';
import {modalities,sites,sections,notice,validDraft} from './scan-contract.js';
import {documentHasIdentifiers} from './document-policy.js';

const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const button=(text,onclick)=>Object.assign(el('button',text),{type:'button',onclick});
const label=(name,control)=>{const wrap=el('label',name);wrap.append(control);return wrap};
function choice(options){
 const select=el('select');
 select.append(new Option('Auto-detect','auto'));
 for(const item of options)select.append(new Option(item,item));
 return select;
}
const percentage=(high,total)=>total?(100*high/total).toFixed(1)+'%':'Unavailable';

// OncoAtlas display statistics, with elliptical zones for rectangular frames.
// Never infer tissue depth, an abnormality or a target from brightness.
export function displayStats({width,height,data}){
 let n=0,sum=0,square=0,core=0,brightCore=0,rim=0,brightRim=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4;
  const l=(.299*data[i]+.587*data[i+1]+.114*data[i+2])*data[i+3]/255;
  if(l<8)continue;
  sum+=l;square+=l*l;n++;
  const d=((x+.5)/width-.5)**2+((y+.5)/height-.5)**2;
  if(d<=.27**2){core++;if(l>145)brightCore++}
  else if(d<=.42**2){rim++;if(l>145)brightRim++}
 }
 const mean=sum/n;
 return {'Mean luminance':n?Math.round(mean)+' / 255':'Unavailable',
  'Contrast spread':n?'SD '+Math.round(Math.sqrt(Math.max(0,square/n-mean**2))):'Unavailable',
  'Core high signal':percentage(brightCore,core),'Rim high signal':percentage(brightRim,rim)};
}
const method='Display pixels only. Core and rim are geometric zones, not tissue depth. Bright pixels exceed 145/255. Values below 8 are excluded. View controls do not change measurements or the frame sent.';
function viewer(frame,stats){
 const box=el('div','','oa-view'),viewport=el('div','','oa-port'),stage=el('div','','oa-stage');
 const guides=el('div','','oa-guides'),focus=el('div','','oa-focus');
 focus.hidden=true;guides.append(focus);
 viewport.append(stage);stage.append(frame,guides);
 frame.setAttribute('aria-label','Synthetic scan frame');frame.setAttribute('role','img');
 const controls=el('div','','oa-grid'),legend=el('div','','oa-legend');
 legend.append(el('span','● Central zone'),el('span','● Outer band'),el('span','● Manual focus'));
 function range(name,min,max,initial,suffix){
  const slider=Object.assign(el('input'),{type:'range',min,max,value:initial});
  const output=el('output'),wrap=el('label',name);
  wrap.append(output,slider);controls.append(wrap);
  slider.oninput=()=>{output.value=slider.value+suffix;draw()};
  return slider;
 }
 const level=range('Window level',-100,100,0,''),width=range('Window width',25,300,100,'%'),zoom=range('Zoom',50,300,100,'%');
 const context=frame.getContext("2d"),raw=context.getImageData(0,0,frame.width,frame.height).data;
 const display=context.createImageData(frame.width,frame.height);
 function draw(){
  // Apply linear windowing to the rendered 8-bit preview, never to source data.
  const gain=100/width.value,offset=127.5-(127.5+Number(level.value))*gain;
  const pixels=display;
  for(let i=0;i<raw.length;i+=4){
   for(let k=i;k<i+3;k++)pixels.data[k]=raw[k]*gain+offset;
   pixels.data[i+3]=raw[i+3];
  }
  context.putImageData(pixels,0,0);
  stage.style.width=zoom.value+'%';
 }
 const toggle=button('Hide zones',()=>{guides.hidden=!guides.hidden;toggle.textContent=guides.hidden?'Show zones':'Hide zones'});
 const reset=button('Reset view',()=>{
  level.value=0;width.value=zoom.value=100;
  for(const input of [level,width,zoom])input.previousSibling.value=input.value+(input===level?'':'%');
  draw();
 });
 reset.onclick();
 const clear=button('Clear focus',()=>{focus.hidden=true;clear.disabled=true});
 clear.disabled=true;
 stage.onclick=e=>{
  if(guides.hidden)return;
  const rect=stage.getBoundingClientRect();
  focus.style.left=(e.clientX-rect.left)/rect.width*100+'%';
  focus.style.top=(e.clientY-rect.top)/rect.height*100+'%';
  focus.hidden=false;clear.disabled=false;
 };
 const actions=el('div','','oa-actions');actions.append(toggle,reset,clear);
 const metrics=el('div','','oa-stats');
 for(const [name,value] of Object.entries(stats)){
  const tile=el('div',name);tile.append(el('strong',value));metrics.append(tile);
 }
 box.append(viewport,legend,controls,actions,metrics,el('small','Tap to mark a local focus. Windowing uses display values, not calibrated scan units. '+method));
 return box;
}

export function scanPanel(files,signal,{initialFile,initialPage=1,remember,available,verify,send}){
 const panel=el('section','','report-summary device-review oa-panel');
 const file=Object.assign(el('input'),{type:'file',accept:scanTypes});
 const page=el('select'),preview=el('div'),result=el('section'),message=el('div');
 message.setAttribute('role','status');page.hidden=true;page.setAttribute('aria-label','PDF frame');
 const modality=choice(modalities),site=choice(sites),fields=el('div','','oa-fields');
 const sources={modality:'',site:''},hints={modality:el('small'),site:el('small')};
 const controls={modality,site};
 function setField(key,value,source){
  controls[key].value=value||'auto';
  sources[key]=value?source:'';
  hints[key].textContent=!value?'Detected during analysis':value==='Other / Unknown'?'Uncertain · verify manually':source;
 }
 for(const [key,title] of [['modality','Scan modality'],['site','Anatomical site']]){
  const wrap=label(title,controls[key]);wrap.append(hints[key]);fields.append(wrap);
 }
 const confirm=Object.assign(el('input'),{type:'checkbox'});
 const consent=el('label',' I confirm this is a synthetic example without identifiers and agree to send the original preview, modality and site to Cloudflare Workers AI.');
 consent.prepend(confirm);
 const analyze=button('Analyze scan findings',run);analyze.className='oa-primary';
 panel.append(el('h4','Structured scan review'),el('small','Research only · One synthetic frame, up to 24 MiB. Never upload patient records.'),
  el('small','CT, MRI, X-ray, ultrasound or another image · photo, PDF page or supported single-frame grayscale DICOM.'),label('Upload scan',file),page,preview,fields,el('small','DICOM tags are read on this device. Missing details are estimated during analysis. Verify both fields before using the draft.'),consent,analyze,message,result);
 let frame,selected,stats,busy=false,version=0;
 function sync(){
  file.disabled=page.disabled=site.disabled=busy;modality.disabled=busy;
  confirm.disabled=busy||!available||!frame;
  analyze.disabled=confirm.disabled||!confirm.checked||!site.value||!modality.value;
 }
 function invalidate(){
  version++;confirm.checked=false;result.replaceChildren();message.textContent=available?'':'Local preview only. Hosted review is unavailable.';sync();
 }
 async function load(input,num=1){
  remember(input,num);
  frame=null;selected=input;page.hidden=true;preview.replaceChildren();setField('modality');setField('site');
  invalidate();const id=version;
  if(!input)return;
  busy=true;sync();message.textContent='Preparing a local preview…';
  try{
   const data=await scanPreview(input,num,{structured:true});
   if(signal.aborted||id!==version)return;
   const {canvas,pages,note}=data;
   stats=displayStats(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height));
   preview.append(viewer(canvas,stats),el('small',note));
   frame=data;
   setField('modality',data.modality,'DICOM tag');
   setField('site',data.site,'DICOM tag');
   if(pages>1){
    page.replaceChildren(...Array.from({length:pages},(_,i)=>new Option('Page '+(i+1),String(i+1))));
    page.value=String(num);page.hidden=false;
   }
   message.textContent=available?'':'Local preview only. Hosted review is unavailable.';
  }catch(error){if(!signal.aborted)message.textContent=error.message}
  finally{busy=false;sync()}
 }
 file.onchange=()=>load(file.files[0]);page.onchange=()=>load(selected,Number(page.value));
 for(const [key,control] of Object.entries(controls))control.onchange=()=>{
  setField(key,control.value==='auto'?'':control.value,'Manual selection');
  invalidate();
 };
 confirm.onchange=sync;
 async function run(){
  if(signal.aborted||busy||analyze.disabled||!confirm.checked)return;
  result.replaceChildren();busy=true;sync();const pending=Object.keys(controls).filter(key=>controls[key].value==='auto');
  message.textContent=pending.length?'Detecting scan details and reviewing this frame…':'Reviewing this frame with Qwen…';
  const task=AbortSignal.any([signal,AbortSignal.timeout(75000)]);
  try{
   const response=await send({image:frame.image,modality:modality.value,site:site.value,task:'structured-scan',synthetic:true,consent:'cloudflare-qwen-v1'},task);
   task.throwIfAborted();
   if(response?.kind!=='image'||response.researchOnly!==true||response.model!=='@cf/qwen/qwen3.8-27b'||!validDraft(response.findings))throw Error();
   if(pending.some(key=>!(key==='site'?sites:modalities).includes(response.detected?.[key])))throw Error();
   for(const key of pending)setField(key,response.detected[key],'AI suggestion');
   message.textContent=pending.length?'Verify suggested labels. Change either field and analyze again to correct the review.':'';
   show(response.findings);
   result.tabIndex=-1;result.focus();
  }catch(error){
   if(!signal.aborted)message.textContent=task.aborted?'Review timed out.':error.status===429?'Hourly review limit reached.':error.status===403?'Clinician access changed. Reopen the agent.':'No usable review returned. Check the image, modality and site before trying again.';
  }finally{busy=false;confirm.checked=false;sync()}
 }
 function show(original){
  const id=version;
  const context=[modality.value+' ('+sources.modality+')',site.value+' ('+sources.site+')','Page '+(page.value&&!page.hidden?page.value:1),frame.canvas.width+' × '+frame.canvas.height+' px'].join(' · ');
  let draft={...original},edited=false;
  const current=()=>!signal.aborted&&version===id&&panel.contains(result)&&result.childElementCount>0;
  async function guarded(action){
   if(busy||!current())return;
   busy=true;sync();
   try{
    if(!await verify()){
     result.replaceChildren();message.textContent='Access changed. Reopen the agent.';return;
    }
    if(current())await action();
   }catch{if(current())message.textContent='Action unavailable. Check clinician access and try again.'}
   finally{busy=false;sync()}
  }
  function render(editing=false){
   const status=edited?'Clinician-edited draft':'AI draft';
   const actions=el('div','','oa-actions'),feedback=el('small');
   feedback.setAttribute('role','status');
   result.replaceChildren(el('h4','Structured imaging findings'),el('p',context),el('small',status+' · '+notice),actions,feedback);
   const inputs={};
   for(const [key,title] of Object.entries(sections)){
    const card=el('article','','oa-card oa-'+key);
    card.append(el('strong',title));
    if(key==='deep'||key==='superficial')card.append(el('small',key==='deep'?'Core high signal · '+stats['Core high signal']:'Rim high signal · '+stats['Rim high signal']));
    if(key==='indeterminate')card.append(el('small','Uncertain observations only. One frame cannot establish the cause.'));
    if(editing){
     inputs[key]=Object.assign(el('textarea'),{value:draft[key],maxLength:1000,rows:4});
     inputs[key].setAttribute('aria-label',title);card.append(inputs[key]);
    }else card.append(el('p',draft[key]));
    result.append(card);
   }
   if(editing){
    actions.append(button('Save edits',()=>guarded(()=>{
     const next=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value.trim()]));
     if(!validDraft(next)||Object.values(next).some(documentHasIdentifiers)){feedback.textContent='Complete all fields without identifiers.';return}
     draft=next;edited=true;render();
    })),button('Cancel',()=>render()));
    feedback.textContent='Local edits only. Closing the agent or changing the scan clears this draft.';
    return;
   }
   const rows=[['HealthBrowse AI','Imaging review'],[status,notice],['Frame',context],
    ...Object.entries(sections).map(([key,title])=>[title,draft[key]]),
    ['Display statistics',Object.entries(stats).map(([k,v])=>k+' · '+v).join('\n')+'\n'+method]];
   actions.append(button('Edit',()=>guarded(()=>render(true))),button('Copy',()=>guarded(async()=>{
    await navigator.clipboard.writeText(rows.map(row=>row.join('\n')).join('\n\n'));feedback.textContent='Copied';
   })));
   for(const format of ['Word','PDF'])actions.append(button(format,()=>guarded(async()=>{
    const {downloadReport}=await import('./scan-files.js');
    if(current())downloadReport(rows,format);
   })));
   if(edited)actions.append(button('Restore AI draft',()=>guarded(()=>{draft={...original};edited=false;render()})));
  }
  render();
 }
 signal.addEventListener('abort',()=>{version++;selected=frame=null;file.value='';panel.replaceChildren()},{once:true});
 invalidate();if(initialFile)void load(initialFile,initialPage);
 return panel;
}
