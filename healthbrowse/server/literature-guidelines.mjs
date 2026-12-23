import {assessSafety,hasUnsafeInstructions} from '../dist/safety-policy.js';
import {assessBuddySafety,hasUnsafeBuddyOutput} from '../dist/buddy-policy.js';

const nationalGuidanceHosts=new Set(['www.cdc.gov','www.cancer.gov','www.nhlbi.nih.gov','www.niddk.nih.gov','www.who.int','www.nice.org.uk','www.icmr.gov.in']);
const academicHost='www.hopkinsmedicine.org';
const nutritionHost='www.nhs.uk';
const supplementHost='ods.od.nih.gov';
export const guidelineHosts=new Set([...nationalGuidanceHosts,'medlineplus.gov',academicHost,nutritionHost,supplementHost]);
// Use the clinical Health Library on this host. Other catalog links point
// to fellowship or course listings and are ineligible as clinical evidence.
const academicReferences=[
 {topic:'Pituitary gland',title:'Pituitary Gland',url:'https://www.hopkinsmedicine.org/health/conditions-and-diseases/the-pituitary-gland'},
 {topic:'Dengue',title:'Dengue Fever',url:'https://www.hopkinsmedicine.org/health/conditions-and-diseases/dengue-fever'}
];
// These are independently verified starting URLs, not copied medical advice.
// An unrelated condition must never receive a condition-specific reference.
const institutionalReferences=[
 {topic:'Scabies',title:'Treatment of Scabies',url:'https://www.cdc.gov/scabies/treatment/',facet:'treatment'},
 {topic:'Scabies',title:'Clinical Care of Scabies',url:'https://www.cdc.gov/scabies/hcp/clinical-care/',facet:'treatment'},
 {topic:'Scabies',title:'Preventing Scabies',url:'https://www.cdc.gov/scabies/prevention/',facet:'prevention'},
 {topic:'Nutrition',title:'Nutrition',url:'https://medlineplus.gov/nutrition.html',facet:'nutrition',general:true},
 {topic:'Healthy diet',title:'Healthy diet',url:'https://www.who.int/news-room/fact-sheets/detail/healthy-diet',facet:'nutrition',general:true},
 {topic:'Vegetarian diet',title:'The vegetarian diet',url:'https://www.nhs.uk/live-well/eat-well/how-to-eat-a-balanced-diet/the-vegetarian-diet/',facet:'nutrition',general:true},
 {topic:'Physical activity',title:'Physical activity',url:'https://www.who.int/news-room/fact-sheets/detail/physical-activity',facet:'wellness',general:true},
 {topic:'Healthy sleep',title:'Healthy Sleep',url:'https://medlineplus.gov/healthysleep.html',facet:'wellness'},
 {topic:'Stress',title:'Stress',url:'https://medlineplus.gov/stress.html',facet:'wellness'},
 {topic:'Vitamin D',title:'Vitamin D',url:'https://ods.od.nih.gov/factsheets/VitaminD-Consumer/',facet:'nutrition'},
 {topic:'Vitamin B12',title:'Vitamin B12',url:'https://ods.od.nih.gov/factsheets/VitaminB12-Consumer/',facet:'nutrition'},
 {topic:'Calcium',title:'Calcium',url:'https://ods.od.nih.gov/factsheets/Calcium-Consumer/',facet:'nutrition'}
];
const stop=new Set('the with and for about health clinical guidance guideline guidelines from treatment symptoms prevention tests diagnosis effects studies review national institute information screening basics centers control disease prevention cdc nih nci'.split(' '));
const norm=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const words=text=>norm(text).split(' ').filter(w=>w.length>1&&!stop.has(w));
const guidelineTitle=/\b(?:clinical (?:practice )?guid(?:eline|ance)|practice guideline|guidelines? (?:for|on)|recommendations? (?:for|on)|consensus statement|rapid recommendation)\b/i;
const clinicalSection=/\b(?:results?|findings?|outcomes?|efficacy|risks?|contraindications?|diagnosis|diagnostic|treatment|recommendations?|management|prevention|symptoms?|nutrition|diet|healthy eating|food groups?|physical activity|exercise|wellness|overview|summary|testing|monitoring|evidence|population)\b/i;
const boilerplate=/\b(?:skip to|site navigation|sign up|last reviewed|related pages|email updates|cookie settings|privacy policy|on this page|was this page helpful|copyright|share this page)\b/i;
const boundedCache=new WeakMap();

