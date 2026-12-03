import {startNotifications,detachAlerts} from './account-notifications.js';
import {accountRequest,getAuthClient,clearResearchSession,publicConfig} from './account-client.js';
import {authCallbackDestination} from './account-flows.js';
import {searchUI} from './search-startup.js';
import {clinicianModelOption} from './clinician-model-option.js';

async function loadDefaultReadingMode(){
 try{
  if(sessionStorage.getItem('hb-reader'))return;
  const {settings}=await accountRequest('/api/me/settings',{signal:AbortSignal.timeout(5000)});
  if(settings?.readingMode)sessionStorage.setItem('hb-reader',JSON.stringify(settings.readingMode));
 }catch{ /* The desk can still open with its local reading mode. */ }
}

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
  const stopNotices=startNotifications(session.user.id);
  client.auth.onAuthStateChange(event=>{
    if(event==='SIGNED_OUT'){stopNotices();void detachAlerts(session.user.id);clearResearchSession();location.replace('/account.html')}
  });
  const signOut=document.getElementById('deskSignOut');
  signOut.onclick=async()=>{
    signOut.disabled=true;
    try{
      await detachAlerts(session.user.id);
      const {error}=await client.auth.signOut({scope:'local'});
      if(error)throw error;
      clearResearchSession();
      location.replace('/account.html');
    }catch{
      document.getElementById('deskAuthStatus').textContent='Sign-out failed. Please try again.';
      signOut.disabled=false;
    }
  };
 try{
  const {enterResearchWorkspace}=await import('./entry.js');
  await enterResearchWorkspace(client,session.user);
  document.documentElement.classList.remove('checking-session');
  // The picker uses the current account access decision. Inference verifies access independently.
  const [option]=await Promise.all([clinicianModelOption(publicConfig.clinicianResearchModel),loadDefaultReadingMode()]);
  publicConfig.researchOption=option;
  await import('./app.js');
 }catch{document.documentElement.classList.remove('checking-session');searchUI.fail()}
}
enterDesk();
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
