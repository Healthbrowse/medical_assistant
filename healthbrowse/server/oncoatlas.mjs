// Curated from ONCOLOGY_DISORDERS in OncoAtlas. Only public lookup labels
// and NCI PDQ paths are used. Never treat demo findings or prose as evidence.
const profiles = [
 [/\b(?:nsclc|non small cell lung (?:cancer|carcinoma))\b/, 'Non-Small Cell Lung Cancer', 'lung/hp/non-small-cell-lung-treatment', true],
 [/\b(?:breast (?:cancer|carcinoma)|dcis|ductal carcinoma in situ|c50)\b/, 'Breast Cancer', 'breast/hp/breast-treatment'],
 [/\b(?:colorectal|colon|rectal) cancer\b|\bc(?:18|19|20)\b/, 'Colorectal Cancer', 'colorectal/patient/colorectal-screening'],
 [/\b(?:prostate cancer|prostatic adenocarcinoma|c61)\b/, 'Prostate Cancer', 'prostate/hp/prostate-treatment', true],
 [/\b(?:gbm|glioblastoma|adult cns tumors?)\b/, 'Central Nervous System Tumors', 'brain/hp/adult-brain-treatment', true],
 [/\b(?:hcc|hepatocellular carcinoma|primary liver cancer|c22 0)\b/, 'Primary Liver Cancer', 'liver/hp/adult-liver-treatment'],
 [/\b(?:pdac|pancreatic (?:cancer|(?:ductal )?adenocarcinoma))\b/, 'Pancreatic Cancer', 'pancreatic/hp/pancreatic-treatment'],
 [/\b(?:melanoma|c43)\b/, 'Melanoma', 'skin/hp/melanoma-treatment', true],
 [/\b(?:aml|acute myeloid leuka?emia|c92 0)\b/, 'Acute Myeloid Leukemia', 'leukemia/hp/adult-aml-treatment', true],
 [/\b(?:non hodgkin(?: s)? lymphoma|dlbcl|diffuse large b cell lymphoma|c8[2-5])\b/, 'Non-Hodgkin Lymphoma', 'lymphoma/patient/adult-nhl-treatment']
];

export function oncoReference(question,role){
 let text=String(question||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 if(/\b(?:child(?:ren)?|pediatric|paediatric|infant|adolescent|childhood)\b/.test(text))return null;
 if(/\bnhl\b/.test(text)&&/\b(?:lymphoma|oncology|chemotherapy|rituximab)\b/.test(text))text=text.replace(/\bnhl\b/g,'non hodgkin lymphoma');
 if(/\b(?:anti money laundering|banking|gradient boosting|hierarchical condition category|national hockey league)\b/.test(text))return null;
 const hits=profiles.filter(([pattern])=>pattern.test(text));
 // Leave comparisons and ambiguous subtypes to the broader search.
 if(hits.length!==1)return null;
 let [,topic,path,hasPatient]=hits[0];
 if(topic==='Colorectal Cancer'&&!/\bscreen\w*\b/.test(text)){
  if(/\b(?:rectal cancer|c19|c20)\b/.test(text))return null;
  topic='Colon Cancer';
  path='colorectal/patient/colon-treatment';
 }
 if(hasPatient&&role==='General reader')path=path.replace('/hp/','/patient/');
 const screening=path.endsWith('-screening');
 const subtype=[
  [/\b(?:gbm|glioblastoma)\b/,/\b(?:glioblastomas?|gbm)\b/i],
  [/\b(?:diffuse large b cell lymphoma|dlbcl)\b/,/\b(?:diffuse large b.cell lymphoma|dlbcl)\b/i],
  [/\b(?:dcis|ductal carcinoma in situ)\b/,/\b(?:dcis|ductal carcinoma in situ)\b/i],
  [/\b(?:hcc|hepatocellular carcinoma|c22 0)\b/,/\b(?:hcc|hepatocellular carcinoma)\b/i],
  [/\b(?:pdac|ductal adenocarcinoma)\b/,/\b(?:pdac|ductal adenocarcinoma)\b/i]
 ].find(([alias])=>alias.test(text))?.[1];
 const intent=[
  /\b(?:treat\w*|therap\w*|management|chemotherapy|surgery|immunotherapy)\b/i,
  /\b(?:symptoms?|signs?|presentation)\b/i,
  /\b(?:staging|stages?|tnm)\b/i,
  /\b(?:screen\w*|prevention)\b/i,
  /\b(?:diagnos\w*|imaging|biopsy|mri|ct)\b/i
 ].find(pattern=>pattern.test(text));
 return {topic,subtype,intent,title:topic+(screening?' Screening':' Treatment'),facet:screening?'prevention':'treatment',
  cacheKey:[path,subtype,intent].join('|'),url:'https://www.cancer.gov/types/'+path+'-pdq'};
}
