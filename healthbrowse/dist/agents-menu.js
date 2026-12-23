import {researchAgreementVersion} from './agreement-version.js';
import {mobileReviewDevice,reviewIssue} from './review-access.js';
import {accountRequest,publicConfig} from './account-client.js';
import {getAttachments} from './attachments.js';
import {buddyIcon} from './buddy-layout.js';
import {documentLimits} from './document-policy.js';
import {reportPanel} from './report-panel.js';

const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});

function entry(icon,title,description,action){
 const row=el(typeof action==='string'?'a':'button');
 row.className='agent-entry';
 const copy=el('span');
 copy.append(el('span',title),el('small',description));
 row.append(buddyIcon(icon),copy);
 if(typeof action==='string')row.href=action;
 else{
  row.type='button';
  row.disabled=!action;
  row.onclick=action||null;
 }
 return row;
}

export function renderAgents(pane,showChat){
 pane.className='agent-list';
 const licence='Licence Verification Agent';
 let restricted=entry('shield',licence,'Only designated reviewers can verify licences.');
 const upload=()=>document.querySelector('#ask .attachment-trigger')?.click();
 let local,hosted,oncology,active=true,controller,returnToHosted=false;
 function stopReview(){returnToHosted=false;controller?.abort();controller=null}
 const mobile=mobileReviewDevice(globalThis.navigator);
 function action(label,click){
  return Object.assign(el('button',label),{type:'button',className:'act',onclick:click});
 }
 function display(...nodes){
  result.hidden=false;result.replaceChildren(...nodes);
  result.tabIndex=-1;result.focus();
 }
 function recovery(error,retry){
  const issue=reviewIssue(error);
  const nodes=[el('p',issue.message)];
  if(issue.href)nodes.push(Object.assign(el('a',issue.label),{href:issue.href}));
  if(issue.agreement){
   const consent=el('input'),label=el('label');
   consent.type='checkbox';
   label.append(consent,document.createTextNode(' I agree to use this workspace for educational research and to exclude identifying information and patient records.'));
   const submit=action('Accept and retry',async()=>{
    submit.disabled=true;
    const signal=controller.signal;
    try{
     const saved=await accountRequest('/api/me/desk-agreement',{method:'POST',body:{version:researchAgreementVersion,accepted:true},signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
     if(!saved.accepted)throw Error();
     if(!signal.aborted)retry();
    }catch(err){if(!signal.aborted)recovery(err,retry)}
   });
   submit.disabled=true;
   consent.onchange=()=>{submit.disabled=!consent.checked};
   nodes.push(label,submit);
  }
  nodes.push(action('Retry',retry));
  display(...nodes);
 }
 async function openReview(cloud=true,initialFile=null,onco=false,initialPage=1){
  stopReview();
  const {signal}=controller=new AbortController();
  display(el('p','Checking clinician access…'));
  const request=(path,method='GET')=>accountRequest(path,{method,signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  let owner,available;
  const check=async()=>{
   const access=await request('/api/me/imaging/local-access','POST');
   if(!access.localReview||(owner&&owner!==access.owner))throw Error();
   owner=access.owner;available=access.hostedAvailable===true;
   return access.revision;
  };
  try{
   let revision;
   try{revision=await check()}
   catch(error){
    if(error.reason!=='agreement')throw error;
    // The normal agreement endpoint imports a previously recorded acceptance.
    const state=await request('/api/me/desk-agreement');
    if(state.version!==researchAgreementVersion)throw {status:409};
    if(!state.accepted)throw error;
    revision=await check();
   }
   let module;
   try{module=onco?await import('./oncology-review.js'):cloud?await import('./hosted-review.js'):await import('./local-medgemma.js')}
   catch{throw {moduleFailed:true}}
   if(signal.aborted)return;
   const verify=async()=>revision===await check();
   if(cloud){
    display((onco?module.oncologyPanel:module.hostedPanel)(getAttachments(),signal,{
     verify,initialPage,openOncology:(file,page)=>openReview(true,file,true,page),
     initialFile,available,review,upload:()=>{returnToHosted=true;upload()},
     send:async(body,task)=>{
      if(!owner||!await verify()||!available)throw Error();
      return accountRequest('/api/me/imaging/hosted-review',{method:'POST',body,signal:task,expectedOwner:owner});
     }
    }));
   }else display(module.localPanel(getAttachments(),signal,verify));
  }catch(error){
   if(!signal.aborted)recovery(error,()=>openReview(cloud,initialFile,onco,initialPage));
  }
 }
 const result=el('div');
 result.hidden=true;
 function review(){
  stopReview();
  const panel=reportPanel(getAttachments(),document.getElementById('question'),()=>showChat({focus:false}));
  result.replaceChildren(panel||el('p','No written findings found. Check the attached text.'));
  result.hidden=false;
  result.tabIndex=-1;
  result.focus();
 }
 function reports(){
  const count=getAttachments().length;
  const full=count>=documentLimits.files;
  const attach=entry('add','Medical Report Agent',full?'Remove a document in chat to attach another.':'Attach a written report, check its text and prepare a question.',full?null:upload);
  const findings=entry('explore','Clinical Findings Agent',count?'Review reported, suggested and possible findings.':'Attach a written report here. For scans or handwriting, choose Report & image review.',count?review:upload);
  pane.replaceChildren(attach,findings,...(hosted?[hosted,oncology]:[]),...(local?[local]:[]),restricted,result);
 }
 function changed(){
  const resume=returnToHosted;
  stopReview();
  result.replaceChildren();
  result.hidden=true;
  reports();
  if(resume&&getAttachments().length===1)void openReview();
  else if(getAttachments().length)review();
 }
 reports();
 // Never retain reviewer status or excerpts between visits.
 accountRequest('/api/me/clinician-access',{signal:AbortSignal.timeout(5000)}).then(state=>{
  if(!active)return;
  if(publicConfig?.clinicianValidation===true&&!publicConfig.hospitalPilot&&state.status==='approved'){
   hosted=entry('explore','Report & image review','Preview handwriting, prescriptions, MRI or X-ray images. Send synthetic examples to Cloudflare only after confirmation.',()=>openReview(true));
   oncology=entry('explore','Oncology Imaging Agent','Inspect one synthetic scan, review structured observations and export a Word or PDF report.',()=>openReview(true,null,true));
   restricted.before(hosted,oncology);
   if(!mobile){
    local=entry('explore','Local MedGemma review','Research only · Use the FastFlowLM bridge on this computer.',()=>openReview(false));
    restricted.before(local);
   }
  }
  if(state.reviewer===true){
   const link=entry('shield',licence,'Check registration details against the official register.','/account.html#clinician-review');
   restricted.replaceWith(link);restricted=link;
  }
 }).catch(()=>{restricted.querySelector('small').textContent='Reviewer access could not be checked. Reopen to retry.'});
 function previewRequest(event){
  if(active&&publicConfig?.clinicianValidation===true&&!publicConfig.hospitalPilot&&event.detail instanceof File)
   void openReview(true,event.detail);
 }
 document.addEventListener('healthbrowse-preview-scan',previewRequest);
 document.addEventListener('healthbrowse-documents-changed',changed);
 function dispose(){
  active=false;stopReview();
  document.removeEventListener('healthbrowse-preview-scan',previewRequest);
  document.removeEventListener('healthbrowse-documents-changed',changed);
  document.removeEventListener('healthbrowse-session-cleared',dispose);
  pane.replaceChildren();
 }
 document.addEventListener('healthbrowse-session-cleared',dispose);
 return dispose;
}
