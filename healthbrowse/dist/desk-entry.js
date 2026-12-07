import {startNotifications,detachAlerts} from './account-notifications.js';
import {accountRequest,getAuthClient,clearResearchSession,publicConfig} from './account-client.js';
import {authCallbackDestination} from './account-flows.js';
import {searchUI} from './search-startup.js';
import {clinicianModelOption} from './clinician-model-option.js';
import {restoreDeskSession} from './desk-session.js';
import {waitForAuth} from './auth-startup-wait.js';

const $=id=>document.getElementById(id);
let opening=false,generation=0,owner=null,subscribed=false,leaving=false;
let restoreTask,workspaceTask,appLoading=false,appLoaded=false,stopNotices=()=>{},pausedDialogs=[];

function showSessionStatus(failed=false){
 const surface=$('deskSessionStatus'),message=$('deskSessionMessage'),retry=$('deskSessionRetry');
 surface.hidden=false;surface.setAttribute('aria-busy',String(!failed));
 $('deskSessionPlaceholder').hidden=failed;
 message.textContent=failed?'We couldn’t reconnect to your account. Your saved sign-in has been kept. Please try again.':'Loading your workspace.';
 message.classList.toggle('session-status-accessible',!failed);
 retry.hidden=!failed;retry.disabled=!failed;
 if(failed)retry.focus();
}
function pauseDialogs(){
 // A cached page must not expose an old chat or a top-layer dialog before its
 // current session has been checked. Reopen dialogs only for the same owner.
 for(const dialog of document.querySelectorAll('dialog[open]')){
  if(!leaving&&!pausedDialogs.includes(dialog))pausedDialogs.push(dialog);
  dialog.close();
 }
}
function pauseWorkspace(){
 document.documentElement.classList.add('checking-session');
 $('main').inert=true;$('deskSignOut').disabled=true;
 stopNotices();stopNotices=()=>{};
 pauseDialogs();
 showSessionStatus();
}
function resumeWorkspace(){
 $('deskSessionStatus').hidden=true;
 document.documentElement.classList.remove('checking-session');
 $('main').inert=false;$('deskSignOut').disabled=false;
 for(const dialog of pausedDialogs){
  if(dialog.isConnected&&!dialog.open){try{dialog.showModal()}catch{}}
 }
 pausedDialogs=[];
}
function leaveWorkspace({changedOwner=false,recovery=false}={}){
 ++generation;opening=false;leaving=true;pauseWorkspace();pausedDialogs=[];
 clearResearchSession();
 // Research cleanup clears this marker; recovery must still reach its form.
 if(recovery)try{sessionStorage.setItem('hb-account-recovery','1')}catch{}
 location.replace(changedOwner?'/':'/account.html');
}
function restoreSession(fresh=false){
 if(!restoreTask||fresh){
  const previous=fresh?restoreTask:null;
  const task=Promise.resolve(previous).then(()=>restoreDeskSession(getAuthClient,()=>sessionStorage.getItem('hb-account-recovery')==='1'));
  restoreTask=task;
  const settled=()=>{if(restoreTask===task)restoreTask=null};
  void task.then(settled,settled);
 }
 return restoreTask;
}
function watchSession(client){
 if(subscribed)return;
 subscribed=true;
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'){
   const previous=owner;
   leaveWorkspace();void detachAlerts(previous);
  }else if(event==='PASSWORD_RECOVERY')leaveWorkspace({recovery:true});
  else if(owner&&session?.user?.id&&session.user.id!==owner)leaveWorkspace({changedOwner:true});
 });
 $('deskSignOut').onclick=async()=>{
  const run=generation,previous=owner;
  $('deskSignOut').disabled=true;
  try{
   await detachAlerts(previous);
   if(run!==generation)return;
   const {error}=await client.auth.signOut({scope:'local'});
   if(error)throw error;
   if(run===generation)leaveWorkspace();
  }catch{
   if(run!==generation)return;
   $('deskAuthStatus').textContent='Sign-out failed. Please try again.';
   $('deskSignOut').disabled=false;
  }
 };
}

