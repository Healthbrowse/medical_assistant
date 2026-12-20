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
 let local,active=true,controller;
 function stopReview(){controller?.abort();controller=null}
 const mobile=mobileReviewDevice(globalThis.navigator);
 function action(label,click){
  return Object.assign(el('button',label),{type:'button',className:'act',onclick:click});
 }
 function display(...nodes){
  result.hidden=false;result.replaceChildren(...nodes);
  result.tabIndex=-1;result.focus();
 }
 function recovery(error){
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
     if(!signal.aborted)openReview();
    }catch(err){if(!signal.aborted)recovery(err)}
   });
   submit.disabled=true;
   consent.onchange=()=>{submit.disabled=!consent.checked};
   nodes.push(label,submit);
  }
  nodes.push(action('Retry',openReview));
  display(...nodes);
 }
 async function openReview(){
  stopReview();
  if(mobile){
   const attached=getAttachments().length>0;
   display(el('p','FastFlowLM needs a compatible Ryzen AI PC running the local bridge. Open HealthBrowse on that PC for image review. On this device you can review written findings without MedGemma.'),
    action(attached?'Review written findings':'Attach a written report',attached?review:upload));
   return;
  }
  const {signal}=controller=new AbortController();
  display(el('p','Checking clinician access…'));
  const request=(path,method='GET')=>accountRequest(path,{method,signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  const check=async()=>{
   const access=await request('/api/me/imaging/local-access','POST');
   if(!access.localReview)throw Error();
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
   try{module=await import('./local-medgemma.js')}
   catch{throw {moduleFailed:true}}
   if(!signal.aborted)display(module.localPanel(getAttachments(),signal,async()=>revision===await check()));
  }catch(error){
   if(!signal.aborted)recovery(error);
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
  const findings=entry('explore','Clinical Findings Agent',count?'Review reported, suggested and possible findings.':'Attach a written report to review findings. Raw scans and waveforms cannot be read.',count?review:upload);
  pane.replaceChildren(attach,findings,...(local?[local]:[]),restricted,result);
 }
 function changed(){
  stopReview();
  result.replaceChildren();
  result.hidden=true;
  reports();
  if(getAttachments().length)review();
 }
 reports();
 // Never retain reviewer status or excerpts between visits.
 accountRequest('/api/me/clinician-access',{signal:AbortSignal.timeout(5000)}).then(state=>{
  if(!active)return;
  if(publicConfig?.clinicianValidation===true&&!publicConfig.hospitalPilot&&state.status==='approved'){
   local=entry('explore','Local MedGemma review',mobile?'PC required for MedGemma. Review written findings here.':'Research only · Review one attached report or select a single PNG/JPEG on this computer.',openReview);
   restricted.before(local);
  }
  if(state.reviewer===true){
   const link=entry('shield',licence,'Check registration details against the official register.','/account.html#clinician-review');
   restricted.replaceWith(link);restricted=link;
  }
 }).catch(()=>{restricted.querySelector('small').textContent='Reviewer access could not be checked. Reopen to retry.'});
 document.addEventListener('healthbrowse-documents-changed',changed);
 function dispose(){
  active=false;stopReview();
  document.removeEventListener('healthbrowse-documents-changed',changed);
  document.removeEventListener('healthbrowse-session-cleared',dispose);
  pane.replaceChildren();
 }
 document.addEventListener('healthbrowse-session-cleared',dispose);
 return dispose;
}
