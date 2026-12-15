import {drugs,drugAliases} from '../dist/clinical-medication-plan.js';
export {clinicalMedicationPlan} from '../dist/clinical-medication-plan.js';
// Bounded public-health retrieval, shared by the Browser and Buddy.
// Inputs are the server's public literature packet, never a user's raw narrative.
export const adaptiveEnabled=env=>env.ADAPTIVE_MEDICAL_RETRIEVAL==='on';
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9 -]/g,' ').replace(/\s+/g,' ').trim();
const contains=(text,phrase)=>(' '+normalize(text)+' ').includes(' '+normalize(phrase)+' ');
const aliases=[
 ['heart attack','myocardial infarction'],['high blood pressure','hypertension'],
 ['acid reflux','gastroesophageal reflux'],['hay fever','allergic rhinitis'],
 ['ringworm','tinea'],['itching','pruritus'],['kidney stones','renal calculi'],
 ['type 2 diabetes','type 2 diabetes mellitus'],['high cholesterol','hyperlipidemia'],
 ['sleep','healthy sleep'],['stress','stress management']
];
export function publicSearchPlan(args,eligible){
 if(!args||!eligible(args.terms))return {queries:[],drug:null};
 const terms=normalize(args.terms),subject=normalize(args.subject);
 // An old active Browser topic must not replace a new explicit Buddy subject.
 const subjectMatches=subject&&contains(terms,subject)&&eligible(subject);
 const queries=[terms];
 if(subjectMatches&&subject!==terms)queries.push(subject);
 else {
  const pair=aliases.find(([a,b])=>contains(terms,a)||contains(terms,b));
  if(pair)queries.push(contains(terms,pair[0])?pair[1]:pair[0]);
 }
 // For compound questions use both disease and a safe independent lifestyle
 // query. It is NOT evidence that nutrition treats the named disease.
 const intents=args.intents||[];
 if(intents.includes('nutrition')&&queries.length<3){
  const specific=['vitamin d','vitamin b12','iron','calcium','vegetarian diet','vegan diet','protein','hydration'].find(x=>contains(terms,x));
  queries.push(specific||'nutrition');
 }else if(intents.includes('wellness')&&queries.length<3){
  const specific=['sleep','stress','exercise','physical activity','healthy living'].find(x=>contains(terms,x));
  if(specific)queries.push(specific==='exercise'?'physical activity':specific);
 }
 const matched=drugs.filter(d=>contains(terms,d));
 return {queries:[...new Set(queries)].filter(eligible).slice(0,3),
  drug:matched.length===1?(drugAliases[matched[0]]||matched[0]):null};
}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function selectLabel(data,drug){
 if(!Array.isArray(data?.data)||!drug)return null;
 return data.data.find(row=>uuid.test(row?.setid||'')&&contains(row.title,drug)&&
  !/\b(?:animal|veterinary|bulk ingredient|homeopathic)\b/i.test(row.title||''))||null;
}
// Keep only explicitly identified human-label safety/indication sections.
// Do not import dosage tables, unrelated drug names, or whole XML documents.
const labelSections=new Map([
 ['34067-9','Indications and usage'],['34071-1','Warnings'],
 ['34070-3','Contraindications'],['34084-4','Adverse reactions'],
 ['34073-7','Drug interactions'],['43685-7','Warnings and precautions'],
 ['34066-1','Boxed warning']
]);
export function parseLabel(xml,label,drug,{plainText,sourcePassages,now=new Date().toISOString(),clinicalComparison=false}){
 if(typeof xml!=='string'||xml.length>1200000||/<!DOCTYPE|<!ENTITY/i.test(xml)||!uuid.test(label?.setid||''))return [];
 const root=xml.match(/<setId\b[^>]*\broot="([^"]+)"/i)?.[1];
 const header=xml.slice(0,xml.search(/<component\b/i)>0?xml.search(/<component\b/i):5000);
 const title=plainText(header.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');
 if(!root||root.toLowerCase()!==label.setid.toLowerCase()||!contains(title,drug)||
  !/<code\b[^>]*\bcode="(?:34391-3|34390-5)"/i.test(header))return [];
 const rows=[];
 for(const m of xml.matchAll(/<section\b[^>]*>([\s\S]*?)(?=<section\b|<\/section>)/gi)){
  const section=m[1],head=section.split(/<text\b/i)[0];
  // Check the section's own first code, not any nested code.
  const code=head.match(/<code\b[^>]*\bcode="([^"]+)"/i)?.[1];
  const sectionTitle=plainText(head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');
  const heading=labelSections.get(code)||(clinicalComparison&&(/^(?:[\d.]+\s+)?(?:renal impairment|hepatic impairment|use in specific populations)$/i.test(sectionTitle))?sectionTitle:null);
  if(!heading)continue;
  const body=section.match(/<text\b[^>]*>([\s\S]*?)<\/text>/i)?.[1];
  if(!body)continue;
  const paragraphs=[...body.matchAll(/<paragraph\b[^>]*>([\s\S]*?)<\/paragraph>/gi)].map(p=>plainText(p[1]));
  const eligible=paragraphs.filter(p=>p.length>=35&&p.length<=1800);
  if(clinicalComparison)eligible.sort((a,b)=>labelRiskScore(b)-labelRiskScore(a));
  for(const text of eligible.slice(0,clinicalComparison?6:3)){
   rows.push(...sourcePassages(text,{title:label.title+' · DailyMed (US drug label)',
    url:'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid='+label.setid,
    date:(label.published_date||'Label date unavailable')+'; retrieved '+now,
    heading,focus:drug,sourceType:'US product-specific drug label; not an individualized prescription',
    sourceIdentifier:'DailyMed:'+label.setid,version:String(label.spl_version||''),live:true,retrievedAt:now},{verifiedText:true}));
  }
 }
 if(clinicalComparison)rows.sort((a,b)=>labelRiskScore(b.text)-labelRiskScore(a.text));
 return rows.slice(0,40);
}
function labelRiskScore(text){
 return ['renal','kidney','heart failure','anticoagulan','bleeding','hemorrhag','adjust','impairment','p-gp','cyp3a4','diuretic'].reduce((n,w)=>n+Number(String(text).toLowerCase().includes(w)),0);
}
function bounded(task,signal,fallback){
 if(signal.aborted)return Promise.resolve(fallback);
 return new Promise(resolve=>{
  const finish=value=>{signal.removeEventListener('abort',cancel);resolve(value);};
  const cancel=()=>finish(fallback);
  signal.addEventListener('abort',cancel,{once:true});
  Promise.resolve().then(task).then(finish,()=>finish(fallback));
 });
}
// Independent source groups finish within a shared deadline. A failed source
// cannot discard another provider's already-completed result.
export async function adaptiveSources({plan,signal,request,parseMedline,plainText,sourcePassages,now}){
 const results=[];
 const timeout=AbortSignal.timeout(plan.clinicalBrowser?7500:4500),deadline=signal?AbortSignal.any([signal,timeout]):timeout;
 const group=async(name,task)=>{
  const missing={name,status:'unavailable',sources:[]};
  const value=await bounded(async()=>{
   try{const sources=await task(deadline);return {name,status:sources.length?'available':'no_matches',sources};}
   catch{return missing;}
  },deadline,missing);
  results.push(value);
 };
 const tasks=plan.queries.map(terms=>group('MedlinePlus',async abort=>{
  const url=new URL('https://wsearch.nlm.nih.gov/ws/query');
  url.search=new URLSearchParams({db:'healthTopics',term:terms,retmax:'4',rettype:'brief',tool:'HealthBrowse'}).toString();
  return parseMedline(await request('MedlinePlus',url.href,'application/xml',abort),terms,now);
 }));
 for(const drug of (plan.drugs||[plan.drug]).filter(Boolean).slice(0,3))tasks.push(group('DailyMed',async abort=>{
  const url=new URL('https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json');
  url.search=new URLSearchParams({drug_name:drug,pagesize:'5',name_type:'generic'}).toString();
  const label=selectLabel(JSON.parse(await request('DailyMed',url.href,'application/json',abort)),drug);
  if(!label)return [];
  const xml=await request('DailyMed','https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/'+label.setid+'.xml','application/xml',abort,1200000);
  return parseLabel(xml,label,drug,{plainText,sourcePassages,now,clinicalComparison:!!plan.drugs});
 }));
 await Promise.all(tasks);
 const groups=new Map();
 for(const {name,status,sources} of results){
  const old=groups.get(name)||{name,status:'no_matches',sources:[]};
  old.sources.push(...sources);
  old.status=old.sources.length?'available':status==='unavailable'||old.status==='unavailable'?'unavailable':'no_matches';
  groups.set(name,old);
 }
 return {sources:[...groups.values()].flatMap(g=>g.sources),
  providers:[...groups.values()].map(({name,status})=>({name,status}))};
}

