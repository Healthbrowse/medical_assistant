import {resolveAuthConfig} from './auth-config.mjs';
import {isStagingWorkspace} from './staging-schema.mjs';
import {signingKeys,validSubscription,deliverNotices} from './notification-push.mjs';

export function accountNotificationsEnabled(env){
 return Boolean(env.DB)&&(env.HEALTHBROWSE_ENV==='production'||isStagingWorkspace(env));
}

export function clinicianReviewers(env){
 return [...new Set((env.CLINICIAN_REVIEWER_IDS||'').toLowerCase().split(',').map(x=>x.trim())
  .filter(x=>/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(x)))];
}
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function notificationsAPI(request,env,user,readBody,ctx){
 if(!accountNotificationsEnabled(env))return reply({error:'Account notifications are unavailable here.'},404);
 const db=env.DB.withSession?.('first-primary')??env.DB;
 const issuer=resolveAuthConfig(env).url,uid=user.id.toLowerCase(),url=new URL(request.url);
 const path=url.pathname.slice('/api/me/notifications'.length),method=request.method;
 const reviewer=clinicianReviewers(env).includes(uid)?1:0;
 const owner="issuer=? AND user_id=? AND (kind<>'review_requested' OR ?=1)";
 if(!path&&method==='GET'){
  // Auth supplies the dates after validating the session. Never infer an account from a submitted email.
  const events=[['welcome','account_created',user.created_at],['recovery:'+user.recovery_sent_at,'reset_requested',user.recovery_sent_at]];
  const recent=events.filter(e=>typeof e[2]==='string'&&Number.isFinite(Date.parse(e[2])));
  if(recent.length){
   const saved=await db.batch(recent.map(([key,kind,date])=>
    db.prepare(`INSERT OR IGNORE INTO hb_notifications(issuer,user_id,event_key,kind,created_at)
     SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS(SELECT 1 FROM hb_notifications WHERE issuer=?1 AND user_id=?2 AND event_key=?3)`)
     .bind(issuer,uid,key,kind,new Date(date).toISOString())));
   const index=recent.findIndex(([,kind,date])=>kind==='reset_requested'&&Date.now()-Date.parse(date)<3600000);
   if(index>=0&&saved[index].meta.changes){
    const delivery=deliverNotices(db,issuer,[[uid,'reset_requested']],recent[index][0]).catch(()=>{});
    if(ctx?.waitUntil)ctx.waitUntil(delivery);else await delivery;
   }
  }
  const {results}=await db.prepare(`SELECT id,kind,created_at AS createdAt,seen,
   SUM(1-seen) OVER() AS unread,MAX(id) OVER() AS through FROM hb_notifications WHERE `+owner+
   ' ORDER BY created_at DESC,id DESC LIMIT 50').bind(issuer,uid,reviewer).all();
  const {unread=0,through=null}=results[0]||{};
  return reply({items:results.map(({id,kind,createdAt,seen})=>({id,kind,createdAt,seen})),unread,through});
 }
 if(request.headers.has('origin')&&request.headers.get('origin')!==url.origin)return reply({error:'Use your HealthBrowse account.'},403);
 if(path==='/read'&&method==='POST'){
  const {through}=await readBody(request);
  if(!Number.isSafeInteger(through)||through<1)return reply({error:'Invalid notification.'},400);
  await db.prepare('UPDATE hb_notifications SET seen=1 WHERE '+owner+' AND id<=? AND seen=0').bind(issuer,uid,reviewer,through).run();
  return reply({read:true});
 }
 if(path==='/key'&&method==='GET')return reply({publicKey:(await signingKeys(db,url.origin)).publicKey});
 if(path==='/device'&&method==='POST'){
  const sub=await readBody(request);
  if(!await validSubscription(sub))return reply({error:'This browser push subscription is unsupported or invalid.'},400);
  const result=await db.prepare(`INSERT INTO hb_push_devices(endpoint,issuer,user_id,origin,auth,p256dh)
   SELECT ?1,?2,?3,?4,?5,?6 WHERE (SELECT COUNT(*) FROM hb_push_devices WHERE issuer=?2 AND user_id=?3)<8
    OR EXISTS(SELECT 1 FROM hb_push_devices WHERE endpoint=?1 AND issuer=?2 AND user_id=?3 AND origin=?4)
   ON CONFLICT(endpoint) DO UPDATE SET auth=excluded.auth,p256dh=excluded.p256dh
   WHERE issuer=excluded.issuer AND user_id=excluded.user_id AND origin=excluded.origin`)
   .bind(sub.endpoint,issuer,uid,url.origin,sub.keys.auth,sub.keys.p256dh).run();
  return result.meta.changes?reply({enabled:true}):reply({error:'Remove an old browser subscription and try again.'},409);
 }
 if(path==='/device'&&method==='DELETE'){
  const {endpoint}=await readBody(request);
  if(typeof endpoint!=='string'||endpoint.length>2048)return reply({error:'Invalid browser subscription.'},400);
  await db.prepare('DELETE FROM hb_push_devices WHERE issuer=? AND user_id=? AND origin=? AND endpoint=?').bind(issuer,uid,url.origin,endpoint).run();
  return reply({enabled:false});
 }
 return reply({error:'Unknown notification action.'},404);
}
