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
 async function openReview(){
  stopReview();
  const {signal}=controller=new AbortController();
  result.hidden=false;
  result.replaceChildren(el('p','Checking clinician access…'));
  const check=async()=>{
   const access=await accountRequest('/api/me/imaging/local-access',{method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
   if(!access.localReview)throw Error();
   return access.revision;
  };
  try{
   const revision=await check();
   const {localPanel}=await import('./local-medgemma.js');
   if(!signal.aborted)result.replaceChildren(localPanel(getAttachments(),signal,async()=>revision===await check()));
  }catch{
   if(!signal.aborted)result.replaceChildren(el('p','Check clinician credentials and research agreement, then reopen this agent.'));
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
   local=entry('explore','Local MedGemma review','Research only · Review one attached report or select a single PNG/JPEG on this computer.',openReview);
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
