import {startNotifications,detachAlerts,passwordChangedAlert} from './account-notifications.js';
import {loadClinicianPanel} from './clinician-access-panel.js';
import {createAccountNavigation} from './account-navigation.js';
import {createAccountRestorer} from './account-startup.js';
import {waitForAuth} from './auth-startup-wait.js';
import {setupAccountSettings} from './settings-ui.js';
import {startEmailChallenge,confirmEmailChallenge,passwordLogin,updateRecoveredPassword,authErrorMessage,requestEmailChange} from './account-flows.js';
import {accountRequest,getAuthClient,clearResearchSession,publicConfig} from './account-client.js';
import {readingModes,researchUrl,suggestedPassword,normalizeReadingRole,readingLabel} from './account-utils.js';

const clinicianAccessEnabled=()=>Boolean(publicConfig?.clinicianResearchModel||publicConfig?.buddyModels?.clinicianLlama?.professional);
const $=id=>document.getElementById(id);
const text=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const status=(id,value)=>{$(id).textContent=value};
const show=(id,visible)=>{$(id).hidden=!visible};
const failure=(error,fallback)=>error instanceof Error?error.message:fallback;
const accountURL=new URL('/account.html',location.origin).href;
let navigation,restoreSession;

function forwardLegacySupportLink() {
  const page = {'#feedback': '/feedback.html', '#contact': '/contact.html'}[location.hash];
  if (!page || location.search) return false;
  location.replace(page);
  return true;
}

function accountViewUrl(href) {
  return navigation.view(href, location.hash);
}
function rememberAccountDestination(){
  navigation.remember(location.hash);
  for(const id of ['signupLink','loginLink','otpLink','forgotLink'])$(id).href=accountViewUrl($(id).href);
}
let client,session,mode='login',challenge=null,recovering=false,authBusy=false,userGeneration=0;
let hasSettings=false,stopNotices=()=>{};
let restoring=true,restorePending=false,authSubscribed=false,restoreRun=0;
let deleteChatsContext=null,deleteChatsPending=false;
const settingsUI=setupAccountSettings({getClient:()=>client,getSession:()=>session});

