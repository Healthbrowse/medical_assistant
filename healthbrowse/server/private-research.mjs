// This binding must resolve inside the private network. No public URL fallback.
export class ResearchError extends Error {
 constructor(status,message){super(message);this.status=status}
}
export function reject(status,message){throw new ResearchError(status,message)}
export const privateReply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
export async function readLimited(stream,maximum){
 if(!stream)reject(400,'Choose a file.');
 const reader=stream.getReader(),chunks=[];let length=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   length+=value.length;if(length>maximum){await reader.cancel();reject(413,'File exceeds the upload limit.')}
   chunks.push(value);
  }
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
 return bytes;
}
// Production collects credentials only when encrypted storage and the private scanner are configured.
export function privateUploadsAvailable(env){
 try{return Boolean(env.MONAI_SERVICE?.fetch&&env.MONAI_SERVICE_TOKEN&&un64(env.CLINICIAN_DOCUMENT_KEY).length===32)}
 catch{return false}
}
export async function privateService(env,path,bytes,type,study=''){
 if(!env.MONAI_SERVICE?.fetch||!env.MONAI_SERVICE_TOKEN)reject(503,'The private research service is unavailable.');
 let response;
 try{
  response=await env.MONAI_SERVICE.fetch(new Request('http://monai.internal/'+path,{method:'POST',redirect:'manual',
   headers:{authorization:'Bearer '+env.MONAI_SERVICE_TOKEN,'content-type':type,'x-study':study},body:bytes,
   signal:AbortSignal.timeout(path==='license'?30000:120000)}));
  if(response.ok)return JSON.parse(new TextDecoder().decode(await readLimited(response.body,8192)));
 }catch{reject(503,'The private research service did not complete the request.')}
 if([400,413,415,422].includes(response.status))reject(response.status,'The file could not be processed. Check the supported format, size and de-identification requirements.');
 if(response.status===429)reject(429,'The private research service is busy. Try again shortly.');
 reject(503,'The private research service is unavailable.');
}
export function b64(bytes){
 let out='';for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(out);
}
export const un64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export async function secretKey(env,purpose){
 let raw;try{raw=un64(env.CLINICIAN_DOCUMENT_KEY)}catch{}
 if(raw?.length!==32)reject(503,'Private credential storage is unavailable.');
 const root=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
 const signature=purpose==='proof';
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),info:new TextEncoder().encode('HealthBrowse/v1/'+purpose)},root,
  signature?{name:'HMAC',hash:'SHA-256',length:256}:{name:'AES-GCM',length:256},false,signature?['sign','verify']:['encrypt','decrypt']);
}
export async function encrypt(env,purpose,context,bytes){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await secretKey(env,purpose);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(JSON.stringify(context))},key,bytes);
 return {iv:b64(iv),cipher:new Uint8Array(cipher)};
}
