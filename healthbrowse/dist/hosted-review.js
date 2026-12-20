import {reportText,imageData} from './local-medgemma.js';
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

export function hostedPanel(files,signal,{available,review,upload,send}){
 const panel=el('section'),out=el('div');
 panel.className='report-summary device-review';
 out.setAttribute('role','status');
 const button=(title,click)=>Object.assign(el('button',title),{type:'button',onclick:click});
 const fallback=button(files.length?'Review written findings without AI':'Attach a written report',files.length?review:upload);
 panel.append(el('h4','Report & image review'),fallback);
 if(!available){
  panel.append(el('p','Hosted AI is unavailable. Written findings can still be reviewed here.'));
  return panel;
 }
 const image=el('input'),imageLabel=el('label','Choose one synthetic PNG or JPEG (up to 5 MiB)');
 image.type='file';image.accept='image/png,image/jpeg';imageLabel.append(image);
 const confirm=el('input'),label=el('label',' I confirm the selected example is synthetic and contains no personal details, including visible labels.');
 confirm.type='checkbox';label.prepend(confirm);
 const report=button('Send report to Cloudflare',()=>run(false));
 const scan=button('Send image to Cloudflare',()=>run(true));
 let busy=false;
 function sync(){
  fallback.disabled=image.disabled=confirm.disabled=busy;
  report.disabled=busy||!confirm.checked||files.length!==1;
  scan.disabled=busy||!confirm.checked||!image.files.length;
 }
 image.onchange=()=>{out.textContent='';confirm.checked=false;sync()};
 confirm.onchange=sync;
 async function run(vision){
  if(signal.aborted||busy||!confirm.checked||(vision?scan:report).disabled)return;
  busy=true;sync();
  const task=AbortSignal.any([signal,AbortSignal.timeout(75000)]);
  out.textContent='Preparing the selected example…';
  try{
   let input;
   try{
    input=vision?{image:await imageData(image.files[0])}:{report:reportText(files)};
    if(input.report?.length>12000)throw Error();
   }catch{out.textContent='Use a report up to 12,000 characters or a smaller PNG/JPEG up to 5 MiB and 12 MP.';return}
   task.throwIfAborted();
   out.textContent='Requesting a research draft from Cloudflare…';
   const result=await send({...input,synthetic:true,consent:'cloudflare-qwen-v1'},task);
   task.throwIfAborted();
   if(result?.model!==model||result.kind!==(vision?'image':'report')||result.researchOnly!==true||
     typeof result.answer!=='string'||!result.answer.trim())throw {status:502};
   out.textContent='Qwen 3.8 27B · Unverified research draft. Check the source. Do not use for care.\n\n'+result.answer;
  }catch(error){
   if(!signal.aborted)out.textContent=task.aborted?'Review timed out. No automatic retry.':messages[error.status]||'Review could not finish. Check your connection and reopen the agent.';
  }finally{busy=false;confirm.checked=false;sync()}
 }
 panel.append(el('p',files.length===1?'One checked report attached.':files.length?'Keep one report attached for text review.':'You can also review a single image.'),imageLabel,
  el('p','Qwen 3.8 27B runs on Cloudflare Workers AI. Only the report text or image you choose to send goes to the model. Provider data policies apply. Never upload patient records.'),
  label);
 if(files.length===1)panel.append(report);
 panel.append(scan,out);
 signal.addEventListener('abort',()=>{image.value='';panel.replaceChildren()},{once:true});
 sync();
 return panel;
}
