const offlineCache='healthbrowse-offline-v3';
const offlineIcons=new Set(['/favicon.svg?v=atlas-2','/favicon-16.png?v=atlas-2','/favicon-32.png?v=atlas-2']);
self.addEventListener('install', event=>{
  event.waitUntil(caches.open(offlineCache).then(cache=>cache.addAll(['/offline.html','/language.js',...offlineIcons])));
});
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('healthbrowse-offline-')&&k!==offlineCache).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate'){
    event.respondWith(fetch(event.request).catch(()=>caches.match('/offline.html')));
  }else if(url.pathname==='/language.js'){
    event.respondWith(fetch(event.request).catch(()=>caches.match('/language.js')));
  }else if(offlineIcons.has(url.pathname+url.search)){
    event.respondWith(caches.match(event.request).then(icon=>icon||fetch(event.request)));
  }
});

self.addEventListener('push',event=>{
 let notice;
 try{notice=event.data.json()}catch{return}
 const bodies={
  review_requested:'A clinician access request is ready for review.',
  access_pending:'Your clinician research access request was submitted.',
  access_approved:'Your clinician research access was updated.',
  access_denied:'Your clinician research access was updated.',
  access_revoked:'Your clinician research access was updated.',
  reset_requested:'There is a new account security notification.'
 };
 if(!Object.hasOwn(bodies,notice?.kind)||!/^[\w-]{24}$/.test(notice.tag))return;
 event.waitUntil((async()=>{
  if(!await caches.match('/browser-alerts-enabled',{cacheName:'hb-browser-alerts'}))return;
  await Promise.all([
  self.registration.showNotification('HealthBrowse AI',{body:bodies[notice.kind],tag:'hb-'+notice.tag}),
  self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>clients.forEach(client=>client.postMessage('healthbrowse-notification')))
  ]);
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const path=event.notification.tag==='hb-password-updated'?'/account.html#security':'/account.html#notifications';
 const href=new URL(path,self.location.origin).href;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>{
  const existing=windows.find(client=>client.url===href);
  return existing?existing.focus():self.clients.openWindow(href);
 }));
});