const modes={
  login:['Sign in','Explore medical evidence and save sources in your research desk.','Log in'],
  signup:['Create an account','Use Google or create a login with your email and password.','Create account'],
  otp:['Email code login','Enter the email associated with your HealthBrowse account.','Send sign-in code'],
  forgot:['Reset your password','Enter your account email and we’ll send password reset instructions.','Send reset email'],
};
function updateForm(){
  const verifying=Boolean(challenge);
  const passwordNeeded=!verifying && (recovering||['signup','login'].includes(mode));
  const title=verifying?'Check your email':recovering?'Choose a new password':modes[mode][0];
  if(!restoring&&document.body.classList.contains('auth-entry')){
    $('pageTitle').textContent=title;
    document.title=title+' · HealthBrowse AI';
    $('intro').textContent=verifying?'Follow the confirmation instructions in your newest email.':recovering?'Choose a password with at least 12 characters.':modes[mode][1];
  }
  $('authHelp').textContent=verifying?'Email requested for '+challenge.email:'';
  $('authSubmit').textContent=authBusy?'Please wait…':verifying?'Verify code':recovering?'Update password':modes[mode][2];
  $('authForm').setAttribute('aria-busy',String(authBusy));
  $('email').disabled=authBusy||verifying||recovering;
  $('password').required=passwordNeeded;$('password').disabled=authBusy||!passwordNeeded;
  $('password').autocomplete=mode==='login'&&!recovering?'current-password':'new-password';
  $('code').disabled=authBusy||!verifying;$('code').required=verifying;
  $('cancelFlow').disabled=authBusy;$('generate').disabled=authBusy;$('showPassword').disabled=authBusy;
  $('authSubmit').disabled=authBusy||!client;
  show('codeGroup',verifying);show('passwordGroup',passwordNeeded);
  show('suggestionGroup',passwordNeeded&&(mode==='signup'||recovering));
  const chooseMethod=!verifying&&!recovering;
  show('cancelFlow',!chooseMethod);
  show('socialOptions',!restoring&&chooseMethod&&['login','signup'].includes(mode));
  $('google').disabled=authBusy||!client;
  show('forgotLink',chooseMethod&&mode==='login');
  show('authLinks',!restoring&&chooseMethod&&!authBusy);
  show('authForm',!restoring&&Boolean(client));
  show('signupLink',mode==='login');show('otpLink',mode==='login');show('loginLink',mode!=='login');

}
function switchMode(value){
  mode=value;challenge=null;$('code').value='';$('password').value='';$('showPassword').checked=false;
  history.replaceState(null,'',accountViewUrl(value==='login'?'/account.html':'/account.html?view='+value));
  $('password').type='password';status('authStatus','');updateForm();
}
function checked(result){if(result?.error)throw result.error;return result?.data}
async function loadAccount(){
  const generation=++userGeneration;
  const active=Boolean(session)&&!recovering&&mode!=='forgot';
  if(!active)rememberAccountDestination();
  if(recovering&&session?.user.email)$('email').value=session.user.email;
  if(active){
    const section=navigation.section(location.hash);
    if(!section){
      const destination=navigation.returnTo||'/';
      // Keep the brand screen visible until the next document paints.
      // A successful restore must not expose an empty account-settings shell.
      navigation.complete();showRestoration();location.replace(destination);return;
    }
    if(section!==location.hash)history.replaceState(null,'',navigation.view('/account.html',section));
    navigation.complete();
  }
  document.body.classList.toggle('auth-entry',!active);
  $('accountSignOut').disabled=!active;
  if(active){
    $('pageTitle').textContent='Account settings';document.title='Account settings · HealthBrowse AI';
    $('intro').textContent='Your profile, preferences and research. All in one place.';
  }else updateForm();
  hasSettings=false;
  settingsUI.activate(active);
  show('authPanel',!active);show('authForm',Boolean(client));
  for(const id of ['settingsStatus','historyStatus','savedStatus'])status(id,'');
  $('settingsForm').querySelector('button').disabled=true;
  $('privacyForm').querySelector('button').disabled=true;
  $('savedItems').replaceChildren();$('historyItems').replaceChildren();
  loadClinicianPanel($('clinicianAccess'),active&&clinicianAccessEnabled(),session?.user.id);
  stopNotices();stopNotices=startNotifications(active&&session.user.id);
  if(!active){
    if(recovering&&session&&publicConfig?.accountNotifications)void accountRequest('/api/me/notifications').catch(()=>{});
    return;
  }
  const loaders=[
    ['settingsStatus','/api/me/settings',data=>{
      const s=data.settings;$('saveChats').checked=s.saveChats??true;$('readingMode').value=normalizeReadingRole(s.readingMode);$('savedTheme').value=s.theme;$('saveHistory').checked=s.saveHistory;
      settingsUI.preferences(s);hasSettings=true;$('settingsForm').querySelector('button').disabled=false;$('privacyForm').querySelector('button').disabled=false;
    }],
    ['savedStatus','/api/me/saved',data=>renderSaved(data.items)],
    ['historyStatus','/api/me/history',data=>renderHistory(data.items)],
    ['nameStatus','/api/me/profile',data=>settingsUI.profile(data.profile)],
    ['chatsStatus','/api/me/chats',data=>renderChats(data.items)],
  ];
  await Promise.all(loaders.map(async([id,path,draw])=>{
    try{const data=await accountRequest(path);if(generation===userGeneration)draw(data)}
    catch(error){if(generation===userGeneration){
      if(id==='nameStatus')$('profileRole').options[0].text='Profile unavailable';
      status(id,failure(error,'Account data unavailable.'));
    }}
  }));
  if(generation===userGeneration){settingsUI.security();renderAccountDates();}
}
window.addEventListener('healthbrowse-language-change',renderAccountDates);
function renderAccountDates(){for(const el of document.querySelectorAll('[data-account-time]'))el.textContent=settingsUI.formatTime(el.dataset.accountTime)}
function renderSaved(items){
  const root=$('savedItems');root.replaceChildren();
  for(const row of items){
    const line=text('div','');line.className='row';
    const open=text('a',row.title||row.topic);open.href=researchUrl(row.topic);
    line.append(open,text('small',' · '+row.kind));
    if(row.url){try{const url=new URL(row.url);if(url.protocol==='https:'){const source=text('a',' Open source ↗');source.href=url.href;source.rel='noopener noreferrer';source.target='_blank';line.append(source)}}catch{/* Skip malformed legacy URL. */}}
    const remove=text('button','Remove');remove.type='button';line.append(remove);
    remove.onclick=async()=>{remove.disabled=true;try{
      await accountRequest('/api/me/saved/'+encodeURIComponent(row.id),{method:'DELETE'});line.remove();
      if(!root.children.length)root.append(text('p','No saved items yet.'));
    }catch(error){remove.disabled=false;status('savedStatus',failure(error,'Removal failed.'))}};
    root.append(line);
  }
  if(!items.length)root.append(text('p','No saved items yet.'));
}
function renderHistory(items){
  const root=$('historyItems');root.replaceChildren();
  for(const row of items){
    const line=text('div','');line.className='row';
    const open=text('a',row.questionLabel||row.topic);open.href=researchUrl(row.topic);
    const time=text('time',settingsUI.formatTime(row.created_at));time.dataset.accountTime=row.created_at;time.dateTime=row.created_at;line.append(open,text('small',' · '+row.kind+' · '),time);root.append(line);
  }
  if(!items.length)root.append(text('p','No saved public research activity.'));
  $('clearHistory').disabled=!items.length;
}
function clearTabData(){
  clearResearchSession();
  $('authForm').reset();
  recovering=false;challenge=null;
}
async function finishRecovery(){
  await passwordChangedAlert(session?.user.id);await detachAlerts(session?.user.id);
  checked(await client.auth.signOut({scope:'local'}));session=null;
  sessionStorage.removeItem('hb-account-recovery');recovering=false;clearTabData();
  switchMode('login');status('authStatus','Password updated. Sign in with your new password.');
}
$('authForm').onsubmit=async e=>{
  e.preventDefault();if(!client||authBusy)return;
  authBusy=true;updateForm();
  const email=$('email').value.trim(),password=$('password').value;
  try{
    if(challenge){
      const kind=challenge.kind;
      if(kind==='recovery')sessionStorage.setItem('hb-account-recovery','1');
      try{session=await confirmEmailChallenge(client.auth,challenge,$('code').value)}
      catch(error){if(kind==='recovery')sessionStorage.removeItem('hb-account-recovery');throw error}
      challenge=null;$('code').value='';
      if(kind==='recovery'){recovering=true;sessionStorage.setItem('hb-account-recovery','1');status('authStatus','Code verified. Choose a new password.')}
    }else if(recovering){
      await updateRecoveredPassword(client.auth,password);await finishRecovery();
    }else if(mode==='login'){
      session=await passwordLogin(client.auth,email,password);
      $('password').value='';
    }else{
      challenge=await startEmailChallenge(client.auth,mode,email,password,accountURL);
      $('password').value='';
      const messages={signup:'If signup can proceed, you will receive a confirmation email.',login:'If this account can sign in, check your email for a code or link.',recovery:'If this email belongs to an account, check it for password reset instructions.'};
      status('authStatus',messages[challenge.kind]);
    }
    if(session&&!recovering)history.replaceState(null,'',accountViewUrl('/account.html'));
    await loadAccount();
  }catch(error){
    status('authStatus',authErrorMessage(error));
  }finally{authBusy=false;updateForm()}
};
$('cancelFlow').onclick=async()=>{
  if(recovering&&client){try{checked(await client.auth.signOut({scope:'local'}))}catch(error){status('authStatus',failure(error,'Sign-out failed.'));return}}
  recovering=false;sessionStorage.removeItem('hb-account-recovery');switchMode('login');session=null;await loadAccount();
};
$('showPassword').onchange=()=>{$('password').type=$('showPassword').checked?'text':'password'};
$('generate').onclick=()=>{ $('password').value=suggestedPassword();$('showPassword').checked=true;$('password').type='text';status('authStatus','Suggested password generated. Save it in your password manager.'); };
$('google').onclick=async()=>{
  if(!client||authBusy)return;
  rememberAccountDestination();
  authBusy=true;updateForm();
  $('google').textContent='Opening Google…';status('authStatus','Continue on Google’s sign-in page.');
  try{checked(await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:accountURL}}))}
  catch(error){
    authBusy=false;$('google').textContent='Continue with Google';
    status('authStatus',authErrorMessage(error));updateForm();
  }
};
const signOut=async()=>{
  try{await detachAlerts(session?.user.id);checked(await client.auth.signOut({scope:'local'}));session=null;clearTabData();navigation.complete();switchMode('login');await loadAccount()}
  catch(error){status('settingsStatus',failure(error,'Sign-out failed. Try again.'))}
};
$('accountSignOut').onclick=signOut;
$('settingsForm').onsubmit=async e=>{
  e.preventDefault();if(!hasSettings)return;
  const generation=userGeneration,submit=$('settingsForm').querySelector('button');submit.disabled=true;
  try{
    const settings={readingMode:$('readingMode').value,theme:$('savedTheme').value,timezone:$('settingsTimezone').value};
    await accountRequest('/api/me/settings',{method:'PATCH',body:settings});
    if(generation===userGeneration){sessionStorage.setItem('hb-reader',JSON.stringify(settings.readingMode));
      if(settings.theme==='system')localStorage.removeItem('healthbrowse-theme');else localStorage.setItem('healthbrowse-theme',settings.theme);
      document.documentElement.dataset.theme=settings.theme==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):settings.theme;
      settingsUI.preferences(settings);settingsUI.setReadingMode(settings.readingMode);renderAccountDates();window.dispatchEvent(new Event('healthbrowse-theme-change'));status('settingsStatus','Preferences saved.');settingsUI.toast('Preferences saved');}
  }catch(error){status('settingsStatus',failure(error,'Settings could not be saved.'))}
  finally{if(generation===userGeneration)submit.disabled=false}
};
$('clearHistory').onclick=async()=>{
  if(!confirm((window.hbLabel ?? String)('Clear all saved research history for this account?')))return;
  $('clearHistory').disabled=true;
  try{await accountRequest('/api/me/history',{method:'DELETE'});renderHistory([]);status('historyStatus','History cleared.')}
  catch(error){$('clearHistory').disabled=false;status('historyStatus',failure(error,'Could not clear history.'))}
};

