const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9 -]/g,' ').replace(/\s+/g,' ').trim();
const contains=(text,phrase)=>(' '+normalize(text)+' ').includes(' '+normalize(phrase)+' ');
// A deliberately bounded first-pass formulary. Never derive a drug name from
// arbitrary patient prose, and never send dose, demographics or a transcript.
export const drugs=['metformin','atorvastatin','simvastatin','rosuvastatin','amlodipine',
 'lisinopril','losartan','telmisartan','enalapril','hydrochlorothiazide','ibuprofen',
 'acetaminophen','paracetamol','naproxen','aspirin','cetirizine','loratadine',
 'fexofenadine','diphenhydramine','omeprazole','pantoprazole','famotidine',
 'amoxicillin','azithromycin','doxycycline','cephalexin','levothyroxine',
 'sertraline','fluoxetine','escitalopram','prednisone','prednisolone',
 'albuterol','salbutamol','montelukast','permethrin','ivermectin','fluconazole',
 'clotrimazole','insulin glargine','semaglutide','warfarin','apixaban','clopidogrel',
 'colchicine','indomethacin','rivaroxaban','dabigatran','edoxaban','celecoxib','diclofenac'];
export const drugAliases={paracetamol:'acetaminophen',salbutamol:'albuterol'};
// Extract only fixed public concepts from the entire question, never the
// narrative, measurements or arbitrary tokens. This is retrieval routing,
// not a drug recommendation or a clinical interaction engine.
const indications=['gout','rheumatoid arthritis','osteoarthritis','arthritis','migraine','hypertension','diabetes','asthma','infection','pain'];
const riskConcepts=[
 ['renal impairment',/\b(?:ckd|egfr|kidney disease|renal (?:failure|impairment|insufficiency)|kidney failure)\b/i],
 ['heart failure',/\b(?:hfref|hfpef|heart failure)\b/i],
 ['bleeding risk',/\b(?:anticoagulan\w*|apixaban|warfarin|rivaroxaban|dabigatran|edoxaban|clopidogrel|bleeding)\b/i],
 ['hepatic impairment',/\b(?:cirrhosis|liver disease|hepatic (?:failure|impairment))\b/i]
];
export function clinicalMedicationPlan(question){
 const q=normalize(question);
 // The compared drugs must be explicitly paired, not simply listed in a
 // medication history. All search terms come from the fixed vocabulary.
 const names=drugs.slice().sort((a,b)=>b.length-a.length).join('|');
 const pair=[...q.matchAll(new RegExp('\\b('+names+')\\s+(?:or|versus|vs|compared to|compared with)\\s+('+names+')\\b','g'))].at(-1);
 if(!pair||pair[1]===pair[2])return null;
 const comparators=[pair[1],pair[2]].map(d=>drugAliases[d]||d);
 if(new Set(comparators).size!==2)return null;
 const indication=indications.find(d=>contains(q,d));
 const risks=riskConcepts.filter(([,pattern])=>pattern.test(q)).map(([risk])=>risk);
 const anticoagulant=['apixaban','warfarin','rivaroxaban','dabigatran','edoxaban','clopidogrel'].find(d=>contains(q,d)&&!comparators.includes(d));
 const clinicalSubject=indication?indication+' '+(risks.includes('renal impairment')?'chronic kidney disease':risks[0]||'treatment'):comparators[0]+' '+comparators[1]+' safety';
 const queries=[clinicalSubject,...comparators.map((drug,i)=>drug+' '+(risks[i]||risks[0]||indication||'safety'))];
 return {queries:[...new Set(queries)],drugs:[...comparators,...(anticoagulant?[anticoagulant]:[])],comparators,subject:indication||comparators.join(' and ')};
}

// Display label only; the original question still enters clinical synthesis.
export function clinicalMedicationTitle(plan){
 const comparison=plan.comparators.join(' vs. ');
 const label=plan.subject===plan.comparators.join(' and ')?comparison:plan.subject+': '+comparison;
 return label.charAt(0).toUpperCase()+label.slice(1);
}
