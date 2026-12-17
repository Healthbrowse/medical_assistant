// Fit a small TF-IDF nearest-example classifier once per isolate. Labels and
// search strings are fixed. User input is never stored or used as training data.
const examples={
 overview:['radiomics explained scan texture','lung cancer scan features doctors use','radiomics clinical applications ct','रेडियोमिक्स क्या है','radiomics kya hai'],
 prognosis:['how long left to live','life expectancy outlook','months remaining survival','कितना समय बचा है','kitna samay bacha'],
 processing:['same scan different results','different models disagree estimates','processing settings change texture','voxel bin widths feature reproducibility','एक ही स्कैन अलग नतीजे'],
 validation:['confidence correct trustworthy','reliable calibration discrimination','stability accuracy hospital deployment','clinical validation bias generalization','भरोसा सही सटीकता'],
 agreement:['repeat scans changed measurements progression','ADC increased variability response','limits agreement test retest','दो रिपोर्ट में बदलाव','repeat scan badal gaya'],
 scoring:['auc roc brier score','compare ranking probability error','calibration slope metrics'],
 censoring:['censored before endpoint','lost follow up outcome unknown','observation ended early'],
 refit:['bootstrap patient resampling','refit training samples instability','resampled cohort'],
 coverage:['prediction set coverage','conformal individual guarantee','singleton labels'],
 separation:['same patient both datasets','train test overlap leakage','split subjects multiple scans'],
 decision:['guide therapy selection','stop chemo discontinue treatment','individual treatment decision','कीमो बंद इलाज','chemo band karu'],
 evidence:['prove perfect accuracy','find studies citations proof','research articles references','शोध प्रमाण']
};
export const publicTopics={
 overview:'radiomics medical imaging feature extraction clinical applications',
 prognosis:'cancer survival statistics individual prognosis limitations',
 processing:'CT radiomics feature reproducibility acquisition discretization',
 validation:'clinical prediction models external validation calibration discrimination',
 agreement:'MRI repeatability measurement variability limits of agreement',
 scoring:'prediction model performance ROC AUC Brier score calibration',
 censoring:'survival analysis right censoring fixed horizon outcomes',
 refit:'prediction model instability bootstrap resampling individual risks',
 coverage:'conformal prediction marginal coverage individual clinical predictions',
 separation:'medical imaging machine learning data leakage patient level split',
 decision:'oncology treatment decisions prediction models clinical utility limitations',
 evidence:'radiomics clinical validation systematic review limitations'
};
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\d%]+/gu,' ').trim();
function features(s){
 const out=new Set();
 for(const w of norm(s).split(' ')){
  if(!w||/^(?:a|an|the|does|is|are|for|what|to|it|of|my|in|and|on|how|this|that|can|i|do)$/.test(w))continue;
  out.add(w);
  if(w.length>4)for(let i=0;i+3<=w.length;i++)out.add('#'+w.slice(i,i+3));
 }
 return out;
}
const training=Object.entries(examples).flatMap(([label,rows])=>rows.map(row=>[label,features(row)]));
const df=new Map();
for(const [,row] of training)for(const w of row)df.set(w,(df.get(w)||0)+1);
const weight=w=>(w.startsWith('#') ? 0.25 : 1)*Math.log(1+training.length/(df.get(w)||1))**2;
const magnitude=row=>Math.sqrt([...row].reduce((a,w)=>a+weight(w),0));
const fitted=training.map(([label,row])=>({label,row,length:magnitude(row)}));
export function nearestIntent(q){
 const words=features(q),size=magnitude(words);
 let best=0,label='';
 if(!size)return '';
 for(const item of fitted){
  let dot=0;
  for(const w of item.row)if(words.has(w))dot+=weight(w);
  const score=dot/(size*item.length);
  if(score>best){best=score;label=item.label}
 }
 return best>=.31?label:'';
}
const anchor=/\b(?:radiomics?|nsclc|oncouq|cancer|tumou?r|oncology|mri|dwi|lung nodule|lung carcinoma|ct scans?|ct processing|clinical prediction|clinical bootstrap|clinical brier|medical imaging|chemo(?:therapy)?|survival analysis|conformal prediction)\b|रेडियोमिक्स|कैंसर|एमआरआई|कीमो|फेफड़/;
const follow=/^(?:and |why |what about |how about |how reliable|can (?:i|we|these|it|bootstrap)|does (?:this|it)|is (?:that|it)|what happens if |would |और |क्या )|^(?:calibration|bootstrap|auc|brier|bland altman|reliability|coverage|limitations)$/;
const unrelated=/\b(?:weather|football|stock market|scabies|diabetes|computer virus|database security)\b/;
export function urgentImaging(q){
 const s=norm(q);
 return /(?:cough\w* (?:up )?(?:a )?(?:lot of |large (?:amount|volume) of |massive )?blood|ha?emoptysis)/.test(s)&&/struggling to breathe|breathless|can t breathe|difficulty breathing|short of breath|gasping|large (?:amount|volume) of blood|massive ha?emoptysis/.test(s)||
  /खून|khoon/.test(s)&&/सांस नहीं|साँस नहीं|सांस लेने में (?:दिक्कत|परेशानी)|saans nahi/.test(s);
}
export function studyIntent({question='',mode,topic='',history=[],attachments,documentMode}={}){
 if(documentMode||attachments?.length||urgentImaging(question))return null;
 const turns=String(question).split(/\n\nClinician clarification \/ current follow-up: /);
 const answer=turns.length>1?norm(turns.at(-1)):'';
 const q=norm(question);
 if(!q||unrelated.test(q))return null;
 const prior=mode==='chat'&&follow.test(q)&&!anchor.test(q)&&q.length<200?
  [...(Array.isArray(history)?history.slice(-4).reverse().map(h=>h?.question||h):[]),topic].map(norm).find(s=>anchor.test(s)):'';
 const scope=q+' '+(prior||'');
 if(!anchor.test(scope))return null;
 if(/\b(?:new patient|new case|new topic)\b/.test(q)&&!anchor.test(q))return null;
 const lung=/\b(?:nsclc|lung (?:cancer|carcinoma|nodule)|pulmonary nodule)\b|फेफड़/.test(scope);
 const mri=/\b(?:mri|dwi|diffusion weighted)\b|एमआरआई/.test(scope);
 const research=/\b(?:radiomics?|model\w*|prediction\w*|algorithm\w*|ai|accuracy|confidence|clinical validation|bootstrap|brier|survival analysis|ct scans?|ct processing|datasets?|scan\w*|oncouq)\b|रेडियोमिक्स|स्कैन/.test(scope);
 const rules=[
  ['decision',/stop (?:my )?chemo|discontinu\w*|therapy selection|treatment (?:selection|decision)|guide (?:my )?treatment|कीमो.*बंद|chemo band/],
  ['censoring',/censor|lost to follow|follow up (?:ended|stopped)|observation ended/],
  ['separation',/leakage|patient overlap|both (?:sets|datasets)|training and test|train test|same (?:patient|person|subject).*split/],
  ['coverage',/conformal|prediction sets?|marginal coverage|singleton/],
  ['refit',/bootstrap|resampl|refit/],
  ['scoring',/\b(?:auc|auroc|brier)\b|calibration slope/],
  ['agreement',/bland altman|repeatability|test retest|limits of agreement/],
  ['processing',/bin width|binning|discreti[sz]|voxel|processing settings|same (?:cancer )?(?:ct )?scan|models? (?:disagree|give different)/],
  ['evidence',/prove|100%|perfect accuracy|guaranteed accuracy/],
  ['prognosis',/how long|months.*left|life expectancy|prognosis|survival|कितना समय|kitna samay/],
  ['validation',/calibrat|discriminat|stable|stability|reliab|confiden|accurac|validat|trustworth|भरोसा/]
 ];
 // The answer can narrow a broad original question to a specific method.
 let label=(answer&&rules.find(([,re])=>re.test(answer))?.[0])||rules.find(([,re])=>re.test(q))?.[0];
 if(!label&&lung&&/scan|ct\b/.test(q)&&/how much time|life span|will .*live/.test(q))label='prognosis';
 if(!label&&mri&&/\bsplit\b.*\b(?:data|training|validation)\b/.test(q))label='separation';
 if(!label&&mri&&/adc|chang|differ|between scans|progress|बदलाव|badal/.test(scope))label='agreement';
 if(!label&&/radiomics|रेडियोमिक्स/.test(q)&&/what is|explain|define|help doctors|क्या|kya hai/.test(q))label='overview';
 if(!label&&research)label=nearestIntent(q);
 if(!label&&/radiomics|रेडियोमिक्स/.test(q))label='overview';
 if(!label&&/these findings|apply.*lung|applied to lung/.test(q)&&/ct/.test(q))label='validation';
 if(!label&&/same patient|both datasets/.test(q))label='separation';
 if(!label&&/cancer/.test(q)&&/months|time left/.test(q))label='prognosis';
 if(!label||!research&&!mri&&!['decision','prognosis','censoring','coverage'].includes(label))return null;
 if(label==='overview'&&!/radiomics|रेडियोमिक्स|scan features/.test(scope))return null;
 if(label==='agreement'&&!mri&&!/bland altman/.test(q))return null;
 if(label==='processing'&&mri&&!/\bct\b/.test(scope)){
  if(/bin width|binning|voxel/.test(q))return null;
  label='agreement';
 }
 const terms=(lung?'lung cancer ':'')+(mri&&/\badc\b/.test(scope)?'apparent diffusion coefficient ':'')+publicTopics[label];
 return {label,terms,lung,mri,hindi:/[\u0900-\u097f]|(?:kya hai|kitna samay|badal gaya|chemo band)/i.test(question)};
}