function showRestoration(error){
  restoring=true;
  document.body.classList.remove('auth-entry');
  document.body.classList.add('account-loading');
  settingsUI.activate(false);show('authPanel',false);show('accountLoading',!error);
  $('accountSignOut').disabled=true;
  $('pageTitle').textContent='HealthBrowse AI';
  document.title='HealthBrowse AI · Connecting';
  $('intro').textContent='Securely connecting to your account.';
  status('accountStartupStatus',error?authErrorMessage(error):'');
  show('accountStartupNotice',Boolean(error));
  show('authRetry',Boolean(error));$('authRetry').disabled=!error;
  $('accountLoading').setAttribute('aria-busy',String(!error));
  updateForm();
}
function finishRestoration(){
  restoring=false;document.body.classList.remove('account-loading');
  show('accountLoading',false);show('accountStartupNotice',false);show('authRetry',false);
  $('accountLoading').setAttribute('aria-busy','false');
}
function clearAccountView(){
  ++userGeneration;stopNotices();
  settingsUI.activate(false);
  loadClinicianPanel($('clinicianAccess'),false);
  for(const id of ['accountChats','savedItems','historyItems'])$(id).replaceChildren();
  status('chatsStatus','');
  // A confirmation belongs to the account that opened it, including when the
  // browser saves this document for Back/Forward navigation.
  if($('deleteChatsDialog').open)$('deleteChatsDialog').close();
  deleteChatsContext=null;
  $('deleteConfirmation').value='';$('confirmDeleteChats').disabled=true;
}
function subscribeToAuth(){
  if(authSubscribed)return;
  authSubscribed=true;
  client.auth.onAuthStateChange((event,newSession)=>{
    if(authBusy||event==='INITIAL_SESSION')return;
    if(event==='SIGNED_OUT'){
      const owner=session?.user.id;
      ++restoreRun;restorePending=false;finishRestoration();
      clearAccountView();clearTabData();session=null;
      setTimeout(()=>{void detachAlerts(owner);void loadAccount()},0);
    }else if(newSession){
      const changedOwner=newSession.user.id!==session?.user.id;
      if(restoring&&!changedOwner&&event!=='PASSWORD_RECOVERY')return;
      if(changedOwner){
        clearAccountView();clearTabData();
      }
      if(restoring){++restoreRun;restorePending=false;finishRestoration()}
      session=newSession;
      if(event==='PASSWORD_RECOVERY'){recovering=true;sessionStorage.setItem('hb-account-recovery','1')}
      if(changedOwner||event==='USER_UPDATED'||event==='PASSWORD_RECOVERY')setTimeout(()=>{if(!authBusy)void loadAccount()},0);
    }
  });
}
async function restoreAccount(){
  if(restorePending)return;
  const run=++restoreRun;
  restorePending=true;
  try{
    clearAccountView();showRestoration();
    // The deadline limits the visible wait, not the SDK operation. Retry waits
    // on the same pending restore; a late success can still open the account.
    const completion=restoreSession().then(restored=>{
      if(run!==restoreRun)return;
      if(session?.user.id&&session.user.id!==restored.session?.user.id)clearTabData();
      client=restored.client;session=restored.session;recovering=restored.recovering;
      if(restored.emailChanged&&!recovering)history.replaceState(null,'',navigation.view('/account.html','#profile'));
      subscribeToAuth();finishRestoration();
      status('authStatus',restored.callbackError?authErrorMessage(restored.callbackError):'');
      // Profile/history requests have their own in-page status. They must not
      // turn a successfully restored session back into a startup error.
      void loadAccount().catch(error=>{if(run===restoreRun)status('settingsStatus',failure(error,'Account data unavailable.'))});
    });
    await waitForAuth(completion);
  }catch(error){if(run===restoreRun)showRestoration(error)}
  finally{if(run===restoreRun){restorePending=false;updateForm()}}
}
function init(){
  if (forwardLegacySupportLink()) return;
  let tabStorage;
  try{tabStorage=sessionStorage}
  catch{
    showRestoration(new Error('Browser storage is unavailable. Allow site storage, then try again.'));
    $('authRetry').onclick=init;return;
  }
  window.addEventListener('hashchange', forwardLegacySupportLink);
  window.addEventListener('hashchange',()=>{
    if(!session)rememberAccountDestination();
    if(session&&['#clinician-review','#clinician-access'].includes(location.hash))
      loadClinicianPanel($('clinicianAccess'),clinicianAccessEnabled(),session.user.id);
  });
  const entry = new URL(location.href);
  navigation=createAccountNavigation(entry,tabStorage);
  rememberAccountDestination();
  restoreSession=createAccountRestorer({getClient:getAuthClient,entry,storage:tabStorage,cleanCallback:()=>history.replaceState(null,'',accountViewUrl('/account.html'))});
  $('authRetry').onclick=restoreAccount;
  for(const id of ['profileRole','readingMode'])readingModes.forEach(r=>$(id).append(new Option(readingLabel(r),r)));
  const view=new URLSearchParams(location.search).get('view');
  if(Object.hasOwn(modes,view))mode=view;
  else if(location.hash==='#signup')mode='signup';
  void restoreAccount();
}
init();
// Cache only the public shell. Back/Forward revalidates the saved session in
// this document, so it neither reloads nor exposes a previous account's data.
window.addEventListener('pagehide',event=>{
  if(!event.persisted)return;
  ++restoreRun;restorePending=false;clearAccountView();showRestoration();
});
window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  // A suspended interactive login/recovery can still complete asynchronously.
  // Keep the old full navigation only for that exceptional flow, so it cannot
  // compete with a second login or overwrite a revalidated account in place.
  if(authBusy){location.reload();return}
  restorePending=false;$('google').textContent='Continue with Google';
  if(restoreSession)void restoreAccount();else init();
});

