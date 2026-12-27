import {hostedReview,hostedEndpoint} from './hosted-review.mjs';
import {isStagingWorkspace} from './staging-schema.mjs';
import {needsReview} from './credential-check.mjs';
import {imagingQuestions,imagingTopic} from '../dist/imaging-methods.js';
import {resolveAuthConfig} from './auth-config.mjs';
import {openBioEnabled,openBioModel} from './openbiollm.mjs';
import {researchAgreementVersion} from '../dist/agreement-version.js';
import {imagingSources} from './imaging-sources.mjs';
import {modelAPI} from './model-api.mjs';
import {b64,encrypt,readLimited,privateService,privateUploadsAvailable,privateReply,reject} from './private-research.mjs';

const allowed=new Set(['application/dicom','application/nifti','application/zip','image/jpeg','image/png','application/pdf']);
const verified=`SELECT registration,authority,status,revision,reviewer_id FROM hb_clinician_access WHERE issuer=? AND user_id=? AND status='approved' AND registration<>'' AND authority<>''`;
export async function imagingAPI(request,env,user,assets){
 const path=new URL(request.url).pathname;
 const hosted=path==='/api/me/imaging/hosted-review';
 const local=path==='/api/me/imaging/local-access';
 const productionScan=env.HEALTHBROWSE_ENV==='production'&&Boolean(hostedEndpoint(env));
 if(!env.DB||((local||hosted)?!(isStagingWorkspace(env)||productionScan):!openBioEnabled(env)))reject(404,'Unavailable.');
 const db=env.DB.withSession?.('first-primary')??env.DB,issuer=resolveAuthConfig(env).url;
 const read=async()=>{
  const row=await db.prepare(verified).bind(issuer,user.id).first();
  return needsReview(env,row)?null:row;
 };
 const credential=await read();
 if(local&&!credential)return privateReply({error:'Approved clinician credentials are required.',reason:'credentials'},403);
 if(!credential)reject(403,'Approved clinician credentials are required.');
 const agreement=await db.prepare('SELECT 1 AS accepted FROM hb_desk_agreements WHERE issuer=? AND user_id=? AND version=?').bind(issuer,user.id,researchAgreementVersion).first();
 if(local&&!agreement)return privateReply({error:'Research agreement required.',reason:'agreement'},403);
 if(!agreement)reject(403,'Accept the research agreement before using private imaging.');
 if(request.method!=='POST')reject(405,'Use the Buddy research workflow.');
 if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)reject(403,'Use your research desk.');
 // Only verify access here. Study bytes never pass through this endpoint.
 if(local)return privateReply({localReview:true,revision:credential.revision,hostedAvailable:Boolean(hostedEndpoint(env)),owner:user.id});
 if(hosted)return hostedReview(request,env,db,issuer,user,credential,read);
 if(path==='/api/me/imaging/explain'){
  const id=request.headers.get('x-study-id')||'';
  const row=await db.prepare('SELECT status FROM hb_imaging_audit WHERE id=? AND issuer=? AND user_id=? AND revision=?').bind(id,issuer,user.id,credential.revision).first();
  const kind=row?.status;if(!Object.hasOwn(imagingQuestions,kind))reject(404,'Research result unavailable.');
  // Public retrieval and generation receive only this fixed educational question, never a file, measurement, OCR or credential.
  const question=imagingQuestions[kind],body={mode:'chat',role:'Medical professional',topic:imagingTopic(kind),deck:0,question,searchQuery:question,buddyModel:openBioModel,history:[],browserContext:''};
  const [model,sources]=await Promise.all([modelAPI(new Request(new URL('/api/ai/answer',request.url),{method:'POST',headers:{authorization:request.headers.get('authorization'),'content-type':'application/json'},body:JSON.stringify(body)}),env,assets),imagingSources()]);
  if((await read())?.revision!==credential.revision)reject(403,'Clinician access has changed.');
  const explanation=await model.json();
  if(model.status===401||model.status===403)return privateReply(explanation,model.status);
  // A generator outage must not discard the independent public literature results.
  return privateReply({...explanation,...(!model.ok?{message:'The model explanation is unavailable. Public imaging references are shown below.'}:{}),imagingSources:sources});
 }
 if(path!=='/api/me/imaging')reject(404,'Unavailable.');
 if(env.HEALTHBROWSE_ENV==='production'&&!privateUploadsAvailable(env))reject(503,'The private research service is unavailable.');
 if(request.headers.get('x-deidentified')!=='yes')reject(400,'Confirm the study has been de-identified.');
 const mime=request.headers.get('content-type'),study=request.headers.get('x-study');
 if(!allowed.has(mime))reject(415,'Unsupported imaging or report file.');
 if(['application/nifti','application/dicom','application/zip'].includes(mime)&&study!=='abdominal-ct')reject(400,'Confirm this is an abdominal CT study.');
 const id=crypto.randomUUID(),context=[issuer,user.id,credential.revision,id];
 const sealed=await encrypt(env,'audit',context,new TextEncoder().encode(JSON.stringify({registration:credential.registration,jurisdiction:credential.authority,status:credential.status})));
 const bytes=await readLimited(request.body,24*1024*1024);
 const inserted=await db.prepare(`INSERT INTO hb_imaging_audit(id,issuer,user_id,revision,status,credential_ref,created_at)
  SELECT ?,?,?,?,'started',?,? WHERE (SELECT COUNT(*) FROM hb_imaging_audit WHERE issuer=? AND user_id=? AND created_at>?)<12`)
  .bind(id,issuer,user.id,credential.revision,sealed.iv+'.'+b64(sealed.cipher),new Date().toISOString(),issuer,user.id,new Date(Date.now()-3600000).toISOString()).run();
 if(!inserted.meta.changes)reject(429,'Hourly imaging research limit reached.');
 try{
  const result=await privateService(env,'study',bytes,mime,study==='abdominal-ct'?study:'');
  let output;
  if(['application/zip','application/nifti'].includes(mime)&&result?.kind==='spleen_ct'&&result.bundle==='spleen_ct_segmentation'&&result.version==='0.6.1'&&Number.isFinite(result.volumeMl)&&result.volumeMl>=0&&result.volumeMl<=12000000){
   output={kind:'spleen_ct',bundle:'spleen_ct_segmentation',version:'0.6.1',volumeMl:result.volumeMl};
  }else if(mime==='application/dicom'&&result?.kind==='ct_slice')output={kind:'ct_slice'};
  else if(result?.kind===(mime==='application/pdf'?'report':'raster')&&['application/pdf','image/png','image/jpeg'].includes(mime)&&Number.isInteger(result.pages)&&result.pages>=1&&result.pages<=12){
   output={kind:result.kind,pages:result.pages,terms:['spleen','abdomen','CT','MRI','ultrasound'].filter(term=>Array.isArray(result.terms)&&result.terms.includes(term))};
  }else reject(502,'The private service returned an invalid research result.');
  if((await read())?.revision!==credential.revision)reject(403,'Clinician access has changed.');
  await db.prepare('UPDATE hb_imaging_audit SET status=? WHERE id=?').bind(output.kind,id).run();
  return privateReply({id,researchOnly:true,result:output});
 }catch(error){await db.prepare("UPDATE hb_imaging_audit SET status='failed' WHERE id=?").bind(id).run();throw error}
}
