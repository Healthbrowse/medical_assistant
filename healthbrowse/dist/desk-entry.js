import {getAuthClient,clearResearchSession,publicConfig} from './account-client.js';
import {authCallbackDestination} from './account-flows.js';
import {searchUI} from './search-startup.js';
import {clinicianModelOption} from './clinician-model-option.js';

async function enterDesk(){
  const callback=authCallbackDestination(new URL(location.href));
  if(callback){location.replace(callback);return}
  let client, session;
  try{
    client=await getAuthClient();
    const result=await client.auth.getSession();
    if(result.error)throw result.error;
    session=result.data.session;
  }catch{
    location.replace('/account.html');
    return;
  }
  if(!session || sessionStorage.getItem('hb-account-recovery')==='1'){
    location.replace('/account.html');
    return;
  }
  client.auth.onAuthStateChange(event=>{
    if(event==='SIGNED_OUT'){clearResearchSession();location.replace('/account.html')}
  });
  const signOut=document.getElementById('deskSignOut');
  signOut.onclick=async()=>{
    signOut.disabled=true;
    try{
      const {error}=await client.auth.signOut({scope:'local'});
      if(error)throw error;
      clearResearchSession();
      location.replace('/account.html');
    }catch{
      document.getElementById('deskAuthStatus').textContent='Sign-out failed. Please try again.';
      signOut.disabled=false;
    }
  };
  document.documentElement.classList.remove('checking-session');
 try{
  const {enterResearchWorkspace}=await import('./entry.js');
  enterResearchWorkspace(client,session.user);
  // The picker uses current account metadata. Inference verifies access independently.
  publicConfig.researchOption=await clinicianModelOption(publicConfig.clinicianResearchModel,client.auth,session);
  await import('./app.js');
 }catch{searchUI.fail()}
}
enterDesk();
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
