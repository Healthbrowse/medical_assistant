import {accountRequest} from './account-client.js';

export async function clinicianModelOption(id,request=accountRequest){
 if(!id)return null;
 let imaging=false,access='unknown',label='OpenBioLLM-8B · access check unavailable';
 try{
  const state=await request('/api/me/clinician-access',{signal:AbortSignal.timeout(5000)});
  const {status}=state;imaging=status==='approved'&&state.imaging===true;
  if(['approved','pending','denied','revoked','none'].includes(status)){
   access=status==='approved'?'verified':'unverified';
   label=access==='verified'?'OpenBioLLM-8B · research only':status==='pending'?'OpenBioLLM-8B · verification pending':'OpenBioLLM-8B · clinician verification required';
  }
 }catch{
  // A failed identity lookup leaves the other model choices usable.
 }
 return {id,label,access,...(imaging?{imaging:true}:{})};
}

export function researchOptionElement({id,label,access}){
 const option=document.createElement('option');
 option.value=id;
 option.textContent=label;
 option.disabled=access!=='verified';
 return option;
}