function assetIndex(assets){
 if(!assets||typeof assets!=='object')return {topics:[],grounded:[]};
 if(boundedCache.has(assets))return boundedCache.get(assets);
 const parse=(file,property)=>{try{const value=JSON.parse(assets['/'+file+'.json']?.text||'null')?.[property];return Array.isArray(value)?value:[]}catch{return []}};
 const index={topics:parse('medline-topics','topics'),grounded:parse('grounded-sources','passages')};
 boundedCache.set(assets,index);
 return index;
}

function approvedURL(value){
 try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.pathname==='/'||!guidelineHosts.has(url.hostname))return null;
  if(url.hostname===academicHost&&!url.pathname.startsWith('/health/conditions-and-diseases/'))return null;
  if(url.hostname===nutritionHost&&!url.pathname.startsWith('/live-well/eat-well/'))return null;
   if(url.hostname===supplementHost&&!/^\/factsheets\/[a-z0-9]+-(?:Consumer|HealthProfessional)\/$/i.test(url.pathname))return null;
  if(/\.(?:pdf|pptx?|zip|jpe?g|png)$/i.test(url.pathname))return null;
  url.hash='';
  return url.href;
 }catch{return null}
}
function nationalGuideline(url,title){
 return nationalGuidanceHosts.has(new URL(url).hostname)&&guidelineTitle.test(title);
}
function mentions(text,label){
 const needle=norm(label);
 return needle.length>=3 && words(needle).length && (' '+norm(text)+' ').includes(' '+needle+' ');
}
function sourceFacet(record){
 const description=(record.title||'')+' '+(record.category||'');
 if(record.facet)return record.facet;
 if(/\b(treatments?|therapies|therap[yies]|clinical care|medicines?|medications?)\b/i.test(description))return 'treatment';
 if(/\b(nutrition|diet(?:ary)?|foods?|healthy eating|vegetarian)\b/i.test(description))return 'nutrition';
 if(/\b(prevent(?:ion|ing)?|risk factors)\b/i.test(description))return 'prevention';
 if(/\b(symptoms?|signs)\b/i.test(description))return 'symptoms';
 return 'general';
}
function candidates(terms,assets,{subject='',intents=[],atlas}={}){
 const {topics,grounded}=assetIndex(assets),selected=new Map();
 const focus=String(subject||'').trim(),requested=new Set(intents);
 const query=new Set(words(terms+' '+focus));
 const relevant=title=>[...new Set(words(title))].filter(w=>query.has(w)).length;
 const subjectMatch=record=>[terms,focus].some(query=>query&&mentions(query,record.topic||record.focus));
 const facetMatch=record=>requested.has(sourceFacet(record))||
  requested.has('wellness')&&sourceFacet(record)==='nutrition';
 function add(record,score){
  const url=approvedURL(record.url);if(!url||!record.title)return;
  if(selected.get(url)?.infectious)return;
  const matched=facetMatch(record);
  const entry={...record,url,national:nationalGuideline(url,record.title),
   facet:sourceFacet(record),facetMatch:matched,score:score+relevant(record.title)+(matched?16:0)};
  if(!selected.has(url)||selected.get(url).score<entry.score)selected.set(url,entry);
 }
 if(atlas?.pages){
  for(const page of atlas.pages)add(page,10);
 }else if(atlas)add(atlas,10);
 for(const row of [...grounded,...academicReferences,...institutionalReferences]){
  if(row.general){
   if(!(requested.has('nutrition')||requested.has('wellness')))continue;
  }else if(!subjectMatch(row))continue;
  add(row,4);
 }
 for(const topic of topics){
  const labels=[topic.title,...(topic.aliases||[]),...(topic.mesh||[]).map(m=>m.label)]
   .filter(x=>mentions(terms,x)||(focus&&mentions(focus,x)));
  if(!labels.length)continue;
  const specificity=Math.max(...labels.map(x=>words(x).length));
  add({...topic,topic:topic.title},2+specificity);
  // referenceLinks preserves all approved publisher links. The old links
  // dictionary still serves the UI, but is no longer the sole retrieval index.
  const links=[...Object.values(topic.links||{}).flat(),...(topic.referenceLinks||[])];
  for(const link of links){
   if(!link?.url||!link.title)continue;
   if(!relevant(link.title)&&!labels.some(x=>mentions(link.title,x))&&!facetMatch(link))continue;
   add({...link,topic:topic.title},2+specificity);
  }
 }
 // First reserve topical intent coverage, not a collection of near-duplicate
 // overview pages. This is a relevance decision, not clinical evidence grading.
 return [...selected.values()].sort((a,b)=>Number(b.facetMatch)-Number(a.facetMatch)||
  Number(b.national)-Number(a.national)||b.score-a.score).slice(0,4);
}

