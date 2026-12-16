import {accountRequest} from './account-client.js';

const key='hb-response-language';
let language='en';
try{if(localStorage.getItem(key)==='hi')language='hi'}catch{}
const answers=new WeakMap();
const cache=new Map();
let revision=0;
globalThis.document?.addEventListener('healthbrowse-session-cleared',()=>{cache.clear();revision++});

export function languagePicker(){
  const label=document.createElement('label');
  label.className='hb-language';
  const select=document.createElement('select');
  select.add(new Option('English','en'));
  select.add(new Option('हिन्दी (Hindi)','hi'));
  select.value=language;
  select.onchange=()=>{
    language=select.value;
    revision++;
    try{localStorage.setItem(key,language)}catch{}
    for(const picker of document.querySelectorAll('.hb-language select'))picker.value=language;
    for(const root of document.querySelectorAll('[data-localize-answer]'))void refresh(root);
  };
  label.append('Answer language',select);
  return label;
}

// Bind only rendered prose. Keep source links, English evidence, and chat state intact.
export function localizeAnswer(root,privateMode=false){
  const nodes=root.querySelectorAll('.answer-text,.diagnosis-lead,.care-next-step,.coverage-gap,.treatment-notice,.query-interpretation,.symptom-follow-up li,.clinical-coverage-note');
  if(!nodes.length)return;
  const notice=document.createElement('small');
  notice.className='hb-translation';
  notice.lang='hi';
  notice.setAttribute('role','status');
  root.dataset.localizeAnswer='';
  answers.set(root,{nodes,privateMode,notice,parts:[]});
  queueMicrotask(()=>{if(root.isConnected)void refresh(root)});
}

async function refresh(root){
  const state=answers.get(root);
  if(!state)return;
  const {notice,parts,nodes,privateMode}=state;
  if(language==='en'){
    notice.remove();
    for(const part of parts)part.hindi.replaceWith(...part.original);
    parts.length=0;
    return;
  }
  root.prepend(notice);
  if(privateMode||root.querySelector('.document-citation')){
    notice.textContent='निजी बातचीत और दस्तावेज़ों के लिए उत्तर अंग्रेज़ी में उपलब्ध है।';
    return;
  }
  const id=revision;
  const current=()=>root.isConnected&&id===revision;
  notice.textContent='हिन्दी अनुवाद तैयार हो रहा है…';
  const rows=Array.from(nodes,node=>{
    const original=Array.from(node.childNodes).filter(n=>n.nodeType===3||n.nodeName==='MARK');
    return {original,text:original.map(n=>n.textContent).join('').trim()};
  }).filter(row=>row.text);
  let failed=false;
  for(let i=0;i<rows.length;i+=4){
    const batch=rows.slice(i,i+4);
    const texts=[...new Set(batch.map(row=>row.text).filter(t=>!cache.has(t)&&t.length<=1200))];
    if(texts.length){
      try{
        const {translations}=await accountRequest('/api/me/translate',{method:'POST',body:{texts},signal:AbortSignal.timeout(15000)});
        if(!current())return;
        texts.forEach((text,j)=>{
          if(!translations?.[j])return;
          if(cache.size>=100)cache.delete(cache.keys().next().value);
          cache.set(text,translations[j]);
        });
      }catch{if(!current())return}
    }
    for(const {text,original} of batch){
      if(!cache.has(text)){failed=true;continue}
      const hindi=document.createElement('span');
      hindi.lang='hi';
      hindi.className='hb-hindi';
      hindi.textContent=cache.get(text);
      original[0].before(hindi);
      for(const child of original)child.remove();
      parts.push({hindi,original});
    }
  }
  notice.textContent=(failed?'कुछ अंशों का अनुवाद उपलब्ध नहीं है। ':'')+
    'मशीनी अनुवाद में त्रुटियाँ हो सकती हैं। मूल उत्तर देखने के लिए English चुनें।';
}
