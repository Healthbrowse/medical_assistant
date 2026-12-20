import {reportText,imageData} from './local-medgemma.js';

const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const errors={
 runtime:'Unable to start LiteRT-LM. Check your connection and browser support.',
 loading:'The model could not load. Check the standard model file and available device memory.',
 generating:'No complete draft was returned. Try a shorter report or smaller image.',
 access:'Access could not be verified. Reopen the agent.',
 model:'Choose the complete medgemma-2-e4b-it.litertlm file (about 4.69 GB).',
 input:'Use one checked report up to 5,000 characters or a PNG/JPEG up to 5 MiB and 12 MP.',
 time:'Review stopped after five minutes. Try a smaller input.',
 cancelled:'Review cancelled.'
};
export function modelCandidate(file){
 return /^medgemma-2-e4b-it( \(\d+\))?\.litertlm$/i.test(file?.name||'')&&file.size>=4600000000&&file.size<=4800000000;
}

export async function deviceReview({model,input,signal,verify,status,spawn=()=>new Worker('/medgemma-device-worker.js',{type:'module',credentials:'omit'})}){
 if(!modelCandidate(model))throw Error('model');
 const check=async()=>{
  signal.throwIfAborted();
  if(!await verify().catch(()=>false))throw Error('access');
  signal.throwIfAborted();
 };
 await check();
 const worker=spawn();
 let abort;
 try{
  const answer=await new Promise((resolve,reject)=>{
   abort=()=>reject(Error(signal.reason?.name==='TimeoutError'?'time':'cancelled'));
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=worker.onmessageerror=()=>reject(Error('runtime'));
   worker.onmessage=({data})=>{
    if(data.failure)return reject(Error(data.failure));
    if(data.step==='loading')return status('Loading MedGemma 2 into device memory…');
    if(data.step==='generating')return status('Generating a draft on this device…');
    if(typeof data.answer!=='string'||!data.answer.trim()||data.answer.length>6000)return reject(Error('generating'));
    resolve(data.answer);
   };
   worker.postMessage({model,input});
  });
  await check();
  return answer;
 }finally{
  signal.removeEventListener('abort',abort);
  worker.terminate();
 }
}

async function pixels(file){
 const encoded=await imageData(file);
 const bytes=Uint8Array.from(atob(encoded.slice(22)),c=>c.charCodeAt(0));
 return new Blob([bytes],{type:'image/png'});
}

export function localPanel(files,signal,verify,{upload,review}){
 const panel=el('section'),out=el('div'),controls=el('div');
 panel.className='report-summary device-review';
 const status=text=>{out.textContent=text};
 out.setAttribute('role','status');
 const fallback=el('button',files.length?'Review written findings without AI':'Attach a written report');
 fallback.type='button';fallback.onclick=files.length?review:upload;
 panel.append(el('h4','MedGemma 2 · On-device preview'),el('p','Synthetic examples only. The model runs here. Your report or image stays on this device. Internet access is needed for account checks and the LiteRT runtime.'),fallback,controls,out);
 let run;
 signal.addEventListener('abort',()=>{run?.abort();panel.replaceChildren()},{once:true});
 status('Checking WebGPU support…');
 async function setup(){
  const adapter=await navigator.gpu?.requestAdapter();
  if(signal.aborted)return;
  if(!adapter||typeof Worker==='undefined')throw Error();
  const link=el('a','Get the standard MedGemma 2 E4B model (4.69 GB)');
  link.href='https://huggingface.co/litert-community/medgemma-2-e4b-it-litert-lm/tree/main';
  link.target='_blank';link.rel='noopener noreferrer';
  const pick=(label,accept)=>{
   const wrapper=el('label',label),input=el('input');
   input.type='file';if(accept)input.accept=accept;
   wrapper.append(input);controls.append(wrapper);
   return input;
  };
  controls.append(link,el('p','Accept the model terms on Hugging Face and download medgemma-2-e4b-it.litertlm once. Choose that file below for each session. Large models may exceed phone memory.'));
  const model=pick('Model file'),image=pick('Single image (optional)','image/png,image/jpeg');
  const consent=el('input'),label=el('label',' This is synthetic material without personal information.');
  consent.type='checkbox';label.prepend(consent);controls.append(label);
  const report=el('button','Review attached report'),scan=el('button','Review selected image'),cancel=el('button','Stop review');
  for(const button of [report,scan,cancel]){button.type='button';controls.append(button)}
  function sync(){
   const busy=Boolean(run);
   cancel.hidden=!busy;
   model.disabled=image.disabled=consent.disabled=fallback.disabled=busy;
   const ready=!busy&&modelCandidate(model.files[0])&&consent.checked;
   report.disabled=!ready||files.length!==1;
   scan.disabled=!ready||!image.files.length;
  }
  model.onchange=image.onchange=()=>{
   consent.checked=false;
   status(model.files.length&&!modelCandidate(model.files[0])?errors.model:'');
   sync();
  };
  consent.onchange=sync;
  cancel.onclick=()=>run?.abort();
  async function submit(useImage){
   if(run||!consent.checked||signal.aborted)return;
   run=new AbortController();
   const task=AbortSignal.any([signal,run.signal,AbortSignal.timeout(300000)]);
   sync();status('Preparing input…');
   try{
    let input;
    try{
     input=useImage?{image:await pixels(image.files[0])}:{report:reportText(files)};
     if(input.report?.length>5000)throw Error();
    }catch{throw Error('input')}
    status('Checking access and starting LiteRT-LM…');
    const answer=await deviceReview({model:model.files[0],input,signal:task,verify,status});
    task.throwIfAborted();
    status('Unverified research draft · Check the source. Do not use for care.\n\n'+answer);
   }catch(error){
    if(!signal.aborted)status(task.aborted?(task.reason.name==='TimeoutError'?errors.time:errors.cancelled):(errors[error.message]||errors.runtime));
   }finally{run=null;consent.checked=false;sync()}
  }
  report.onclick=()=>submit(false);scan.onclick=()=>submit(true);
  sync();status(files.length===1?'One attached report available.':'Attach one checked report for text review, or choose an image.');
 }
 setup().catch(()=>{if(!signal.aborted)status('WebGPU is unavailable. Try a compatible mobile browser or use written report review above.')});
 return panel;
}
