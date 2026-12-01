import {abortable} from './request-deadline.js';

export async function clinicianModelOption(id,auth,session){
 if(!id)return null;
 let access='unknown',label='OpenBioLLM-8B · access check unavailable';
 try{
  const {data,error}=await abortable(auth.getUser(session.access_token),AbortSignal.timeout(5000));
  if(!error&&data?.user?.id&&data.user.id===session.user.id){
   access=data.user.app_metadata?.healthbrowse_clinician===true?'verified':'unverified';
   label=access==='verified'?'OpenBioLLM-8B · research only':'OpenBioLLM-8B · clinician verification required';
  }
 }catch{
  // A failed identity lookup leaves the other model choices usable.
 }
 return {id,label,access};
}

export function researchOptionElement({id,label,access}){
 const option=document.createElement('option');
 option.value=id;
 option.textContent=label;
 option.disabled=access!=='verified';
 return option;
}