function decode(text){
 const codes={ldquo:'“',rdquo:'”',rsquo:'’',lsquo:'‘',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',ge:'≥',le:'≤',times:'×',plusmn:'±',percnt:'%'};
 return String(text).replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi,(m,v)=>{
  if(v[0]!=='#')return codes[v.toLowerCase()]??m;
  const value=v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1));
  return value>0&&value<=0x10ffff?String.fromCodePoint(value):'';
 });
}
const plain=html=>decode(html.replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').replace(/\s+([.,;:)])/g,'$1').trim();
function attr(tag,name){
 const re=new RegExp('\\s'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))','i');
 const match=tag.match(re);
 return match?decode(match[1]??match[2]??match[3]):'';
}
export function verifiedPage(html,record,terms){
 if(typeof html!=='string'||!html||html.length>1200000)return null;
 const head=html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1]||'';
 const canonical=(head.match(/<link\b[^>]{0,1800}>/gi)||[]).find(tag=>attr(tag,'rel').toLowerCase().split(/\s+/).includes('canonical'));
 if(canonical){
  const canonicalURL=approvedURL(new URL(attr(canonical,'href'),record.url).href);
  if(!canonicalURL||canonicalURL.replace(/\/$/,'')!==record.url.replace(/\/$/,''))return null;
 }
 const clean=html.replace(/<(script|style|nav|aside|footer|form|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
 const region=clean.match(/<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2];
 if(!region)return null;
 const title=plain(region.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'');
 const actualTitle=new Set(words(title)),expected=[...new Set(words(record.title))];
 const matching=expected.filter(w=>actualTitle.has(w)).length;
 if(!title||title.length>350||(!mentions(title,record.topic||record.focus)&&(!expected.length||matching < Math.ceil(expected.length*0.65)))||/page not found|access denied|page unavailable|just a moment/i.test(title))return null;
 // Require the curated CDC heading and canonical URL. The COVID clinical
 // overview uses a generic heading, so also confirm the topic in its body.
 if(record.infectious&&(!canonical||!mentions(title,record.title)||
    !mentions(plain(region),record.topic==='Flu'&&record.title==='Influenza'?'Influenza':record.topic)))return null;
 const pdq=record.url.startsWith('https://www.cancer.gov/types/')&&record.url.endsWith('-pdq');
 const known=norm(record.topic||record.focus),termWords=new Set(words(terms)),findings=[];
 if(record.infectious&&record.topic==='Flu')termWords.add('influenza');
 // CDC symptom lists often use fragments. Keep the complete introductory
 // paragraph and its immediate flat list together or discard the entire list.
 let section=title;
 const body=record.infectious?region.replace(/<p\b[^>]*>((?:(?!<\/p>)[\s\S]){1,1400})<\/p>\s*<ul\b[^>]*>([\s\S]*?)<\/ul>/gi,
  (full,intro,items)=>{
   if(!/\b(?:symptoms?|warning signs?)\b/i.test(plain(intro))||!/:$/.test(plain(intro)))return full;
   const entries=[...items.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
   if(!entries.length||entries.length>12||items.replace(/<li\b[^>]*>[\s\S]*?<\/li>/gi,'').trim()||
      entries.some(([,entry])=>!plain(entry)||/<(?:ul|ol|li)\b/i.test(entry)))return '';
   return '<p>'+intro+' '+entries.map(([,entry])=>'• '+entry).join(' ')+'</p>';
  }):region;
 for(const match of body.matchAll(/<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)){
  const value=plain(match[2]);
  if(/^h[1-6]$/i.test(match[1])){section=value||title;continue}
  const passage=section+' '+value;
  if(record.infectious){
   if(match[1].toLowerCase()==='li'&&/^[a-z]/.test(value))continue;
   if(/\b(?:pediatric|paediatric|children|infants?)\b/i.test(section)&&!/\b(?:pa?ediatric|child\w*|infants?)\b/i.test(terms))continue;
   if(/\b(?:pregnan\w*|breastfeed\w*|lactation)\b/i.test(passage)&&!/\b(?:pregnan\w*|breastfeed\w*|lactation)\b/i.test(terms))continue;
   if(/\b(?:hotline|treatment tables?|911|9-1-1|either of the two regimens)\b/i.test(passage))continue;
   if(/^(?:these (?:findings|results|data)|this (?:study|table)|see (?:above|below))\b/i.test(value))continue;
   if(/^(?:references|sources|related pages|more information|for more information|resources)\b/i.test(section))continue;
   if(/\b(?:united states|u\.s\b|this page was|tables? below|table \d|click here)\b/i.test(value))continue;
   if(record.general&&/\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|tablets?|capsules?)\b/i.test(value))continue;
  }
  if(pdq&&(/^(?:references|bibliography)\b/i.test(section)||record.subtype&&!record.subtype.test(passage)))continue;
  // PDQ often appends numbered citations and evidence labels after punctuation.
  const symptomList=record.infectious&&/: • /.test(value)&&/\b(?:symptoms?|warning signs?)\b/i.test(value);
  const complete=symptomList|| (pdq?/[.!?](?:\[(?:[\d, –-]+| *Level of evidence [A-Z]\d? *)\])*$/.test(value):/[.!?]$/.test(value));
  if(value.length<35||value.length>(pdq?1600:1100)||boilerplate.test(value)||!complete||assessSafety(value).action!=='allow'||hasUnsafeInstructions(value)||hasUnsafeBuddyOutput(value)||assessBuddySafety(match[2]).action!=='allow'||assessBuddySafety(value).action!=='allow')continue;
  if(!(pdq&&record.subtype)&&!clinicalSection.test(section)&&!words(value).some(w=>termWords.has(w))&&!mentions(value,known))continue;
  const contentWords=words(section+' '+value);
  const keyPoint=record.infectious&&/^(?:key points|at a glance|overview|what it is|about|when to seek emergency help)$/i.test(section)?5:0;
  const intentBonus=record.infectious&&record.facet!=='general'&&sourceFacet({title:passage})===record.facet?8:0;
  const priority=record.infectious&&record.facet==='treatment'&&/^(?:priority groups|summary of|treatment options|treatment and recovery)/i.test(section)?10:0;
  const score=priority+keyPoint+intentBonus+(symptomList&&record.facet==='symptoms'?18:0)+(pdq&&record.intent?.test(passage)?10:0)+contentWords.filter(w=>termWords.has(w)).length+(clinicalSection.test(section)?3:0);
  const field=/contraindicat/i.test(value+' '+section)?'contraindications':/class (?:i{1,3}|iv|[123])\b|level of evidence/i.test(value)?'recommendation_grade':'institutional_reference';
  if(!findings.some(x=>x.text===value))findings.push({section,field,text:value,score});
 }
 if(!findings.length)return null;
 const dateTag=(head.match(/<meta\b[^>]{0,1000}>/gi)||[]).find(tag=>/^(?:article:published_time|datepublished|dcterms\.issued)$/i.test(attr(tag,'property')||attr(tag,'itemprop')||attr(tag,'name')));
 const date=attr(dateTag||'','content').match(/^(\d{4})(?:-|$)/)?.[1];
 const guideline=nationalGuideline(record.url,title);
 const studyDesign=guideline?'Institutional clinical guidance':new URL(record.url).hostname===academicHost?'Academic medical center reference':'Institutional clinical reference';
 return {source_id:'URL: '+record.url,title,url:record.url,publication_year:date?Number(date):null,evidence_tier:guideline?1:2,
  study_design:[studyDesign],
  extracted_findings:findings.sort((a,b)=>b.score-a.score).slice(0,3).map(({score,...finding})=>finding)};
}

export async function guidelineEvidence({terms,assets,request,subject='',intents=[],atlas}){
 const pages=candidates(terms,assets,{subject,intents,atlas}),sources=[],gaps=[],searches=[];
 for(const record of pages){
  searches.push(record.url);
  try{
   const source=verifiedPage(await request(record.url,'text/html'),record,terms);
   if(source)sources.push(source);
   else gaps.push('Relevant clinical text could not be verified on '+record.url);
  }catch{gaps.push('Could not verify '+record.url)}
 }
 return {sources,gaps,searches};
}
