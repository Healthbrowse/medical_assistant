import {sensitive} from '../dist/advisory.js';

function numbers(text){
  return (text.replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406))
    .match(/[<>≤≥±+-]?\s*\d+(?:[.,]\d+)*%?/g)||[]).map(n=>n.replace(/\s/g,'')).join('|');
}

export async function translateAnswer(ai,body){
  const texts=body?.texts;
  if(!Array.isArray(texts)||!texts.length||texts.length>4||
     texts.some(t=>typeof t!=='string'||!t.trim()||t.length>1200||sensitive(t))){
    return {status:422,body:{error:'Unsupported translation input.'}};
  }
  if(!ai?.run)return {status:503,body:{error:'Translation unavailable.'}};
  const translations=await Promise.all(texts.map(async text=>{
    try{
      const result=await ai.run('@cf/meta/m2m100-1.2b',{text,source_lang:'english',target_lang:'hindi'});
      const hindi=result?.translated_text?.trim();
      if(!hindi||!/[ऀ-ॿ]/u.test(hindi)||numbers(text)!==numbers(hindi)||sensitive(hindi))return null;
      return hindi;
    }catch{return null}
  }));
  return {status:200,body:{translations}};
}
