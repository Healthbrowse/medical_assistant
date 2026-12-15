// Shared, synchronous policy. No identifiers, model calls or storage in classification.
export const intents=['resident_ward_lookup','student_exam_prep','patient_procedure_explainer','general_disease_info','emergency_red_flag'];
export const tones=['anxious_patient','rushed_resident','curious_student','frustrated','neutral'];
export function classify(q,clinical,emergency=false){
 const exam=/\b(viva|exam|mbbs|pg prep|case presentation|teach me|osce)\b/i.test(q);
 const procedure=/doctor recommended|\b(cag|ercp|biopsy|procedure|surgery|mri with contrast)\b/i.test(q);
 const urgent=emergency||/\b(can.t breathe|unconscious|severe chest pain now)\b/i.test(q);
 const intent=intents[urgent?4:exam?1:clinical?0:procedure?2:3];
 const tone=tones[/fed up|frustrat|useless|annoyed|angry/i.test(q)?3:/scared|anxious|afraid|worried|panic/i.test(q)?0:clinical&&/quick|stat\b|asap|rounds|urgent/i.test(q)?1:exam?2:4];
 return {intent,tone};
}

// Reject the whole affected input. Removing a name and silently changing the clinical
// meaning (e.g. a dose mistaken for a bed number) is unsafe.
export function sensitive(value,depth=0){
 if(depth>12)return true;
 if(value&&typeof value==='object')return Object.values(value).some(v=>sensitive(v,depth+1));
 if(typeof value!=='string'&&typeof value!=='number')return false;
 const s=String(value).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/[०-९]/g,d=>String(d.charCodeAt(0)-2406));
 return /\b(?:u[.\s_-]*h[.\s_-]*i[.\s_-]*d|mrn|dob\b|patient\s*(?:id|name)|medical record (?:number|no)|name\s*(?:is|[:=])|my name is|called me at|phone\s*(?:number|no|[:=])|bed\s*(?:number|no\.?|#|id|[:=-]|[a-z]?\d)|(?:mr|ms|mrs|smt|shri)\.?\s+\p{L})|[\w.+-]+@[\w.-]+\.\w+|(?:\d[\s().+-]*){10}|(?:नाम|बेड)\s*[:=]/iu.test(s)
 || /\b(?:Patient|Pt|patient|pt|I am|I'm|This is)\s*[:,-]?\s+[A-Z][a-z]+\s+[A-Z][a-z]+\b|^[A-Z][a-z]+ [A-Z][a-z]+[, ]+\s*\d{1,3}\b/.test(s);
}
export const privacyNotice='Please remove names, record IDs, bed numbers and contact details, then try again with only the medical question.';
const glossary={
 'ejection fraction':'the share of blood a heart chamber pumps out with each beat',
 biopsy:'taking a small sample to examine',stent:'a small tube that helps keep a passage open',
 hypertension:'high blood pressure',renal:'related to the kidneys',intravenous:'through a vein',
 anaesthesia:'medicine to prevent pain during a procedure',anesthesia:'medicine to prevent pain during a procedure',
 benign:'not cancerous',malignant:'cancerous',dyspnea:'shortness of breath',oedema:'swelling from fluid',
 angiography:'a scan showing blood vessels',MRI:'a scan using magnets and radio waves',
 contrast:'in imaging, a substance that makes details easier to see',ERCP:'a camera and X-ray procedure for bile or pancreatic ducts'
};
const terms=new RegExp('\\b('+Object.keys(glossary).join('|')+')\\b','gi');
export function gloss(text){
 const seen=new Set();
 return text.replace(terms,term=>{
  const key=term.toLowerCase();
  if(seen.has(key))return term;
  seen.add(key);
  return term+' ('+(glossary[key]||glossary[term.toUpperCase()])+')';
 });
}
export function preference(source,clinical){
 const text=String(source.text||source.summary||source.abstract||source.title||'').slice(0,1500);
 let host='';try{host=new URL(source.url).hostname}catch{}
 if(clinical){
  if(/(^|\.)(icmr\.gov\.in|icmr\.nic\.in|aiims\.edu|aiims\.gov\.in)$/.test(host))return 4;
  return /(^|\.)(acc\.org|heart\.org|ahajournals\.org|idsociety\.org)$/.test(host)?3:/guideline|protocol/i.test(source.sourceType+' '+source.title)?2:0;
 }
 const words=text.match(/[a-z]+/gi)||[];
 const easy=words.length>=8&&words.length/(text.split(/[.!?]+/).filter(s=>s.trim()).length||1)<=18&&words.filter(w=>w.length>9).length/words.length<.16;
 return Number(easy)+Number(/what to expect|how to prepare|in simple terms|questions to ask/i.test(text))+2*Number(source.sourceType==='patient-education'||/(^|\.)medlineplus\.gov$/.test(host));
}
export const guidelineQuery=q=>/\b(guidelines?|protocols?|icmr|aiims|idsa|aha|acc)\b/i.test(q);