// BM25 is lexical ranking, not diagnostic probability or a vector embedding.
// Fuse it with the existing retrieval order; the reviewer still verifies claims.
const stop=new Set('the a an is are of and or for from with to in on i my what how can do does during should have about please tell me'.split(' '));
const tokens=value=>normalize(value).split(/[\s-]+/).filter(w=>w.length>1&&!stop.has(w)).map(w=>w.length>4?w.replace(/ies$/,'y').replace(/s$/,''):w);
export function adaptiveRanks(question,sources){
 const query=[...new Set(tokens(question))];
 if(!query.length||!sources.length)return new Map(sources.map((s,i)=>[s.id,1/(60+i+1)]));
 const docs=sources.map(s=>{
  const words=tokens((s.title||'')+' '+(s.heading||'')+' '+(s.text||''));
  const tf=new Map();for(const w of words)tf.set(w,(tf.get(w)||0)+1);
  return {s,tf,len:words.length};
 });
 const avg=docs.reduce((sum,d)=>sum+d.len,0)/docs.length||1;
 const df=new Map(query.map(w=>[w,docs.filter(d=>d.tf.has(w)).length]));
 const scores=docs.map((d,i)=>({id:d.s.id,i,score:query.reduce((sum,w)=>{
  const freq=d.tf.get(w)||0;if(!freq)return sum;
  const idf=Math.log(1+(docs.length-df.get(w)+0.5)/(df.get(w)+0.5));
  return sum+idf*freq*2.2/(freq+1.2*(0.25+0.75*d.len/avg));
 },0)})).sort((a,b)=>b.score-a.score||a.i-b.i);
 return new Map(scores.map((d,i)=>[d.id,1/(60+d.i+1)+(d.score>0?2/(60+i+1):0)]));
}

