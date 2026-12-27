import {scanPanel} from './scan-review.js';
import {scanPreview,scanTypes} from './scan-preview.js';
import {reportText} from './local-medgemma.js';
const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const model='@cf/qwen/qwen3.8-27b';
const messages={
 401:'Sign in again to review this example.',
 403:'Access changed. Reopen the agent to check your credentials and agreement.',
 409:'Your account changed. Reopen the agent.',
 413:'The input is too large. Choose a smaller file.',
 422:'Use a synthetic example without identifiers. Check the file type and size.',
 429:'The hourly review limit was reached. Try again later.',
 502:'The provider did not return a complete, usable draft.',
 503:'Cloudflare review is unavailable. Try again later.'
};

// Both agent entries share a single active review. Switching clears any
// draft and consent, but preserves the selected local file and PDF page.
export function hostedPanel(files,signal,options){
 if(options.scanOnly)return scanPanel(files,signal,{...options,remember:()=>{}});
 const panel=el('section'),tabs=el('div'),body=el('div');
 tabs.className='oa-actions scan-tasks';
 let selected=options.initialFile,page=1,session,active;
 const choose=(title,scan)=>Object.assign(el('button',title),{type:'button',onclick:()=>open(scan)});
 const scans=choose('Scan findings',true),documents=choose('Reports & handwriting',false);
 tabs.append(scans,documents);
 panel.append(el('h4',options.clinical?'Clinical Findings Agent':'Report & image review'),tabs,body);
 function open(scan){
  if(signal.aborted||active===scan)return;
  active=scan;
  session?.abort();session=new AbortController();
  scans.setAttribute('aria-pressed',String(scan));
  documents.setAttribute('aria-pressed',String(!scan));
  const settings={...options,initialFile:selected,initialPage:page,
   remember:(file,number)=>{selected=file;page=number},
   switchToScan:()=>open(true)};
  const view=(scan?scanPanel:documentPanel)(files,session.signal,settings);
  body.replaceChildren(view);
 }
 signal.addEventListener('abort',()=>{session?.abort();selected=null;panel.replaceChildren()},{once:true});
 open(Boolean(options.clinical||selected||!files.length));
 return panel;
}
function documentPanel(files,signal,{available,review,upload,send,initialFile,initialPage,remember,switchToScan}){
 const panel=el('section'),out=el('div');
 panel.className='report-summary device-review';
 out.setAttribute('role','status');
 const button=(title,click)=>Object.assign(el('button',title),{type:'button',onclick:click});
 const fallback=button(files.length?'Review written findings without AI':'Attach a written report',files.length?review:upload);
 panel.append(fallback);
 const image=el('input'),imageLabel=el('label','Photo or scanned PDF · up to 24 MiB');
 image.type='file';image.accept=scanTypes;imageLabel.append(image);
 const preview=el('div'),page=el('select'),mode=el('select');
 page.hidden=true;page.setAttribute('aria-label','PDF page to preview');
 mode.setAttribute('aria-label','Review task');
 for(const [value,title] of [['handwriting','Transcribe report or prescription'],['auto','Identify document or scan']]){
  mode.append(Object.assign(el('option',title),{value}));
 }
 let selected=null,prepared=null,generation=0,loading=false;
 async function load(file,number=1){
  const version=++generation;
  remember(file,number);
  selected=file;prepared=null;confirm.checked=false;preview.replaceChildren();
  page.hidden=true;loading=Boolean(file);sync();
  out.textContent=file?'Preparing a local preview…':'';
  if(!file)return;
  try{
   const result=await scanPreview(file,number,{structured:true});
   if(version!==generation||signal.aborted)return;
   const {canvas,pages,note,dicom}=result;
   if(dicom){out.textContent='Choose Scan findings to review this DICOM, or upload a written page here.';return}
   canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Selected image preview');
   preview.append(canvas,el('small',canvas.width+' × '+canvas.height+' px. '+note));
   if(pages>1){
    page.replaceChildren();
    for(let i=1;i<=pages;i++)page.append(Object.assign(el('option','Page '+i+' of '+pages),{value:String(i)}));
    page.value=String(number);page.hidden=false;
   }
   prepared=result.image;
   out.textContent=available?'Check the preview before sending. Only the displayed image will be shared.':'Local preview only. Hosted review is unavailable.';
  }catch(error){
   if(version===generation&&!signal.aborted)out.textContent=error.message||'Unable to load the selected file.';
  }finally{
   if(version===generation&&!signal.aborted){
    if(prepared)preview.append(button('Use this image for scan findings',switchToScan));
    loading=false;sync();
   }
  }
 }
 const confirm=el('input'),label=el('label',' I confirm the selected example is synthetic and contains no personal details, including visible labels.');
 confirm.type='checkbox';label.prepend(confirm);
 const report=button('Send report to Cloudflare',()=>run(false));
 const scan=button('Send image to Cloudflare',()=>run(true));
 let busy=false;
 function sync(){
  fallback.disabled=image.disabled=page.disabled=busy;
  confirm.disabled=busy||loading||!available;
  mode.disabled=busy||loading;
  report.disabled=!available||loading||busy||!confirm.checked||files.length!==1;
  scan.disabled=!available||loading||busy||!confirm.checked||!prepared;
 }
 image.onchange=()=>{mode.value='handwriting';return load(image.files[0])};
 page.onchange=()=>load(selected,Number(page.value));
 mode.onchange=()=>{confirm.checked=false;out.textContent='';sync()};
 confirm.onchange=sync;
 async function run(vision){
  if(signal.aborted||busy||!confirm.checked||(vision?scan:report).disabled)return;
  busy=true;sync();
  const task=AbortSignal.any([signal,AbortSignal.timeout(75000)]);
  out.textContent='Preparing the selected example…';
  try{
   let input;
   try{
    input=vision?{image:prepared,task:mode.value}:{report:reportText(files)};
    if(input.report?.length>12000)throw Error();
   }catch{out.textContent='Use one reviewed report up to 12,000 characters or choose a readable image.';return}
   task.throwIfAborted();
   out.textContent='Requesting a research draft from Cloudflare…';
   const result=await send({...input,synthetic:true,consent:'cloudflare-qwen-v1'},task);
   task.throwIfAborted();
   if(result?.model!==model||result.kind!==(vision?'image':'report')||result.researchOnly!==true||
     typeof result.answer!=='string'||!result.answer.trim())throw {status:502};
   out.textContent='Qwen 3.8 27B · Unverified draft. Never use this to diagnose, dispense or take medicine. Check every word and number against the original.\n\n'+result.answer;
  }catch(error){
   if(!signal.aborted)out.textContent=task.aborted?'Review timed out. No automatic retry.':messages[error.status]||'Review could not finish. Check your connection and reopen the agent.';
  }finally{busy=false;confirm.checked=false;sync()}
 }
 panel.append(el('p',files.length===1?'One checked report attached.':files.length?'Keep one report attached for text review.':'Choose a synthetic prescription, report or scan.'),imageLabel,page,preview,mode,
  el('p','Qwen 3.8 27B runs on Cloudflare Workers AI. Only the report text or image you choose to send goes to the model. Provider data policies apply. Never upload patient records.'),
  label);
 if(!available)out.textContent='Local preview only. Hosted review is unavailable.';
 if(files.length===1)panel.append(report);
 panel.append(scan,out);
 signal.addEventListener('abort',()=>{generation++;prepared=selected=null;image.value='';panel.replaceChildren()},{once:true});
 sync();
 if(initialFile)void load(initialFile,initialPage);
 return panel;
}
