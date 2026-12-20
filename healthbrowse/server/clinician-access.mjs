import {isStagingWorkspace} from './staging-schema.mjs';
import {verifyCredential,needsReview} from './credential-check.mjs';
import {readApplication,scanLicense,documentWrites,reviewerDocument} from './clinician-license.mjs';
// Professional registration details belong only to the applicant and designated reviewers.
import {resolveAuthConfig} from './auth-config.mjs';
import {clinicianReviewers} from './account-notifications.mjs';
import {deliverNotices} from './notification-push.mjs';
import {privateUploadsAvailable} from './private-research.mjs';
import {openBioEnabled} from './openbiollm.mjs';

import {clinicianLlamaEndpoint} from './model-provider.mjs';

// The account API and inference must accept exactly the same clinician grants.
const clinicianAccessEnabled=env=>openBioEnabled(env)||Boolean(clinicianLlamaEndpoint(env,'professional'));

const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const base='/api/me/clinician-access';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const problem=(status,error)=>reply({error},status);
const ownStatus='SELECT status,revision,registration,authority,reviewer_id FROM hb_clinician_access WHERE issuer=? AND user_id=?';

function store(env,ctx){
 const db=env.DB?.withSession?.('first-primary')??env.DB;
 const issuer=resolveAuthConfig(env).url;
 const statement=(sql,params)=>db.prepare(sql).bind(issuer,...params);
 const query=(sql,params,action)=>statement(sql,params)[action]();
 async function transition(sql,params,target,revision,status,recipients,document=[]){
  const key='clinician:'+target+':'+revision;
  const notices=db.prepare(`INSERT OR IGNORE INTO hb_notifications(issuer,user_id,event_key,kind,created_at)
   SELECT a.issuer,r.key,?,r.value,? FROM hb_clinician_access a,json_each(?) r
   WHERE a.issuer=? AND a.user_id=? AND a.revision=? AND a.status=? AND changes()>0`)
   .bind(key,new Date().toISOString(),JSON.stringify(Object.fromEntries(recipients)),issuer,target,revision,status);
  const [result]=await db.batch([statement(sql,params),...document,notices]);
  if(result.meta.changes){
   const delivery=deliverNotices(db,issuer,recipients,key).catch(()=>{});
   if(ctx?.waitUntil)ctx.waitUntil(delivery);else await delivery;
  }
  return result;
 }
 async function read(userId){
  const row=await query(ownStatus,[userId],'first');
  if(!needsReview(env,row))return row;
  const recipients=[[userId,'access_pending'],...clinicianReviewers(env).filter(x=>x!==userId).map(id=>[id,'review_requested'])];
  await transition(`UPDATE hb_clinician_access SET status='pending',revision=revision+1,updated_at=CURRENT_TIMESTAMP
    WHERE issuer=? AND user_id=? AND revision=? AND status='approved' AND reviewer_id=?`,
    [userId,row.revision,row.reviewer_id],userId,row.revision+1,'pending',recipients);
  return query(ownStatus,[userId],'first');
 }
 return {database:db,issuer,query,transition,read};
}

function effectiveStatus(row,user){
 if(row&&row.status!=='legacy')return row.status;
 return user.app_metadata?.healthbrowse_clinician===true?'approved':'none';
}

export async function hasClinicianAccess(env,user){
 if(!clinicianAccessEnabled(env))return false;
 return effectiveStatus(await store(env).read(user.id),user)==='approved';
}

