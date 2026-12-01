import {buildPushPayload} from '@block65/webcrypto-web-push';

const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export async function signingKeys(db,origin){
 const read=()=>db.prepare('SELECT public_key AS publicKey,private_key AS privateKey FROM hb_push_keys WHERE origin=?').bind(origin).first();
 const saved=await read();if(saved)return saved;
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const pub=await crypto.subtle.exportKey('raw',pair.publicKey),priv=await crypto.subtle.exportKey('jwk',pair.privateKey);
 await db.prepare('INSERT OR IGNORE INTO hb_push_keys(origin,public_key,private_key) VALUES(?,?,?)').bind(origin,b64(new Uint8Array(pub)),priv.d).run();
 return read();
}
export function supportedEndpoint(endpoint){
 if(typeof endpoint!=='string'||endpoint.length>2048)return false;
 try{
  const u=new URL(endpoint);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.pathname.length<2)return false;
  return u.hostname==='fcm.googleapis.com'||u.hostname==='updates.push.services.mozilla.com'||
   u.hostname==='web.push.apple.com'||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com');
 }catch{return false}
}
export async function validSubscription(sub){
 if(!supportedEndpoint(sub?.endpoint)||typeof sub.keys?.auth!=='string'||typeof sub.keys?.p256dh!=='string'||!/^[\w-]{22}$/.test(sub.keys.auth)||!/^[\w-]{87}$/.test(sub.keys.p256dh))return false;
 try{
  const raw=Uint8Array.from(atob(sub.keys.p256dh.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  await crypto.subtle.importKey('raw',raw,{name:'ECDH',namedCurve:'P-256'},false,[]);
  return true;
 }catch{return false}
}
// Only fixed event types enter the encrypted payload. No credentials, applicant IDs or registration details.
export async function deliverNotices(db,issuer,recipients,eventKey){
 if(!recipients.length)return;
 const {results}=await db.prepare(`SELECT d.*,r.value AS kind FROM hb_push_devices d
  JOIN json_each(?) r ON r.key=d.user_id WHERE d.issuer=?`).bind(JSON.stringify(Object.fromEntries(recipients)),issuer).all();
 const keys=new Map();
 const tag=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(eventKey)))).slice(0,24);
 async function send(row){
  if(!supportedEndpoint(row.endpoint))return;
  try{
   if(!keys.has(row.origin))keys.set(row.origin,signingKeys(db,row.origin));
   const vapid={...await keys.get(row.origin),subject:row.origin};
   const sub={endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}};
   // Use a short opaque tag to coalesce retries without putting a user ID into the notification.
   const options=await buildPushPayload({data:JSON.stringify({kind:row.kind,tag}),options:{ttl:600}},sub,vapid);
   for(let attempt=0;attempt<2;attempt++){
    let res;
    try{res=await fetch(row.endpoint,{...options,redirect:'manual',signal:AbortSignal.timeout(3500)})}
    catch{if(!attempt)continue;break}
    void res.body?.cancel().catch(()=>{});
    if([404,410].includes(res.status)){
     await db.prepare('DELETE FROM hb_push_devices WHERE endpoint=? AND issuer=? AND user_id=? AND auth=?').bind(row.endpoint,issuer,row.user_id,row.auth).run();
    }
    if(res.status<500)break;
   }
  }catch{ /* An unavailable push service cannot undo the private inbox notification. */ }
 }
 for(let i=0;i<results.length;i+=6)await Promise.all(results.slice(i,i+6).map(send));
}
