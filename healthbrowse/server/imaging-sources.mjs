import {readLimited} from './private-research.mjs';
// Worker-owned public queries. No request input, private measurements or headers enter these calls.
const openi='https://openi.nlm.nih.gov/api/search?query=spleen&coll=mpx&m=1&n=3';
const idc='https://api.imaging.datacommons.cancer.gov/v3/collections/pancreas_ct';
let cached;
async function catalog(name,url,select){
 try{
  const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(4500),headers:{accept:'application/json'}});
  if(!res.ok)throw Error();
  const data=JSON.parse(new TextDecoder().decode(await readLimited(res.body,200000)));
  return {name,available:true,items:select(data)};
 }catch{return {name,available:false,items:[]}}
}
export async function imagingSources(){
 if(cached?.until>Date.now())return cached.items;
 const items=await Promise.all([
  catalog('Open-i / MedPix',openi,data=>{
   if(!Array.isArray(data.list))throw Error();
   return data.list.slice(0,3).filter(r=>typeof r.uid==='string'&&/^[\w.-]{1,150}$/.test(r.uid)).map(r=>({
    title:typeof r.title==='string'?r.title.slice(0,160):'Public spleen teaching image',
    url:'https://openi.nlm.nih.gov/detailedresult?img='+encodeURIComponent(r.uid)}));
  }),
  catalog('NCI Imaging Data Commons',idc,data=>{
   if(data.collection_id!=='pancreas_ct')throw Error();
   return [{title:'Pancreas-CT · public abdominal CT research collection',url:idc}];
  })
 ]);
 cached={items,until:Date.now()+(items.every(x=>x.available)?300000:15000)};
 return items;
}
