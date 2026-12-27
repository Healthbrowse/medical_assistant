import {accountRequest,publicConfig} from './account-client.js';
import {sensitive} from './advisory.js';
import {validHindi} from './translation-check.js';

// Only spans registered by the answer renderer are eligible. Never collect page text.
const originals=new WeakMap();
const hindi=()=>document.documentElement.lang==='hi';
const queue=new Map();
let active=0;
let session=new AbortController();
const localOptions={sourceLanguage:'en',targetLanguage:'hi'};
async function localTranslation(text,signal){
  const api=globalThis.Translator;
  if(!api||await api.availability(localOptions)!=='available')return null;
  const translator=await api.create({...localOptions,signal});
  try{return await translator.translate(text,{signal})}
  finally{translator.destroy()}
}
function split(text){
  const chunks=[];
  while(text.length>1200){
    const end=Math.max(...['. ','? ','! ','\n'].map(mark=>text.lastIndexOf(mark,1198)));
    if(end<1)return [];
    chunks.push(text.slice(0,end+1));
    text=text.slice(end+1).trimStart();
  }
  return [...chunks,text];
}
async function run(entries,signal){
  const texts=entries.map(([key,job])=>job.text);
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
  try{
    if(entries[0][1].local){
      return await Promise.all(texts.map(text=>localTranslation(text,timeout).catch(()=>null)));
    }
    const data=await accountRequest('/api/me/translate',{method:'POST',body:{texts},signal:timeout});
    return data.translations;
  }catch{return []}
}
function pump(){
  while(active<2&&queue.size){
    const entries=[];
    for(const [key,job] of queue){
      if(entries.length&&entries[0][1].local!==job.local)continue;
      queue.delete(key);
      if(job.targets.some(el=>el.isConnected))entries.push([key,job]);
      else job.resolve(null);
      if(entries.length===4)break;
    }
    if(!entries.length)continue;
    active++;
    run(entries,session.signal).then(values=>{
      entries.forEach(([,job],i)=>job.resolve(validHindi(job.text,values?.[i])?values[i]:null));
    }).finally(()=>{active--;pump()});
  }
}
function request(text,local,el){
  const key=JSON.stringify([local,text]);
  if(!queue.has(key)){
    let resolve;
    const promise=new Promise(done=>{resolve=done});
    queue.set(key,{text,local,promise,resolve,targets:[]});
    queueMicrotask(pump);
  }
  const job=queue.get(key);
  job.targets.push(el);
  return job.promise;
}
async function refresh(el){
  const state=originals.get(el);
  if(!state)return;
  const {text,nodes,localOnly}=state;
  const signal=session.signal;
  if(!hindi()){el.replaceChildren(...nodes);el.removeAttribute('lang');el.removeAttribute('title');return}
  const label=window.hbLabel?.(text);
  if(label&&label!==text){el.textContent=label;el.lang='hi';return}
  if(!/[a-z]{2}/i.test(text)||/[ऀ-ॿ]/u.test(text))return;
  const local=localOnly||publicConfig?.hospitalPilot===true||sensitive(text);
  const parts=split(text);
  // Keep the source available immediately, including during a provider outage.
  el.replaceChildren(...nodes);
  const status=document.createElement('small');
  status.lang='hi';
  status.textContent=' (हिन्दी अनुवाद जारी है…)';
  el.append(status);
  const result=await Promise.all(parts.map(part=>request(part,local,el)));
  if(signal.aborted||!el.isConnected||!hindi()||!status.isConnected)return;
  if(!result.length||result.some(value=>!value)){
    status.textContent=' (हिन्दी अनुवाद उपलब्ध नहीं है। मूल पाठ दिखाया गया है।)';
    return;
  }
  el.lang='hi';
  el.textContent=result.join(' ');
  el.title='मशीन से अनुवादित';
}
export function answerCopy(element,localOnly=false){
  if(typeof window==='undefined'||!element.ownerDocument||!element.childNodes?.length||!element.textContent.trim())return element;
  const span=document.createElement('span');
  span.setAttribute('translate','no');
  span.className='hb-answer-copy';
  const nodes=Array.from(element.childNodes);
  originals.set(span,{nodes,text:element.textContent,localOnly});
  span.append(...nodes);
  element.append(span);
  if(hindi())queueMicrotask(()=>{if(span.isConnected)refresh(span)});
  return element;
}
function reset(){
  session.abort();
  session=new AbortController();
  for(const job of queue.values())job.resolve(null);
  queue.clear();
}
if(typeof window!=='undefined'&&window.addEventListener&&globalThis.document?.addEventListener){
  window.addEventListener('healthbrowse-language-change',()=>{
    reset();
    for(const span of document.querySelectorAll('.hb-answer-copy'))refresh(span);
  });
  document.addEventListener('healthbrowse-session-cleared',reset);
}