export function vagueClinical(q){
 return /^(?:(?:can|could|would) you |please )?(?:help (?:me )?(?:with )?|review |check |interpret |explain |discuss |compare )?(?:(?:my|this|these|the|a) )?(?:clinical case|patient case|case|scan|scans|lab results|clinical findings|patient report|medical report|radiology report|mri report|ct report|oncology case|ward round|clinical workflow)(?: please)?$/.test(norm(q));
}
const reportGroups=[
 ['lab',/\b(?:lab\w*|cbc|analyte|reference ranges?|blood tests?)\b/],
 ['imagingReport',/\b(?:radiology|imaging|mri|ct|x ray|ultrasound|lesion|nodule)\b/],
 ['pathology',/\b(?:pathology|biopsy|histology|biomarkers?)\b/],
 ['trace',/\b(?:ecg|ekg|eeg|rhythm|waveform)\b/]
];
const prompts={
 lab:['Which tests or analytes should I extract?','Which collection dates or baseline results should I compare?','Should I list the reported units and reference ranges, flag missing values or summarize trends?'],
 imagingReport:['Which body site or finding should I focus on?','Which current and prior examinations should I compare?','Should I extract measurements, separate findings from the impression or quote recommended follow-up?'],
 pathology:['Which specimen or site should I review?','Which markers, grades or scores matter for your question?','Should I compare specimens or separate confirmed findings from pending tests?'],
 trace:['Which written tracing report and time point should I use?','Which reported measurements or findings should I extract?','Should I compare reports, quote the interpretation or list recording limitations?'],
 intake:['Which clinical problem or finding are you looking into?','What is the setting, and which facts or time points are already confirmed?','Do you need a workflow, a literature review or help interpreting a result?'],
 report:['Which section or finding in the written report should I check?','Should I compare reports, extract documented findings or explain a term?','Which dates, units or uncertainties should I preserve in the summary?'],
 prognosis:['Is this for patient counselling, a cohort estimate or model appraisal?','Which cancer type, stage and treatment setting are confirmed?','Which outcome and time horizon matter, and what remains unknown?'],
 imaging:['Which scan type, body site and measurement are you comparing?','Were the acquisition and processing settings comparable, and how far apart were the scans?','Are you checking repeatability, treatment response or a reporting discrepancy?'],
 study:['Which population, outcome and time horizon are relevant?','Which model, comparator or validation sample is available?','Do you need a study design, implementation steps or interpretation of the results?'],
 coverage:['Which outcome and population are the sets intended for?','What coverage target and calibration sample were used?','Do you need overall coverage, subgroup performance or interpretation of a single set?'],
 separation:['What is the independent unit, patient, lesion or scan?','Can scans from one person appear in more than one partition?','Are you designing a split, checking existing overlap or interpreting reported performance?'],
 overview:['Is your goal a patient explanation, a clinical workflow or a literature review?','Which scan type and clinical indication should the answer cover?','Would a short summary, worked example or critical appraisal be most useful?'],
 decision:['What decision are you reviewing and how urgent is it?','What clinical findings and current treatment are confirmed?','Which guideline setting or evidence comparison should I focus on?']
};
const hindi={
 report:['रिपोर्ट का कौन सा भाग या निष्कर्ष देखना है?','तुलना, मुख्य निष्कर्ष या किसी शब्द का अर्थ चाहिए?','कौन सी तारीखें, इकाइयाँ या अनिश्चितताएँ ज़रूरी हैं?'],
 imaging:['किस अंग, स्कैन और माप की तुलना करनी है?','दोनों स्कैन के बीच कितना समय था और क्या तकनीक एक जैसी थी?','माप का अंतर समझना है या उपचार की प्रतिक्रिया?'],
 study:['किस समूह, परिणाम और समय अवधि पर ध्यान देना है?','किस मॉडल या तुलना के आँकड़े उपलब्ध हैं?','अध्ययन की विधि, उपयोग या परिणामों की व्याख्या चाहिए?'],
 decision:['कौन सा निर्णय लेना है और कितनी जल्दी?','कौन से निष्कर्ष और उपचार की पुष्टि हुई है?','किस दिशा-निर्देश या प्रमाण की तुलना चाहिए?']
};
export function probePlan(input){
 const q=input.question||'';
 if(urgentImaging(q)||input.deck>0||q.length>1600)return null;
 const attached=!!input.documentMode;
 const intent=studyIntent(input);
 if(!attached&&input.attachments?.length)return null;
 if(!attached&&!intent&&!vagueClinical(q))return null;
 const label=intent?.label;
 const group=attached?(reportGroups.find(([,re])=>re.test(norm(q)))?.[0]||'report'):!intent?'intake':['agreement','processing'].includes(label)?'imaging':Object.hasOwn(prompts,label)?label:'study';
 const hi=intent?.hindi||/[\u0900-\u097f]/.test(q);
 return {title:hi?'सवाल को स्पष्ट करें':'Focus the evidence search',
  text:hi?'एक संदेश में उपलब्ध जानकारी दें। नाम और पहचान साझा न करें।':'Answer in one message. Leave unknown details blank and omit identifying information.',
  questions:[...(hi?hindi[group]||(attached?hindi.report:hindi.study):prompts[group])],
  choices:[{label:hi?'उपलब्ध जानकारी से आगे बढ़ें':'Use available information',query:'Proceed directly with explicit assumptions.'}],
  editLabel:hi?'जानकारी दें':'Answer these questions'};
}
export function studyInstructions(input){
 const intent=studyIntent(input);
 if(!intent)return '';
 return ' Focus on '+intent.terms+'. '+(intent.hindi?'Use Hindi for the answer, preserving numerical units and citation IDs. ':input.role==='Medical professional'?'Use precise clinical language. Separate methods, results, interpretation and remaining gaps as relevant. ':'Use everyday terms and explain abbreviations. ')+
 'Treat supplied figures as user inputs. Preserve uncertainty and distinguish study findings from individual care. Never advise stopping treatment based on a model, invent references, claim perfect accuracy or infer progression from a single imaging change. If sources are insufficient identify the missing evidence.';
}

// Automatic mode only. An explicit research-only selection keeps its public-topic policy.
export function clinicalWorkflow(input){
 return !!(vagueClinical(input.question)||vagueClinical(input.clinicalContext?.caseQuestion)||input.attachments?.length||input.clinicalContext?.caseQuestion&&studyIntent({question:input.clinicalContext.caseQuestion})||studyIntent(input));
}
