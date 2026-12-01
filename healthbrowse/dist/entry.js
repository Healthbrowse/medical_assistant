// This is a UX acknowledgement of the current agreement, scoped to the signed-in account.
const version='research-v1';
export function enterResearchWorkspace(client,user){
  const key=user?.id?'hb-agreement:'+user.id:null;
  function remember(storage){try{if(key)window[storage].setItem(key,version)}catch{}}
  function remembered(storage){try{return key && window[storage].getItem(key)===version}catch{return false}}
  function syncAgreement(){
    if(key && user.user_metadata?.research_agreement!==version){
      // A local acceptance can be synced again if an earlier network write failed.
      void client.auth.updateUser({data:{research_agreement:version}}).catch(()=>{});
    }
  }
  const dialog=document.getElementById('welcome'), consent=document.getElementById('consent');
  consent.required=true;
  document.getElementById('enterDesk').onclick=()=>{
    if(!consent.reportValidity())return;
    remember('localStorage');remember('sessionStorage');
    syncAgreement();
    dialog.close();document.dispatchEvent(new Event('research-ready'));
  };
  const accepted=user?.user_metadata?.research_agreement===version || remembered('localStorage') || remembered('sessionStorage');
  if(accepted)syncAgreement();
  else{dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal()}
  if('serviceWorker' in navigator && window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
}
