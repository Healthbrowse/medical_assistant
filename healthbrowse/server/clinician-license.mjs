import {privateService,readLimited,secretKey,b64,un64,encrypt,reject,privateReply} from './private-research.mjs';

const limit=4*1024*1024;
function documentType(bytes){
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10')return 'image/png';
 if(new TextDecoder().decode(bytes.slice(0,5))==='%PDF-')return 'application/pdf';
 reject(415,'Choose a PDF, JPG, JPEG or PNG license scan.');
}
async function proofData(bytes,type,issuer,uid,expires){
 const digest=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
 return new TextEncoder().encode(JSON.stringify([issuer,uid,type,digest,expires]));
}
export async function scanLicense(request,env,issuer,uid){
 const clock=Math.floor(Date.now()/3600000);
 const quota=await env.DB.prepare(`INSERT INTO hb_license_limits(issuer,user_id,hour,requests) VALUES(?,?,?,1)
  ON CONFLICT(issuer,user_id) DO UPDATE SET hour=excluded.hour,requests=CASE WHEN hour=excluded.hour THEN requests+1 ELSE 1 END
  WHERE hour<>excluded.hour OR requests<12`).bind(issuer,uid,clock).run();
 if(!quota.meta.changes)reject(429,'Hourly license scan limit reached.');
 const bytes=await readLimited(request.body,limit),type=documentType(bytes);
 if(request.headers.get('content-type')!==type)reject(415,'File content and selected format differ.');
 const key=await secretKey(env,'proof');
 const data=await privateService(env,'license',bytes,type);
 if(!data||data.parsed!==true)reject(422,'Upload a readable professional license.');
 const fields={};
 for(const [name,max] of [['fullName',100],['authority',120],['registration',64]]){
  const value=data.fields?.[name];fields[name]=typeof value==='string'?value.slice(0,max):'';
 }
 const expires=Date.now()+3600000;
 const signature=await crypto.subtle.sign('HMAC',key,await proofData(bytes,type,issuer,uid,expires));
 return privateReply({fields,proof:expires+'.'+b64(new Uint8Array(signature))});
}
export async function readApplication(request,env,issuer,uid){
 const media=request.headers.get('content-type')||'';
 if(!media.startsWith('multipart/form-data;'))reject(400,'A professional license scan is required.');
 const bytes=await readLimited(request.body,limit+16384);
 let form;try{form=await new Response(bytes,{headers:{'content-type':media}}).formData()}catch{reject(400,'Invalid application.')}
 const file=form.get('license');
 if(!file||typeof file==='string'||!file.size||file.size>limit)reject(400,'Choose a license scan up to 4 MiB.');
 const content=new Uint8Array(await file.arrayBuffer()),mime=documentType(content);
 const [time,sig]=String(form.get('proof')||'').split('.');
 const expires=Number(time);let valid=false;
 if(file.type===mime&&expires>Date.now()&&expires<=Date.now()+3600000&&sig?.length===44){
  const key=await secretKey(env,'proof');
  try{valid=await crypto.subtle.verify('HMAC',key,un64(sig),await proofData(content,mime,issuer,uid,expires))}catch{}
 }
 if(!valid)reject(400,'Select the license again to validate the uploaded document.');
 const body=Object.fromEntries(form);delete body.license;delete body.proof;
 body.revision=/^\d+$/.test(body.revision)?Number(body.revision):NaN;
 return {body,mime,content};
}
export async function documentWrites(env,db,issuer,uid,revision,{content,mime}){
 const {iv,cipher}=await encrypt(env,'license',[issuer,uid,revision,mime],content);
 const writes=[],size=192*1024;
 for(let i=0;i<cipher.length;i+=size){
  // Each insert follows the successful access transition in the same atomic D1 batch.
  writes.push(db.prepare(`INSERT INTO hb_license_chunks(issuer,user_id,revision,part,mime,iv,ciphertext)
   SELECT ?,?,?,?,?,?,? WHERE changes()>0`).bind(issuer,uid,revision,i/size,mime,iv,b64(cipher.subarray(i,i+size))));
 }
 return writes;
}
export async function reviewerDocument(env,db,issuer,uid){
 const {results}=await db.prepare(`SELECT mime,iv,ciphertext,revision FROM hb_license_chunks WHERE issuer=?1 AND user_id=?2
  AND revision=(SELECT MAX(revision) FROM hb_license_chunks WHERE issuer=?1 AND user_id=?2) ORDER BY part`).bind(issuer,uid).all();
 if(!results.length)reject(404,'No uploaded license is available for this application.');
 const {iv,revision,mime}=results[0],parts=results.map(r=>un64(r.ciphertext));
 const bytes=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;
 for(const part of parts){bytes.set(part,offset);offset+=part.length}
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv),additionalData:new TextEncoder().encode(JSON.stringify([issuer,uid,revision,mime]))},await secretKey(env,'license'),bytes);
 const ext={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'}[mime];
 return new Response(plain,{headers:{'Content-Type':mime,'Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="professional-license.'+ext+'"','Content-Security-Policy':"sandbox; default-src 'none'",'X-Content-Type-Options':'nosniff'}});
}
