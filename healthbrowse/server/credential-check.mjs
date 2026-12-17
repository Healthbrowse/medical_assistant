import {authorityFor} from '../dist/licensing-authorities.js';
import {isStagingWorkspace} from './staging-schema.mjs';
import {b64,readLimited} from './private-research.mjs';

// Only a private service binding may attest to identity and registration.
// Document OCR, user metadata and text similarity never decide access.
export async function verifyCredential(env,issuer,user,application){
 const service=env.CREDENTIAL_REGISTRY;
 if(!isStagingWorkspace(env)||env.CREDENTIAL_AUTOMATION!=='verified-only'||!service?.fetch)return null;
 try{
  const {body,content}=application;
  const authority=authorityFor(body.authority);
  if(!authority)return null;
  const request={
   authorityCode:authority.code,
   challenge:crypto.randomUUID(),issuer,subject:user.id,revision:body.revision+1,
   authority:body.authority.trim(),registration:body.registration.trim(),fullName:body.fullName.trim(),
   documentSha256:b64(new Uint8Array(await crypto.subtle.digest('SHA-256',content)))
  };
  const response=await service.fetch(new Request('https://registry.internal/v1/verify',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
   headers:{'content-type':'application/json'},body:JSON.stringify(request)
  }));
  if(response.status!==200||!response.headers.get('content-type')?.startsWith('application/json'))return null;
  const result=JSON.parse(new TextDecoder().decode(await readLimited(response.body,8192)));
  if(!Object.entries(request).every(([k,v])=>result[k]===v))return null;
  const now=Date.now();
  if(!Number.isSafeInteger(result.checkedAt)||result.checkedAt>now||now-result.checkedAt>300000||
     result.primarySource!==true||result.identityVerified!==true||result.documentVerified!==true||
     result.uniqueMatch!==true||typeof result.receipt!=='string'||!/^[-a-zA-Z0-9_]{8,64}$/.test(result.receipt||''))return null;
  const actor='registry:'+result.receipt;
  if(result.status==='active'&&result.unrestricted===true&&Number.isSafeInteger(result.validUntil)&&
     result.validUntil>now)return {decision:'approved',actor:actor+':'+Math.min(result.validUntil,now+86400000)};
  if(['revoked','suspended'].includes(result.status)&&result.final===true)return {decision:'denied',actor};
 }catch{/* An unavailable or incomplete source always leaves the application for review. */}
 return null;
}

// Bound an automated research grant to the shorter of registry validity and
// one day. A subsequent request requires a reviewer after this lease expires.
export function needsReview(env,record){
 if(record?.status!=='approved'||!record.reviewer_id?.startsWith('registry:'))return false;
 const expiry=Number(record.reviewer_id.split(':')[2]);
 return !isStagingWorkspace(env)||env.CREDENTIAL_AUTOMATION!=='verified-only'||
  !env.CREDENTIAL_REGISTRY?.fetch||!Number.isSafeInteger(expiry)||expiry<=Date.now();
}