async function loadDefaultReadingMode(run){
 try{
  if(sessionStorage.getItem('hb-reader'))return;
  const {settings}=await accountRequest('/api/me/settings',{signal:AbortSignal.timeout(5000)});
  if(run===generation&&!leaving&&settings?.readingMode)sessionStorage.setItem('hb-reader',JSON.stringify(settings.readingMode));
 }catch{ /* The desk can still open with its local reading mode. */ }
}
function presentAgreement(accountId,dialog,visible){
 if(leaving||owner!==accountId)return;
 pausedDialogs=pausedDialogs.filter(saved=>saved!==dialog);
 if(!visible){if(dialog.open)dialog.close();return}
 // A late agreement lookup may complete after the UI deadline or pagehide.
 // Queue its dialog until this account is visible, so it cannot trap Retry
 // behind an invisible modal in the top layer.
 if(document.documentElement.classList.contains('checking-session'))pausedDialogs.push(dialog);
 else if(!dialog.open)dialog.showModal();
}
async function startApp(run,accountId){
 if(appLoading||appLoaded)return;
 appLoading=true;
 try{
  const [option]=await Promise.all([clinicianModelOption(publicConfig.clinicianResearchModel),loadDefaultReadingMode(run)]);
  if(run!==generation||leaving||owner!==accountId)return;
  publicConfig.researchOption=option;
  await import('./app.js');
  appLoaded=true;
 }catch{if(run===generation&&!leaving)searchUI.fail()}
 finally{
  appLoading=false;
  if(!appLoaded&&run!==generation&&!leaving&&owner===accountId&&!document.documentElement.classList.contains('checking-session'))
   void startApp(generation,accountId);
 }
}

async function enterDesk({fresh=false}={}){
 if(opening||leaving)return;
 opening=true;const run=++generation;
 pauseWorkspace();
 try{
  const callback=authCallbackDestination(new URL(location.href));
  if(callback){location.replace(callback);return}
  const restored=await waitForAuth(restoreSession(fresh));
  if(run!==generation)return;
  if(restored.state==='retry'){showSessionStatus(true);return}
  if(restored.state==='signed-out'){
   leaveWorkspace({recovery:sessionStorage.getItem('hb-account-recovery')==='1'});return;
  }
  const {client,session}=restored;
  if(owner&&owner!==session.user.id){leaveWorkspace({changedOwner:true});return}
  owner=session.user.id;watchSession(client);
  if(!workspaceTask)workspaceTask=(async()=>{
   const {enterResearchWorkspace}=await import('./entry.js');
   if(leaving||owner!==session.user.id)throw new Error('Workspace navigation changed. Please try again.');
   await enterResearchWorkspace(client,session.user,{presentDialog:(dialog,visible)=>presentAgreement(session.user.id,dialog,visible)});
  })().catch(error=>{workspaceTask=null;throw error});
  await waitForAuth(workspaceTask);
  if(run!==generation)return;
  stopNotices();stopNotices=startNotifications(owner);
  resumeWorkspace();
  // The authenticated app and its handlers already exist after a BFCache
  // return. Reusing them preserves the open chat without duplicate listeners.
  void startApp(run,session.user.id);
 }catch{if(run===generation)showSessionStatus(true)}
 finally{if(run===generation)opening=false}
}
$('deskSessionRetry').onclick=()=>void enterDesk();
// An already running attachment parser can also finish while a cached page is
// masked. Mutation observers run before paint, preventing invisible top-layer
// dialogs from trapping navigation or the Retry control.
const dialogObserver=new MutationObserver(()=>{
 if(document.documentElement.classList.contains('checking-session'))pauseDialogs();
});
dialogObserver.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
void enterDesk();
window.addEventListener('pagehide',()=>{++generation;opening=false;pauseWorkspace()});
window.addEventListener('pageshow',event=>{if(event.persisted){leaving=false;void enterDesk({fresh:true})}});
