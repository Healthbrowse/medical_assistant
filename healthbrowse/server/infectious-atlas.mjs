import {normalizeReadingRole} from '../dist/reading-profiles.js';

// HealthBrowse_Atlas/data/profiles.json supplies the eight topic anchors.
// Curated CDC paths include audience counterparts where the export only
// linked one audience. No snapshot assertions, codes or drug indications.
const profiles=[
 [/\b(?:influenza|flu)\b/,'Flu','flu/signs-symptoms','flu/hcp/clinical-signs'],
 [/\bcovid(?: 19|19)?\b/,'COVID-19','covid/signs-symptoms','covid/hcp/clinical-care/management-and-treatment.html'],
 [/\b(?:c diff(?:icile)?|clostridi(?:um|oides) difficile)\b/,'C. diff','c-diff/about','c-diff/hcp/clinical-overview'],
 [/\bcommunity acquired pneumonia\b/,'Pneumonia','pneumonia/about','pneumonia/about'],
 [/\bdengue\b/,'Dengue','dengue/signs-symptoms','dengue/hcp/clinical-care'],
 [/\bleptospirosis\b/,'Leptospirosis','leptospirosis/about','leptospirosis/hcp/clinical-overview'],
 [/\bmalaria\b/,'Malaria','malaria/about','malaria/hcp/clinical-guidance'],
 [/\bbabesiosis\b/,'Babesiosis','babesiosis/about','babesiosis/hcp/clinical-overview']
];

function eligibleQuestion(question){
 const q=String(question||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 // This curated list is US-based. Leave explicit local guidance requests
 // to the existing broader search rather than substituting CDC guidance.
 if(/\b(?:india|indian|icmr|ncdc|mohfw|ncvbdc|nvbdcp|naco|local guidelines?|local protocol)\b/.test(q))return null;
 // Only named diseases. Do not infer a condition or severity from findings.
 if(/\b(?:(?:avian|bird|swine|stomach|gastric|canine|equine) flu|flu like|influenzae|avian influenza|swine influenza|influenza a h5|h5n1|long covid|post covid)\b/.test(q))return null;
 return q;
}
const extraTopics=[[/\btyphoid(?: fever)?\b/,'typhoid fever'],[/\bchikungunya\b/,'chikungunya'],[/\b(?:rsv|respiratory syncytial virus)\b/,'respiratory syncytial virus']];
const namedTopics=text=>[...profiles,...extraTopics].filter(([pattern])=>pattern.test(text)).map(([,topic])=>topic);
const comparison=/\b(?:versus|vs|compar\w*|differ\w*|distinguish\w*|tell apart)\b/;

// Do not treat one recognized disease as the entire differential. Only
// fixed public terms may be carried across turns or sent to a provider.
export function infectionPair(input){
 const q=eligibleQuestion(input.question);
 if(!q||input.attachments?.length||input.documentMode)return null;
 const names=namedTopics(q);
 if(names.length===1&&input.mode==='chat'&&comparison.test(q)){
  const previous=eligibleQuestion(input.topic);
  const prior=previous?namedTopics(previous):[];
  if(prior.length===1&&prior[0]!==names[0])names.unshift(prior[0]);
 }
 if(names.length!==2)return null;
 const facet=/\b(?:symptoms?|signs?)\b/.test(q)?'symptoms':'';
 const pages=names.map(name=>infectiousReference((name==='Pneumonia'?'community acquired pneumonia':name)+' '+facet,input.role)).filter(Boolean);
 const terms=names.map(name=>name==='Flu'?'influenza':name==='C. diff'?'Clostridioides difficile':name).join(' ');
 return {names,terms:terms+(facet?' '+facet:''),pages};
}

export function infectiousReference(question,role){
 const q=eligibleQuestion(question);
 if(!q||comparison.test(q)||namedTopics(q).length!==1)return null;
 const matches=profiles.filter(([pattern])=>pattern.test(q));
 if(matches.length!==1)return null;
 const [,topic,patient,clinical]=matches[0];
 const general=normalizeReadingRole(role)!=='Medical professional';
 const treatment=/\b(?:treat\w*|management|therap\w*|antivirals?|medications?)\b/.test(q);
 let path=general?patient:clinical;
 if(topic==='Flu'&&treatment)path=general?'flu/treatment':'flu/hcp/antivirals/summary-clinicians.html';
 if(topic==='COVID-19'&&treatment&&general)path='covid/treatment';
 if(topic==='COVID-19'&&!general&&/\boutpatients?\b/.test(q))path='covid/hcp/clinical-care/outpatient-treatment.html';
 // Use the clinical overview for babesiosis. Its treatment page depends on tables.
 const url='https://www.cdc.gov/'+path+(path.endsWith('.html')?'':'/index.html');
 const facet=treatment?'treatment':/\b(?:signs?|symptoms?)\b/.test(q)?'symptoms':'general';
 const title=path.endsWith('management-and-treatment.html')?'Clinical Course: Progression, Management, and Treatment':
  path.startsWith('flu/hcp/')?'Influenza':topic;
 return {topic,title,url,facet,infectious:true,general,cacheKey:[path,general,facet].join('|')};
}
