import {intents,tones} from '../dist/advisory.js';
const actions=['lookup','blocked','sheet','score','checked'];
export const hourIST=ms=>new Date(ms+19800000).toISOString().slice(0,13);
export function project(event){
 const {intent,tone,clinical,action,ms,guideline}=event;
 if(Object.keys(event).length!==6||!intents.includes(intent)||!tones.includes(tone)||!actions.includes(action)||
    typeof clinical!=='boolean'||typeof guideline!=='boolean'||!Number.isInteger(ms)||ms<0||ms>180000)return null;
 return [intents.indexOf(intent),tones.indexOf(tone),actions.indexOf(action),+clinical,
  action==='lookup'?ms:0,Number(action==='lookup'&&clinical&&guideline)];
}
export async function record(db,values,now=Date.now()){
 const write=db.prepare(`INSERT INTO hb_advisory_hour
 (hour_ist,intent,tone,action,clinical,elapsed_ms,guideline_requests) VALUES (?,?,?,?,?,?,?)
 ON CONFLICT(hour_ist,intent,tone,action,clinical) DO UPDATE SET
 total=total+1,elapsed_ms=elapsed_ms+excluded.elapsed_ms,
 guideline_requests=guideline_requests+excluded.guideline_requests`).bind(hourIST(now),...values);
 await db.batch([write,db.prepare('DELETE FROM hb_advisory_hour WHERE hour_ist < ?').bind(hourIST(now-30*86400000))]);
}
export function summarize(rows){
 let lookups=0,blocked=0,sheets=0,checks=0,elapsed=0,ward=0,scores=0,completed=0;
 const trends={};
 for(const r of rows){
  const n=r.total;
  if(r.action===4){completed+=n;continue}
  if(r.action===2){sheets+=n;continue}
  if(r.action===3){scores+=n;continue}
  if(r.action===1)blocked+=n;
  else{
   lookups+=n;checks+=r.guideline_requests;
   if(r.clinical&&r.intent===0){elapsed+=r.elapsed_ms;ward+=n}
  }
  const hour=Number(r.hour_ist.slice(-2));
  const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(r.hour_ist.slice(0,10)).getUTCDay()];
  for(const key of [intents[r.intent],tones[r.tone],day,hour<6?'Night duty':hour<10?'Morning rounds':hour<17?'OPD':hour<22?'Evening':'Night duty'])
   trends[key]=(trends[key]||0)+n;
 }
 return {lookups,blocked,sheets,checks,scores,completed,ward,meanMs:ward?Math.round(elapsed/ward):null,
  screenPass:lookups+blocked?Math.round(1000*lookups/(lookups+blocked))/10:null,
  trends:Object.fromEntries(Object.entries(trends).filter(([,n])=>n>=5))};
}
export async function dashboard(db){
 const {results}=await db.prepare('SELECT * FROM hb_advisory_hour WHERE hour_ist >= ?').bind(hourIST(Date.now()-30*86400000)).all();
 return summarize(results);
}
