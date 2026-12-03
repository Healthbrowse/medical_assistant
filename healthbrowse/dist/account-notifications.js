import {accountRequest,publicConfig} from './account-client.js';

const base='/api/me/notifications';
const deviceKey='hb-push-owner';
const byId=id=>document.getElementById(id);
const ownerFor=uid=>publicConfig?.supabaseUrl+'|'+uid;
const supported=()=>window.isSecureContext&&'Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window;
const messages={
 account_created:'Your HealthBrowse account is ready.',
 reset_requested:'A password reset was requested for your account.',
 review_requested:'A clinician access request is ready for review.',
 access_pending:'Your clinician research access request was submitted.',
 access_approved:'Your clinician research access was approved.',
 access_denied:'Your clinician research access request was declined.',
 access_revoked:'Your clinician research access was revoked.'
};

function deviceOwner(){try{return localStorage.getItem(deviceKey)}catch{return null}}
async function subscription(){
 const reg=await navigator.serviceWorker.getRegistration('/');
 return reg?.pushManager?.getSubscription();
}
async function clearDevice(owner){
 if(!owner||deviceOwner()!==owner)return;
 localStorage.removeItem(deviceKey);
 await caches.delete('hb-browser-alerts');
 try{
  const sub=await subscription();
  if(sub)await Promise.allSettled([sub.unsubscribe(),accountRequest(base+'/device',{
   method:'DELETE',body:{endpoint:sub.endpoint},signal:AbortSignal.timeout(2000)
  })]);
 }catch{/* Signing out still completes when the push service is offline. */}
}
export async function detachAlerts(uid){
 if(uid)await clearDevice(ownerFor(uid)).catch(()=>{});
}
export async function passwordChangedAlert(uid){
 if(!uid||!supported()||Notification.permission!=='granted'||deviceOwner()!==ownerFor(uid))return;
 try{
  const reg=await navigator.serviceWorker.getRegistration('/');
  await reg?.showNotification('HealthBrowse account security',{body:'Your password was updated.',tag:'hb-password-updated'});
 }catch{/* The successful password form has its own confirmation. */}
}
async function enableAlerts(uid,active){
 // Request permission inside the original click, including on mobile browsers.
 if(await Notification.requestPermission()!=='granted')throw Error('Alerts are off. Allow notifications in your site settings to enable them.');
 await navigator.serviceWorker.register('/sw.js');
 const reg=await navigator.serviceWorker.ready;
 let sub=await reg.pushManager.getSubscription();
 const {publicKey}=await accountRequest(base+'/key');
 if(!active())return;
 if(sub&&deviceOwner()!==ownerFor(uid)){await sub.unsubscribe();sub=null}
 if(!sub){
  const applicationServerKey=Uint8Array.from(atob(publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
 }
 try{
  if(!active())throw Error('Sign in again to enable alerts.');
  await accountRequest(base+'/device',{method:'POST',body:sub.toJSON()});
  if(!active())throw Error('Sign in again to enable alerts.');
  const cache=await caches.open('hb-browser-alerts');
  await cache.put('/browser-alerts-enabled',new Response('enabled'));
  localStorage.setItem(deviceKey,ownerFor(uid));
 }catch(error){await sub.unsubscribe().catch(()=>{});throw error}
}

export function startNotifications(uid){
 const controls=byId('notificationControls'),desk=byId('deskNotices'),list=byId('noticeList');
 if(controls)controls.hidden=true;
 if(desk)desk.hidden=true;
 if(!uid||!publicConfig?.accountNotifications)return ()=>{};
 if(controls)controls.hidden=false;
 if(desk)desk.hidden=false;
 const owner=ownerFor(uid),read=byId('readNotices'),button=byId('pushToggle');
 const count=byId('notificationCount'),status=byId('inboxStatus'),pushStatus=byId('pushStatus');
 let active=true,through=null,sequence=0;
 const previousOwner=deviceOwner();
 const switched=previousOwner&&previousOwner!==owner?clearDevice(previousOwner).catch(()=>{}):Promise.resolve();
 const signal=new AbortController();
 function drawInbox(items){
  list.replaceChildren();
  for(const item of items){
   const row=document.createElement('li');
   const title=document.createElement(item.seen?'span':'strong');
   title.textContent=messages[item.kind]||'Account update';
   const time=document.createElement('small');
   time.textContent=' · '+new Date(item.createdAt).toLocaleString();
   row.append(title,time);
   if(item.kind==='review_requested'||item.kind.startsWith('access_')){
    const link=document.createElement('a');link.href=item.kind==='review_requested'?'/account.html#clinician-review':'/account.html#clinician-access';
    link.textContent=item.kind==='review_requested'?'Review clinician requests':'View clinician access';
    row.append(' · ',link);
   }else if(item.kind==='reset_requested'){
    const link=document.createElement('a');link.href='/account.html#security';link.textContent='Account security';row.append(' · ',link);
   }
   list.append(row);
  }
 }
 async function refresh(){
  if(!active||document.hidden)return;
  const current=++sequence;
  try{
   const result=await accountRequest(base,{signal:signal.signal});
   if(!active||sequence!==current)return;
   through=result.through;count.textContent=result.unread?'('+result.unread+' unread)':'';
   if(list){read.disabled=!result.unread;status.textContent=result.items.length?'':'Your inbox is empty.';drawInbox(result.items)}
   const welcome=byId('welcomeNotice');
   if(welcome&&result.items.some(item=>item.kind==='account_created'&&!item.seen&&Date.now()-Date.parse(item.createdAt)<600000)){
    const key='hb-welcome-notice:'+owner;
    if(!sessionStorage.getItem(key)){welcome.textContent=messages.account_created;sessionStorage.setItem(key,'1')}
   }
  }catch{if(active&&status)status.textContent='Could not load your inbox. Open Notifications again to retry.'}
 }
 async function showDevice(){
  if(!button)return;
  if(!supported()){pushStatus.textContent='Browser alerts are unavailable in this browser. Your inbox still receives updates.';return}
  try{
   await switched;const sub=await subscription();if(!active)return;
   const enabled=Boolean(sub)&&deviceOwner()===owner&&Notification.permission==='granted';
   button.textContent=enabled?'Disable browser alerts':'Enable browser alerts';
   button.disabled=Notification.permission==='denied';
   pushStatus.textContent=enabled?'Alerts are on for this account on this device.':button.disabled?'Notifications are blocked. Allow them in your browser’s site settings.':'Get clinician access updates on this device.';
   button.onclick=async()=>{
    button.disabled=true;
    try{
     if(enabled)await clearDevice(owner);else await enableAlerts(uid,()=>active);
     if(active)await showDevice();
    }catch(error){if(active){await showDevice();pushStatus.textContent=error.message||'Could not update browser alerts.'}}
   };
  }catch{if(active)pushStatus.textContent='Browser alerts are unavailable. Your inbox still receives updates.'}
 }
 if(read)read.onclick=async()=>{
  if(!through)return;read.disabled=true;
  try{await accountRequest(base+'/read',{method:'POST',body:{through},signal:signal.signal});await refresh()}
  catch{if(active){status.textContent='Could not mark notifications as read. Try again.';read.disabled=false}}
 };
 window.addEventListener('focus',refresh,{signal:signal.signal});
 window.addEventListener('hashchange',refresh,{signal:signal.signal});
 document.addEventListener('visibilitychange',refresh,{signal:signal.signal});
 navigator.serviceWorker?.addEventListener('message',event=>{if(event.data==='healthbrowse-notification')void refresh()},{signal:signal.signal});
 const timer=setInterval(refresh,60000);
 void showDevice();void refresh();
 return ()=>{
  active=false;signal.abort();clearInterval(timer);
  if(read){read.onclick=null;read.disabled=true;list.replaceChildren();status.textContent='';pushStatus.textContent='';controls.hidden=true}
  if(button){button.onclick=null;button.disabled=true}
  if(desk)desk.hidden=true;
  if(byId('welcomeNotice'))byId('welcomeNotice').textContent='';
  count.textContent='';
 };
}