async function currentAccess(db,user,reviewer,reviewers,uploadsUnavailable,imagingEnabled,localEnabled){
 let row=await db.read(user.id);
 // Import existing grants into the review roster. A local decision always wins.
 if(!row&&user.app_metadata?.healthbrowse_clinician===true){
  await db.query("INSERT INTO hb_clinician_access(issuer,user_id,email,status) VALUES(?,?,?,'legacy') ON CONFLICT DO NOTHING",[user.id,user.email||''],'run');
  row=await db.read(user.id);
 }else if(row?.status==='legacy'&&user.app_metadata?.healthbrowse_clinician!==true){
  await db.query("DELETE FROM hb_clinician_access WHERE issuer=? AND user_id=? AND status='legacy'",[user.id],'run');
  row=await db.read(user.id);
 }
 const status=effectiveStatus(row,user);
 const needsReviewer=status==='pending'&&!reviewers.some(id=>id!==user.id.toLowerCase());
 return reply({status,revision:row?.revision??0,reviewer,...(uploadsUnavailable?{licenseUploadsAvailable:false}:{}),...((imagingEnabled||localEnabled)&&status==='approved'&&row?.status==='legacy'?{needsImagingCredentials:true}:{}),...(imagingEnabled&&!uploadsUnavailable&&row?.status==='approved'&&row.registration&&row.authority?{imaging:true}:{}),...(needsReviewer?{reviewerSetupRequired:true}:{})});
}

function validField(value,max){
 return typeof value==='string'&&value.trim().length>=2&&value.trim().length<=max&&!/[\x00-\x1f\x7f]/u.test(value);
}

async function apply(db,user,request,env,reviewer,reviewers){
 const application=await readApplication(request,env,db.issuer,user.id);
 const body=application.body;
 if(Object.keys(body).some(k=>!['fullName','authority','registration','revision'].includes(k))||
    !Number.isSafeInteger(body.revision)||body.revision<0||!validField(body.fullName,100)||
    !validField(body.authority,120)||!validField(body.registration,64)){
  return problem(400,'Enter your registered professional name, licensing authority and registration number.');
 }
 if(!user.email)return problem(400,'Use an account with an email address.');
 const row=await db.read(user.id);
 const status=effectiveStatus(row,user);
 if(status==='pending'||(status==='approved'&&row?.status!=='legacy'))return reply({status,reviewer});
 if(body.revision!==(row?.revision??0))return problem(409,'Your access status changed. Reload the page.');
 const recipients=[[user.id.toLowerCase(),'access_pending'],...reviewers.filter(id=>id!==user.id.toLowerCase()).map(id=>[id,'review_requested'])];
 const document=await documentWrites(env,db.database,db.issuer,user.id,body.revision+1,application);
 const result=await db.transition(`INSERT INTO hb_clinician_access(issuer,user_id,email,full_name,authority,registration,status)
  VALUES(?,?,?,?,?,?,'pending') ON CONFLICT(issuer,user_id) DO UPDATE SET
  email=excluded.email,full_name=excluded.full_name,authority=excluded.authority,registration=excluded.registration,
  status='pending',revision=revision+1,reviewer_id=NULL,updated_at=CURRENT_TIMESTAMP
  WHERE status IN ('denied','revoked','legacy') AND revision=?`,
  [user.id,user.email,body.fullName.trim(),body.authority.trim(),body.registration.trim(),body.revision],user.id,body.revision+1,'pending',recipients,document);
 if(result.meta.changes){
  // The application, encrypted scan and pending notifications are durable first.
  // Only new, non-reviewer applications qualify. Never undo a manual decision.
  if(!reviewer&&!row){
   const verified=await verifyCredential(env,db.issuer,user,application);
   if(verified){
    const outcome=await recordDecision(db,verified.actor,user.id,{decision:verified.decision,revision:1},true);
    if(outcome.ok)return reply({status:verified.decision,reviewer},201);
    return reply({status:effectiveStatus(await db.read(user.id),user),reviewer},201);
   }
  }
  return reply({status:'pending',reviewer},201);
 }
 const latest=effectiveStatus(await db.read(user.id),user);
 return ['pending','approved'].includes(latest)?reply({status:latest,reviewer}):problem(409,'Your access status changed. Reload the page.');
}

// Flag possible overlap without disclosing any other applicant's details.
// Use the same guard in the decision UPDATE to cover concurrent requests.
const duplicate=alias=>`EXISTS(SELECT 1 FROM hb_clinician_access other
 WHERE other.issuer=${alias}.issuer AND other.user_id<>${alias}.user_id
 AND lower(trim(other.authority))=lower(trim(${alias}.authority))
 AND lower(trim(other.registration))=lower(trim(${alias}.registration)))`;

