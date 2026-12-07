import {startNotifications,detachAlerts} from './account-notifications.js';
import {accountRequest,getAuthClient,clearResearchSession,publicConfig} from './account-client.js';
import {authCallbackDestination} from './account-flows.js';
import {searchUI} from './search-startup.js';
import {clinicianModelOption} from './clinician-model-option.js';
import {restoreDeskSession} from './desk-session.js';

let opening=false,sessionStatus;
function showSessionStatus(failed=false){
 if(!sessionStatus){
  const surface=document.createElement('section'),card=document.createElement('div');
  surface.id='deskSessionStatus';surface.setAttribute('aria-labelledby','deskSessionTitle');
  const title=document.createElement('h1'),message=document.createElement('p'),retry=document.createElement('button');
  title.id='deskSessionTitle';title.textContent='Opening your research desk';
  message.setAttribute('role','status');
  retry.type='button';retry.className='auth-action';retry.textContent='Retry opening desk';
  retry.onclick=()=>void enterDesk();
  card.append(title,message,retry);surface.append(card);document.body.append(surface);
  sessionStatus={surface,message,retry};
 }
 sessionStatus.surface.setAttribute('aria-busy',String(!failed));
 sessionStatus.message.textContent=failed?'We couldn’t restore your saved session. Please try again.':'Restoring your saved session…';
 sessionStatus.retry.hidden=!failed;
 sessionStatus.retry.disabled=!failed;
 if(failed)sessionStatus.retry.focus();
}
function hideSessionStatus(){sessionStatus?.surface.remove();sessionStatus=null}

async function loadDefaultReadingMode(){
 try{
  if(sessionStorage.getItem('hb-reader'))return;
  const {settings}=await accountRequest('/api/me/settings',{signal:AbortSignal.timeout(5000)});
  if(settings?.readingMode)sessionStorage.setItem('hb-reader',JSON.stringify(settings.readingMode));
 }catch{ /* The desk can still open with its local reading mode. */ }
}

async function enterDesk(){
 if(opening)return;
 opening=true;
 try{
  const callback=authCallbackDestination(new URL(location.href));
  if(callback){location.replace(callback);return}
  showSessionStatus();
  const restored=await restoreDeskSession(getAuthClient,()=>sessionStorage.getItem('hb-account-recovery')==='1');
  if(restored.state==='retry'){showSessionStatus(true);return}
  if(restored.state==='signed-out'){
    location.replace('/account.html');
    return;
  }
  const {client,session}=restored;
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
  hideSessionStatus();
  document.documentElement.classList.remove('checking-session');
  // The picker uses the current account access decision. Inference verifies access independently.
  const [option]=await Promise.all([clinicianModelOption(publicConfig.clinicianResearchModel),loadDefaultReadingMode()]);
  publicConfig.researchOption=option;
  await import('./app.js');
 }catch{hideSessionStatus();document.documentElement.classList.remove('checking-session');searchUI.fail()}
 }finally{opening=false}
}
enterDesk();
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
