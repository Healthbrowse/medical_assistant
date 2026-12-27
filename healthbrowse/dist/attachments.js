import {reportPanel} from './report-panel.js';
import {publicConfig} from './account-client.js';
import {buddyIcon} from './buddy-layout.js';
import {documentLimits,validateDocuments,isDocumentReference} from './document-policy.js';
let files=[],version=0;
const emit=()=>{version++;document.dispatchEvent(new CustomEvent('healthbrowse-documents-changed'))};
export const getAttachments=()=>files.map(({id,kind,pages})=>({id,kind,pages:pages.map(p=>({...p}))}));
export const attachmentKey=()=>files.length?String(version):'';
export const clearAttachments=()=>{if(files.length){files=[];emit()}};
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const button=(text,action,cls='')=>{const b=el('button',text,cls);b.type='button';b.onclick=action;return b};
async function readReportImage(file){
 if(file.size>documentLimits.bytes)throw Error('Image too large');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,960/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Local preview of the selected image');
  let text='';
  if(typeof window.TextDetector==='function'){
   try{const words=await new window.TextDetector().detect(bitmap);text=words.map(item=>item.rawValue).join('\n').slice(0,documentLimits.characters)}catch{}
  }
  return {kind:'page',pages:[{number:1,text}],preview:canvas};
 }finally{bitmap.close()}
}
export function setupAttachments(){
 const $=id=>document.getElementById(id),hosts=[],triggers=[];
 const dialog=el('dialog','','attachment-dialog');dialog.setAttribute('aria-labelledby','attachmentTitle');
 const head=el('header'),title=el('h2','Review document');title.id='attachmentTitle';const close=button('×',()=>dialog.close(),'attachment-close');close.setAttribute('aria-label','Close document review');head.append(title,close);
 const body=el('div','','attachment-body');dialog.append(head,body);document.body.append(dialog);
 let reading=false,generation=0,queue=[],advance=false;
 const enabled=()=>publicConfig?.clinicianValidation===true;
 const scansEnabled=()=>(enabled()||publicConfig?.syntheticScanReview===true)&&!publicConfig.hospitalPilot;
 function render(){
  for(const host of hosts){host.replaceChildren();host.hidden=!files.length;
   for(const [i,f] of files.entries()){const chip=el('div','','attachment-chip');const review=button('Document '+(i+1)+' · '+f.name,()=>reviewFile(f,false));review.title='Review '+f.name;chip.append(review,button('×',()=>{files=files.filter(x=>x.id!==f.id);emit()},'attachment-remove'));chip.lastChild.setAttribute('aria-label','Remove '+f.name);host.append(chip)}
   host.append(el('small','Buddy will cite passages from these files.','attachment-note'));
   if(enabled()){
    const panel=reportPanel(getAttachments(),$('question'));
    if(panel)host.append(panel);
   }
  }
  for(const t of triggers)t.disabled=reading||files.length>=documentLimits.files;
 }
 function offerScan(file){
  if(!scansEnabled()||!file)return;
  body.append(button('Preview scan in AI Agents',()=>{
   queue=[];advance=false;dialog.close();
   const agents=$('buddyAgents');
   if(agents?.getAttribute('aria-expanded')!=='true')agents?.click();
   document.dispatchEvent(new CustomEvent('healthbrowse-preview-scan',{detail:file}));
  },'attachment-primary'),el('small','Verified clinicians only. Select synthetic files without personal information. Previewing does not send the file.'));
 }
 function reviewFile(file,isNew,preview,original){
  title.textContent=isNew?'Review before attaching':'Review attached document';body.replaceChildren();
  body.append(el('p',file.name,'attachment-name'),el('p','Use only documents you are authorized to share with the AI provider. Remove personal details, patient records and confidential material before attaching. Text is extracted on your device; when you ask a question, the reviewed text goes to HealthBrowse and selected passages go to its AI provider. HealthBrowse does not save files or document chats to your account or use them for training. The AI provider has its own retention terms.','attachment-note'));
  if(preview){
   body.append(preview,el('p','Only the text you confirm is sent when you ask a question. Check any detected words or type the written findings. For an unlabeled scan, use the radiologist’s written report.','attachment-note'));
  }
  if(preview||original?.type==='application/pdf'||/\.pdf$/i.test(original?.name||''))offerScan(original);
  const pages=el('select');pages.setAttribute('aria-label','Document page or section');for(const p of file.pages)pages.append(new Option((file.kind==='page'?'Page ':file.kind==='slide'?'Slide ':'Section ')+p.number,String(p.number)));
  const label=el('label',preview?'Written report text to review':'Extracted text — check accuracy and remove identifying information');label.htmlFor='attachmentText';
  const area=el('textarea');area.id='attachmentText';area.spellcheck=false;area.maxLength=documentLimits.characters;
  const draft=file.pages.map(p=>({...p}));let active=0;area.value=draft[0].text;
  pages.onchange=()=>{draft[active].text=area.value;active=draft.findIndex(p=>p.number===Number(pages.value));area.value=draft[active].text};
  const status=el('p','','attachment-note');status.setAttribute('role','status');
  const use=button(isNew?'Attach document':'Save reviewed text',()=>{
   try{draft[active].text=area.value;
    if(preview&&!area.value.trim()){status.textContent='Add the written findings or report text before attaching.';area.focus();return}
    const next={...file,pages:draft.filter(p=>p.text.trim())};const candidates=isNew?[...files,next]:files.map(f=>f.id===file.id?next:f);validateDocuments(candidates.map(({id,kind,pages})=>({id,kind,pages})));files=candidates;advance=true;emit();dialog.close()}catch(error){status.textContent=error.message}
  },'attachment-primary');
  if(queue.length)body.append(el('small','Review each file. Closing cancels the remaining queue.'));
  body.append(pages,label,area,status,use);if(!dialog.open)dialog.showModal();
 }
 async function choose(file){
  if(!file)return;const run=++generation;reading=true;render();title.textContent='Reading document';body.replaceChildren(el('p','Extracting text on your device…'));if(!dialog.open)dialog.showModal();
  try{
   const image=/\.(?:png|jpe?g|webp)$/i.test(file.name);
   const {preview,...parsed}=image?await readReportImage(file):await (await import('./file-parser.js')).extractDocument(file);if(run!==generation)return;const bytes=crypto.getRandomValues(new Uint8Array(8));const id='doc-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');reviewFile({id,name:file.name.slice(0,180),...parsed},true,preview,file)}
  catch{if(run===generation){
    if(scansEnabled()&&(/\.(?:pdf|dcm|dicom|heic|heif|png|jpe?g|webp)$/i.test(file.name)||/^(image\/|application\/(pdf|dicom))/.test(file.type))){
     title.textContent='Preview a scan or handwritten page';
     body.replaceChildren(el('p','Text extraction could not read this file. You can review one image or PDF page instead.'));
     offerScan(file);return;
    }
    title.textContent='Unable to read this file';body.replaceChildren(el('p','Use a readable, unlocked PDF (up to 80 pages), PPTX, DOCX, CSV, TSV, TXT or Markdown file under 10 MB and 60,000 characters. For a report image, choose PNG, JPEG or WebP and review its written text.'))}}
  finally{if(run===generation){reading=false;render()}}
 }
 const container=$('ask');
 const fileInput=el('input');fileInput.type='file';fileInput.accept='.pdf,.docx,.pptx,.txt,.md,.csv,.tsv,.png,.jpg,.jpeg,.webp';if(scansEnabled())fileInput.accept+=',.dcm,.dicom,.heic,.heif,application/dicom';
 fileInput.hidden=true;
 fileInput.multiple=enabled();
 fileInput.addEventListener('change',()=>{
  const selected=Array.from(fileInput.files||[]);fileInput.value='';
  if(!selected.length)return;
  if(selected.length+files.length>documentLimits.files){
   title.textContent='Too many documents';body.replaceChildren(el('p','Attach one to three documents.'));
   dialog.showModal();return;
  }
  queue=selected;void choose(queue.shift());
 });
 const trigger=button('',()=>fileInput.click(),'attachment-trigger');trigger.append(buddyIcon('add'));trigger.title='Attach a document, report image or tabular dataset';trigger.setAttribute('aria-label','Attach a document for Buddy');
 container.querySelector('.buddy-composer-actions').prepend(trigger);container.append(fileInput);triggers.push(trigger);
 const host=el('div','','attachment-list');host.hidden=true;host.setAttribute('aria-label','Attached documents');container.before(host);hosts.push(host);
 document.addEventListener('healthbrowse-documents-changed',render);
 function discard(){
  queue=[];advance=false;generation++;reading=false;fileInput.value='';
  if(dialog.open)dialog.close();
  body.replaceChildren();clearAttachments();render();
 }
 document.addEventListener('healthbrowse-session-cleared',discard);
 $('newChat').addEventListener('click',clearAttachments);$('clearChat').addEventListener('click',clearAttachments);
 window.addEventListener('pagehide',discard);
 dialog.addEventListener('close',()=>{
  generation++;reading=false;body.replaceChildren();
  if(!advance)queue=[];
  advance=false;render();
  if(queue.length)void choose(queue.shift());
 });
 document.addEventListener('healthbrowse-document-source',event=>{const ref=event.detail;if(!isDocumentReference(ref))return;title.textContent=ref.title||'Document passage';body.replaceChildren(el('p','Excerpt from your document.','attachment-note'),el('blockquote',ref.quote||ref.text,'attachment-passage'));if(!dialog.open)dialog.showModal()});
 render();
}
