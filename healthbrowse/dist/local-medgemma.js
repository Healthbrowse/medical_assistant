const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export function reportText(files){
 if(files.length!==1)throw Error('Attach exactly one checked report through the Medical Report Agent.');
 const text=files[0].pages.map(p=>'[Section '+p.number+'] '+p.text).join('\n');
 if(!text.trim()||text.length>24000)throw Error('Choose a readable report under 24,000 characters.');
 return text;
}

export async function imageData(file){
 if(!file||!['image/png','image/jpeg'].includes(file.type)||file.size>5*1024*1024)
  throw Error('Choose a PNG or JPEG up to 5 MiB. Use private imaging for supported CT studies.');
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>12000000)throw Error('Image exceeds 12 megapixels.');
  // Re-encode pixels without the source file metadata. Never silently crop a scan.
  const canvas=el('canvas');
  canvas.width=bitmap.width;canvas.height=bitmap.height;
  canvas.getContext('2d').drawImage(bitmap,0,0);
  const url=canvas.toDataURL('image/png');
  if(!url.startsWith('data:image/png;base64,')||url.length>8000000)throw Error('Decoded image too large for local review.');
  return url;
 }finally{bitmap.close()}
}

export async function runReview(payload,code,signal,verify,send=fetch){
 if(!await verify())throw Error('Access changed.');
 signal.throwIfAborted();
 const response=await send('http://127.0.0.1:52726/review',{
  method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal,
  headers:{'Content-Type':'application/json','X-Review-Code':code},body:JSON.stringify(payload)
 });
 if(!response.ok)throw Error('Local review unavailable.');
 const {answer}=await response.json();
 if(typeof answer!=='string'||!answer.trim()||answer.length>8000||!await verify())throw Error('Review unavailable.');
 signal.throwIfAborted();
 return answer;
}

export function localPanel(files,signal,verify){
 const panel=el('section'),code=el('input'),image=el('input'),confirm=el('input'),label=el('label',' I checked for identifiers, including visible labels. This is synthetic or de-identified research material.');
 const out=el('div'),report=el('button','Review attached report'),scan=el('button','Review selected image');
 panel.className='report-summary';
 code.type='password';code.autocomplete='off';code.placeholder='Local bridge code';code.setAttribute('aria-label',code.placeholder);
 image.type='file';image.accept='image/png,image/jpeg';image.setAttribute('aria-label','Single research image');
 confirm.type='checkbox';label.prepend(confirm);
 out.setAttribute('role','status');
 panel.append(el('h4','MedGemma 1.5 4B · FastFlowLM'),el('p','Start the HealthBrowse bridge on this PC. Only the selected input goes to the local model. No cloud fallback. Use synthetic files for staging.'),code,label,report,image,scan,out);
 report.type=scan.type='button';
 report.disabled=files.length!==1;
 if(report.disabled)report.after(el('p','Attach one checked document via Medical Report Agent for text review.'));
 image.onchange=()=>{confirm.checked=false;out.replaceChildren()};
 async function review(isImage){
  if(!confirm.checked||!code.value.trim()){out.textContent='Enter the bridge code and confirm de-identification.';return}
  report.disabled=scan.disabled=image.disabled=confirm.disabled=true;
  out.textContent='Preparing local input…';
  try{
   let payload;
   try{payload=isImage?{image:await imageData(image.files[0])}:{report:reportText(files)}}
   catch{out.textContent='Check the file type and size. Use one readable report up to 24,000 characters or a PNG/JPEG up to 5 MiB and 12 MP.';return}
   out.textContent='Generating a local research draft…';
   const answer=await runReview(payload,code.value.trim(),AbortSignal.any([signal,AbortSignal.timeout(125000)]),verify);
   out.replaceChildren(el('strong','Unverified MedGemma draft · Check against the source. Do not use for diagnosis or treatment.'),...answer.split('\n').map(line=>el('p',line)));
  }catch{
   if(!signal.aborted)out.textContent='No verified response. Check access, local network permission, bridge code, and FastFlowLM model. No cloud retry.';
  }finally{
   scan.disabled=image.disabled=confirm.disabled=false;report.disabled=files.length!==1;
  }
 }
 report.onclick=()=>review(false);scan.onclick=()=>review(true);
 signal.addEventListener('abort',()=>{code.value=image.value='';panel.replaceChildren()},{once:true});
 return panel;
}
