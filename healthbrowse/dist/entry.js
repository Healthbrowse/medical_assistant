import {accountRequest} from './account-client.js';
import {researchAgreementVersion as version} from './agreement-version.js';

export async function enterResearchWorkspace(client,user){
 const dialog=document.getElementById('welcome'),box=document.getElementById('consent'),button=document.getElementById('enterDesk'),status=document.getElementById('agreementStatus');
 const guestKey='hb-guest-research-agreement';
 let lookupFailed=false;
 box.required=true;
 dialog.addEventListener('cancel',e=>e.preventDefault());
 const open=()=>{if(!dialog.open)dialog.showModal()};
 const close=()=>{if(dialog.open)dialog.close();document.dispatchEvent(new Event('research-ready'))};
 async function lookup(){
  try{
   let accepted=user?(await accountRequest('/api/me/desk-agreement')).accepted:localStorage.getItem(guestKey)===version;
   if(user&&!accepted){
    let legacy=false;
    try{legacy=localStorage.getItem('hb-agreement:'+user.id)===version||sessionStorage.getItem('hb-agreement:'+user.id)===version}catch{}
    if(legacy)accepted=(await accountRequest('/api/me/desk-agreement',{method:'POST',body:{version,accepted:true}})).accepted;
   }
   lookupFailed=false;box.disabled=false;status.textContent='';button.textContent='Continue to research desk';
   if(accepted)close();else open();
  }catch{
   lookupFailed=true;box.disabled=true;status.textContent='Could not check your agreement. Retry to open your desk.';button.textContent='Retry';open();
  }
 }
 button.onclick=async()=>{
  if(lookupFailed){button.disabled=true;try{await lookup()}finally{button.disabled=false}return}
  if(!box.reportValidity())return;
  button.disabled=true;
  try{
   if(user){
    const saved=await accountRequest('/api/me/desk-agreement',{method:'POST',body:{version,accepted:true}});
    if(!saved.accepted||saved.version!==version)throw Error();
   }else localStorage.setItem(guestKey,version);
   close();
  }catch{status.textContent='Could not save your agreement. Please retry.'}
  finally{button.disabled=false}
 };
 await lookup();
 if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
}
