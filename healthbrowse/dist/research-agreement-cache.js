import {researchAgreementVersion} from './agreement-version.js';

// This is a receipt for a server-confirmed acknowledgement, not an access grant.
// Private APIs continue to verify the agreement and account access on the server.
export function createResearchAgreementCache({issuer,userId,persistent,tab,version=researchAgreementVersion}) {
 let key=null;
 try {
  const url=new URL(issuer);
  if(typeof userId==='string'&&userId.length>0&&userId.length<=128&&
     ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&
     !url.search&&!url.hash&&url.pathname==='/')
   key='hb-desk-agreement:'+JSON.stringify([url.origin,userId,version]);
 }catch{}
 const stores=[...new Set([persistent,tab].filter(Boolean))];
 const valid=receipt=>receipt?.accepted===true&&receipt.version===version&&
  typeof receipt.acceptedAt==='string'&&Number.isFinite(Date.parse(receipt.acceptedAt));
 return {
  accepted(){
   if(!key)return false;
   for(const storage of stores)try{if(valid(JSON.parse(storage.getItem(key))))return true}catch{}
   return false;
  },
  remember(receipt){
   if(!key||!valid(receipt))return false;
   const value=JSON.stringify({accepted:true,version,acceptedAt:receipt.acceptedAt});
   for(const storage of stores)try{storage.setItem(key,value)}catch{}
   return true;
  }
 };
}
