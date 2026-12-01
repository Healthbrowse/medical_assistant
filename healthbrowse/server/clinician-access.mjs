// Professional registration details belong only to the applicant and designated reviewers.
import {resolveAuthConfig} from './auth-config.mjs';
import {openBioEnabled} from './openbiollm.mjs';

const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const base='/api/me/clinician-access';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const problem=(status,error)=>reply({error},status);
const ownStatus='SELECT status,revision FROM hb_clinician_access WHERE issuer=? AND user_id=?';

function store(env){
 const db=env.DB?.withSession?.('first-primary')??env.DB;
 const issuer=resolveAuthConfig(env).url;
 async function query(sql,params,action){
  const execute=()=>db.prepare(sql).bind(issuer,...params)[action]();
  try{return await execute()}
  catch(error){
   // New Previews may receive traffic before migrations run. Use the tracked,
   // idempotent migration and retry once, only when this table is missing.
   if(typeof HEALTHBROWSE_CLINICIAN_SCHEMA!=='string'||!String(error?.message).includes('no such table: hb_clinician_access'))throw error;
   await db.prepare(HEALTHBROWSE_CLINICIAN_SCHEMA).bind().run();
   return execute();
  }
 }
 return {query,read:userId=>query(ownStatus,[userId],'first')};
}

function effectiveStatus(row,user){
 if(row&&row.status!=='legacy')return row.status;
 return user.app_metadata?.healthbrowse_clinician===true?'approved':'none';
}

export async function hasClinicianAccess(env,user){
 if(!openBioEnabled(env))return false;
 return effectiveStatus(await store(env).read(user.id),user)==='approved';
}

async function currentAccess(db,user,reviewer){
 let row=await db.read(user.id);
 // Import existing grants into the review roster. A local decision always wins.
 if(!row&&user.app_metadata?.healthbrowse_clinician===true){
  await db.query("INSERT INTO hb_clinician_access(issuer,user_id,email,status) VALUES(?,?,?,'legacy') ON CONFLICT DO NOTHING",[user.id,user.email||''],'run');
  row=await db.read(user.id);
 }else if(row?.status==='legacy'&&user.app_metadata?.healthbrowse_clinician!==true){
  await db.query("DELETE FROM hb_clinician_access WHERE issuer=? AND user_id=? AND status='legacy'",[user.id],'run');
  row=await db.read(user.id);
 }
 return reply({status:effectiveStatus(row,user),revision:row?.revision??0,reviewer});
}

function validField(value,max){
 return typeof value==='string'&&value.trim().length>=2&&value.trim().length<=max&&!/[\x00-\x1f\x7f]/u.test(value);
}

async function apply(db,user,body,reviewer){
 if(Object.keys(body).some(k=>!['fullName','authority','registration','revision'].includes(k))||
    !Number.isSafeInteger(body.revision)||body.revision<0||!validField(body.fullName,100)||
    !validField(body.authority,120)||!validField(body.registration,64)){
  return problem(400,'Enter your registered professional name, licensing authority and registration number.');
 }
 if(!user.email)return problem(400,'Use an account with an email address.');
 const row=await db.read(user.id);
 const status=effectiveStatus(row,user);
 if(status==='pending'||status==='approved')return reply({status,reviewer});
 if(body.revision!==(row?.revision??0))return problem(409,'Your access status changed. Reload the page.');
 const result=await db.query(`INSERT INTO hb_clinician_access(issuer,user_id,email,full_name,authority,registration,status)
  VALUES(?,?,?,?,?,?,'pending') ON CONFLICT(issuer,user_id) DO UPDATE SET
  email=excluded.email,full_name=excluded.full_name,authority=excluded.authority,registration=excluded.registration,
  status='pending',revision=revision+1,reviewer_id=NULL,updated_at=CURRENT_TIMESTAMP
  WHERE status IN ('denied','revoked','legacy') AND revision=?`,
  [user.id,user.email,body.fullName.trim(),body.authority.trim(),body.registration.trim(),body.revision],'run');
 if(result.meta.changes)return reply({status:'pending',reviewer},201);
 const latest=effectiveStatus(await db.read(user.id),user);
 return ['pending','approved'].includes(latest)?reply({status:latest,reviewer}):problem(409,'Your access status changed. Reload the page.');
}

async function listReviews(db,params){
 const status=params.get('status')||'pending';
 const after=params.get('after')||'';
 if(!['pending','approved'].includes(status)||(after&&!uuid.test(after)))return problem(400,'Invalid review filter.');
 const {results}=await db.query(`SELECT user_id AS id,email,full_name AS fullName,authority,registration,status,revision
  FROM hb_clinician_access WHERE issuer=? AND status IN (?,?) AND user_id>? ORDER BY user_id LIMIT 26`,
  [status,status==='approved'?'legacy':status,after],'all');
 const items=results.slice(0,25);
 return reply({items,next:results.length>25?items.at(-1).id:null});
}

async function recordDecision(db,reviewer,target,body){
 if(!uuid.test(target))return problem(400,'Invalid applicant.');
 if(target.toLowerCase()===reviewer.toLowerCase())return problem(403,'Another reviewer must decide your own access.');
 const {decision,revision}=body;
 if(Object.keys(body).some(k=>!['decision','revision'].includes(k))||!['approved','denied','revoked'].includes(decision)||
    !Number.isSafeInteger(revision)||revision<1)return problem(400,'Invalid review decision.');
 const prior=decision==='revoked'?['approved','legacy']:['pending','pending'];
 const result=await db.query(`UPDATE hb_clinician_access SET status=?2,reviewer_id=?3,revision=revision+1,updated_at=CURRENT_TIMESTAMP
  WHERE issuer=?1 AND user_id=?4 AND revision=?5 AND status IN (?6,?7)`,
  [decision,reviewer,target.toLowerCase(),revision,...prior],'run');
 if(!result.meta.changes)return problem(409,'This request has changed. Refresh the list before reviewing it.');
 return reply({status:decision});
}

export async function clinicianAccessAPI(request,env,user,readBody){
 if(!openBioEnabled(env))return problem(404,'Clinician research is unavailable here.');
 const {pathname,searchParams}=new URL(request.url);
 const reviewer=(env.CLINICIAN_REVIEWER_IDS||'').toLowerCase().split(',').some(id=>id.trim()===user.id.toLowerCase());
 const db=store(env);
 if(pathname===base){
  if(request.method==='GET')return currentAccess(db,user,reviewer);
  if(request.method==='POST')return apply(db,user,await readBody(request),reviewer);
  return problem(405,'Method not supported.');
 }
 if(!reviewer)return problem(403,'Reviewer access is required.');
 if(pathname===base+'/reviews'&&request.method==='GET')return listReviews(db,searchParams);
 if(pathname.startsWith(base+'/reviews/')&&request.method==='POST'){
  const target=pathname.slice((base+'/reviews/').length);
  return recordDecision(db,user.id,target,await readBody(request));
 }
 return problem(404,'Unknown clinician access action.');
}
