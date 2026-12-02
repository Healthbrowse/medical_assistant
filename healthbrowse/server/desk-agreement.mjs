import {researchAgreementVersion as version} from '../dist/agreement-version.js';
import {resolveAuthConfig} from './auth-config.mjs';

export async function deskAgreement(request,env,user,readBody){
 const db=env.DB?.withSession?.('first-primary')??env.DB;
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 if(!db)return reply({error:'Cannot check the research agreement.'},503);
 const owner=[resolveAuthConfig(env).url,user.id,version];
 if(request.method==='POST'){
  const body=await readBody(request);
  if(body.version!==version||body.accepted!==true)return reply({error:'Review the current agreement.'},409);
 }else if(request.method!=='GET')return reply({error:'Unsupported agreement action.'},405);
 if(request.method==='POST'||user.user_metadata?.research_agreement===version){
  // For a legacy acceptance this is its migration timestamp. Retries preserve it.
  await db.prepare('INSERT INTO hb_desk_agreements(issuer,user_id,version,accepted_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING')
   .bind(...owner,new Date().toISOString()).run();
 }
 const row=await db.prepare('SELECT accepted_at AS acceptedAt FROM hb_desk_agreements WHERE issuer=? AND user_id=? AND version=?').bind(...owner).first();
 return reply({version,accepted:Boolean(row),acceptedAt:row?.acceptedAt??null});
}