function renderChats(items){
 const root=$('accountChats');root.replaceChildren();
 for(const chat of items){
  const row=text('div','');row.className='row';const open=text('a',chat.title);open.href='/?chat='+encodeURIComponent(chat.id);
  const detail=text('p',chat.topic+' · ');detail.className='muted';const time=text('time',settingsUI.formatTime(chat.updatedAt));time.dataset.accountTime=chat.updatedAt;time.dateTime=chat.updatedAt;detail.append(time);
  const actions=text('div','');actions.className='chat-actions';
  const rename=text('button','Rename'),remove=text('button','Delete');rename.type=remove.type='button';
  const form=document.createElement('form');form.hidden=true;
  const label=text('label','Chat name');const input=document.createElement('input');input.id='rename-'+chat.id;input.maxLength=160;input.required=true;input.value=chat.title;label.htmlFor=input.id;
  const save=text('button','Save name'),cancel=text('button','Cancel');save.type='submit';cancel.type='button';form.append(label,input,save,cancel);
  rename.onclick=()=>{form.hidden=false;input.focus()};cancel.onclick=()=>{form.hidden=true};
  form.onsubmit=async event=>{event.preventDefault();save.disabled=true;try{const data=await accountRequest('/api/me/chats/'+chat.id,{method:'PATCH',body:{title:input.value.trim()}});open.textContent=data.chat.title;form.hidden=true;status('chatsStatus','Chat renamed.')}catch(error){status('chatsStatus',error.message)}finally{save.disabled=false}};
  remove.onclick=async()=>{if(!confirm((window.hbLabel ?? String)('Delete this chat and all its messages? This cannot be undone.')))return;remove.disabled=true;try{await accountRequest('/api/me/chats/'+chat.id,{method:'DELETE'});row.remove();if(!root.children.length)root.append(text('p','No saved chats yet.'));status('chatsStatus','Chat deleted.')}catch(error){remove.disabled=false;status('chatsStatus',error.message)}};
  actions.append(rename,remove);row.append(open,detail,actions,form);root.append(row);
 }
 if(!items.length)root.append(text('p','No saved chats yet. Start a research chat on the desk.'));
}
$('emailForm').onsubmit=async event=>{
 event.preventDefault();if(!client||!session)return;const button=event.target.querySelector('button[type=submit]');button.disabled=true;
 const email=$('profileEmail').value.trim();
 try{
  if(email.toLowerCase()===session.user.email?.toLowerCase()){status('emailStatus','This is already your account email.');return}
  await requestEmailChange(client.auth,email,accountURL);
  sessionStorage.setItem('hb-email-change','1');
  status('emailStatus','Change requested. Check the current and new email inboxes for confirmation instructions.');settingsUI.toast('Email verification requested');
 }catch(error){status('emailStatus',authErrorMessage(error))}finally{button.disabled=false}
};
function openDeleteChats(){
 if(!session?.user.id||restoring||deleteChatsPending)return;
 deleteChatsContext={owner:session.user.id,generation:userGeneration};
 $('deleteConfirmation').value='';$('confirmDeleteChats').disabled=true;
 $('deleteChatsDialog').showModal();$('deleteConfirmation').focus();
}
$('deleteAllChats').onclick=$('deleteAllChatsFromHistory').onclick=openDeleteChats;
$('deleteConfirmation').oninput=()=>{$('confirmDeleteChats').disabled=deleteChatsPending||$('deleteConfirmation').value!=='DELETE'};
$('cancelDeleteChats').onclick=()=>{deleteChatsContext=null;$('deleteChatsDialog').close()};
$('confirmDeleteChats').onclick=async()=>{
 const context=deleteChatsContext;
 const current=()=>context&&context.owner===session?.user.id&&context.generation===userGeneration;
 if(deleteChatsPending||!$('deleteChatsDialog').open||!current()||$('deleteConfirmation').value!=='DELETE')return;
 const button=$('confirmDeleteChats');deleteChatsPending=true;button.disabled=true;
 for(const id of ['deleteAllChats','deleteAllChatsFromHistory'])$(id).disabled=true;
 const report=message=>{for(const id of ['deleteChatsStatus','chatsStatus'])status(id,message)};
 report('');
 try{
  await accountRequest('/api/me/chats',{method:'DELETE',body:{confirmation:'DELETE_ALL_CHATS'},expectedOwner:context.owner});
  if(!current())return;
  clearResearchSession();
  try{localStorage.setItem('hb-history-cleared',String(Date.now()))}catch{}
  renderChats([]);renderHistory([]);
  report('All saved chats, messages, and research activity were deleted.');
 }catch(error){if(current())report(error.message||'Could not delete chat history. Please try again.')}
 finally{
  deleteChatsPending=false;
  for(const id of ['deleteAllChats','deleteAllChatsFromHistory'])$(id).disabled=false;
  if(current()){
   deleteChatsContext=null;$('deleteChatsDialog').close();
   $('deleteConfirmation').value='';button.disabled=true;
  }
 }
};

$('privacyForm').onsubmit=async event=>{
 event.preventDefault();if(!hasSettings)return;const button=event.target.querySelector('button');button.disabled=true;
 try{await accountRequest('/api/me/settings',{method:'PATCH',body:{saveChats:$('saveChats').checked,saveHistory:$('saveHistory').checked}});if(!$('saveHistory').checked)renderHistory([]);status('privacyStatus','Privacy preferences saved.');settingsUI.toast('Privacy preferences saved')}
 catch(error){status('privacyStatus',error.message)}finally{button.disabled=false}
};
