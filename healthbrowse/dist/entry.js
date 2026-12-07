import {accountRequest,publicConfig} from './account-client.js';
import {researchAgreementVersion as version} from './agreement-version.js';
import {createResearchAgreementCache} from './research-agreement-cache.js';

const browserStorage=name=>{try{return window[name]}catch{return null}};

export async function enterResearchWorkspace(client,user,{
 request=accountRequest,issuer=publicConfig?.supabaseUrl,
 persistent=browserStorage('localStorage'),tab=browserStorage('sessionStorage'),
 presentDialog=(dialog,visible)=>{if(visible){if(!dialog.open)dialog.showModal()}else if(dialog.open)dialog.close()}
}={}){
 const dialog=document.getElementById('welcome'),box=document.getElementById('consent'),button=document.getElementById('enterDesk'),status=document.getElementById('agreementStatus');
 const guestKey='hb-guest-research-agreement';
 const receipt=createResearchAgreementCache({issuer,userId:user?.id,persistent,tab});
 let lookupFailed=false;
 box.required=true;
 dialog.addEventListener('cancel',e=>e.preventDefault());
 const open=()=>presentDialog(dialog,true);
 const close=()=>{presentDialog(dialog,false);document.dispatchEvent(new Event('research-ready'))};
 async function lookup(){
  try{
   if(user&&receipt.accepted()){
    lookupFailed=false;box.disabled=false;status.textContent='';button.textContent='Continue to research desk';
    close();return;
   }
   let saved=user?await request('/api/me/desk-agreement'):null;
   if(user&&saved?.version!==version)throw Error('Agreement version changed');
   let accepted=user?saved.accepted===true:(persistent||tab)?.getItem(guestKey)===version;
   if(user&&!accepted){
    let legacy=false;
    try{legacy=persistent?.getItem('hb-agreement:'+user.id)===version||tab?.getItem('hb-agreement:'+user.id)===version}catch{}
    if(legacy){
     saved=await request('/api/me/desk-agreement',{method:'POST',body:{version,accepted:true}});
     accepted=saved.accepted===true&&saved.version===version;
    }
   }
   if(user&&accepted)receipt.remember(saved);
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
    const saved=await request('/api/me/desk-agreement',{method:'POST',body:{version,accepted:true}});
    if(saved.accepted!==true||saved.version!==version)throw Error();
    receipt.remember(saved);
   }else (persistent||tab)?.setItem(guestKey,version);
   close();
  }catch{status.textContent='Could not save your agreement. Please retry.'}
  finally{button.disabled=false}
 };
 await lookup();
 if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
}