async function listReviews(db,params){
 const status=params.get('status')||'pending';
 const after=params.get('after')||'';
 if(!['pending','approved'].includes(status)||(after&&!uuid.test(after)))return problem(400,'Invalid review filter.');
 const {results}=await db.query(`SELECT user_id AS id,email,full_name AS fullName,authority,registration,status,revision,
  EXISTS(SELECT 1 FROM hb_license_chunks c WHERE c.issuer=a.issuer AND c.user_id=a.user_id) AS hasLicense,
  ${duplicate('a')} AS duplicateRegistration
  FROM hb_clinician_access a WHERE issuer=? AND status IN (?,?) AND user_id>? ORDER BY user_id LIMIT 26`,
  [status,status==='approved'?'legacy':status,after],'all');
 const items=results.slice(0,25);
 return reply({items,next:results.length>25?items.at(-1).id:null});
}

async function recordDecision(db,reviewer,target,body,automated=false){
 if(!uuid.test(target))return problem(400,'Invalid applicant.');
 if(target.toLowerCase()===reviewer.toLowerCase())return problem(403,'Another reviewer must decide your own access.');
 const {decision,revision}=body;
 if(Object.keys(body).some(k=>!['decision','revision'].includes(k))||!['approved','denied','revoked'].includes(decision)||
    !Number.isSafeInteger(revision)||revision<1)return problem(400,'Invalid review decision.');
 const prior=decision==='revoked'?['approved','legacy']:['pending','pending'];
 const result=await db.transition(`UPDATE hb_clinician_access SET status=?2,reviewer_id=?3,revision=revision+1,updated_at=CURRENT_TIMESTAMP
  WHERE issuer=?1 AND user_id=?4 AND revision=?5 AND status IN (?6,?7) ${automated?"AND NOT "+duplicate("hb_clinician_access"):""}`,
  [decision,reviewer,target.toLowerCase(),revision,...prior],target.toLowerCase(),revision+1,decision,[[target.toLowerCase(),'access_'+decision]]);
 if(!result.meta.changes)return problem(409,'This request has changed. Refresh the list before reviewing it.');
 return reply({status:decision});
}

export async function clinicianAccessAPI(request,env,user,readBody,ctx){
 if(!clinicianAccessEnabled(env))return problem(404,'Clinician research is unavailable here.');
 const {pathname,searchParams}=new URL(request.url);
 const reviewers=clinicianReviewers(env);
 const reviewer=reviewers.includes(user.id.toLowerCase());
 const db=store(env,ctx);
 const uploadsUnavailable=env.HEALTHBROWSE_ENV==='production'&&!privateUploadsAvailable(env);
 if(uploadsUnavailable&&request.method==='POST'&&[base,base+'/license-scan'].includes(pathname))
  return problem(503,'License uploads are unavailable until the private verification service is connected.');
 if(pathname===base){
  if(request.method==='GET')return currentAccess(db,user,reviewer,reviewers,uploadsUnavailable,openBioEnabled(env),isStagingWorkspace(env)&&env.HOSPITAL_PILOT!=='true');
  if(request.method==='POST')return apply(db,user,request,env,reviewer,reviewers);
  return problem(405,'Method not supported.');
 }
 if(pathname===base+'/license-scan'&&request.method==='POST')return scanLicense(request,env,db.issuer,user.id);
 if(!reviewer)return problem(403,'Reviewer access is required.');
 const license=pathname.match(/^\/api\/me\/clinician-access\/licenses\/([a-f0-9-]+)$/i);
 if(license&&uuid.test(license[1])&&request.method==='GET')return reviewerDocument(env,db.database,db.issuer,license[1].toLowerCase());
 if(pathname===base+'/reviews'&&request.method==='GET')return listReviews(db,searchParams);
 if(pathname.startsWith(base+'/reviews/')&&request.method==='POST'){
  const target=pathname.slice((base+'/reviews/').length);
  return recordDecision(db,user.id,target,await readBody(request));
 }
 return problem(404,'Unknown clinician access action.');
}
