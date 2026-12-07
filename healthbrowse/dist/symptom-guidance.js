import {inspectQuery} from './clinical-engine.js';
import {normalizeReadingRole} from './reading-profiles.js';
import {domainTitle} from './disease-framework.js';
import {patientDisclaimer} from './medical-contract.js';
import {symptomConcepts,isSymptomReport} from './symptom-concepts.js';

// Bounded, application-authored summaries checked against the linked pages on
// 7 December 2026. These are neither quotations nor clinician-validated advice.
// Keep this fallback separate from generated claims and model confidence.
const checked = 'Source checked 2026-12-07';
const summaryType = 'HealthBrowse summary of linked patient guidance';
const verification = 'Summary of the linked guidance; not an individual diagnosis or independent clinical validation.';
const itch = {title:'Itchy skin · NHS',url:'https://www.nhs.uk/symptoms/itchy-skin/'};
const rash = {title:'Rash 101: when to seek medical treatment · AAD',url:'https://www.aad.org/public/everyday-care/itchy-skin/rash/rash-101'};
const allergy = {title:'Anaphylaxis · NHS',url:'https://www.nhs.uk/conditions/anaphylaxis/'};
const pigment = {title:'Postinflammatory hyperpigmentation · DermNet',url:'https://dermnetnz.org/topics/postinflammatory-hyperpigmentation'};

const records = [
  {key:'causes',id:'SYM-NHS-CAUSES',...itch,deck:2,conceptIds:['itching','rash'],
    heading:'Itching and possible causes',
    text:'Itching has several possible causes, including dry or irritated skin, reactions to heat or allergens, and skin conditions. A rash or swelling can help a clinician investigate the cause; this symptom list alone does not establish a diagnosis.'},
  {key:'assessment',id:'SYM-NHS-ASSESSMENT',...itch,deck:4,conceptIds:['itching','rash'],
    heading:'When to arrange assessment',
    text:'Arrange a medical assessment when itching affects the whole body, is severe, keeps returning, or accompanies a new rash that worries you. A clinician can examine the skin and ask about the symptoms; further assessment depends on the findings.'},
  {key:'comfort',id:'SYM-NHS-COMFORT',...itch,deck:5,conceptIds:['itching'],
    heading:'Measures that may ease itching',
    text:'A cool damp cloth, cool or lukewarm washing, and an unperfumed moisturiser may help ease itching. Avoid scratching and perfumed skin products. Treatment depends on the cause.'},
  {key:'rash',id:'SYM-AAD-RASH',...rash,deck:3,conceptIds:['rash'],
    heading:'Rash warning signs',
    text:'Seek prompt medical attention for a rash that covers much of the body, spreads quickly, is painful or blistering, occurs with fever or illness, or affects the eyes, mouth or genital skin.'},
  {key:'emergency',id:'SYM-NHS-EMERGENCY',...allergy,deck:3,conceptIds:['rash','itching'],
    heading:'Emergency warning signs',
    text:'If an itchy rash occurs with breathing or swallowing difficulty, sudden swelling of the lips or tongue, or faintness, seek emergency medical help immediately. Do not wait for a chat response.'},
  {key:'pigment',id:'SYM-DERMNET-PIGMENT',...pigment,deck:2,conceptIds:['pigmentation'],
    heading:'Pigmentation after inflammation is one possibility',
    text:'Darker skin pigmentation can follow inflammation or injury. Identifying postinflammatory pigmentation requires a history and skin examination. This does not establish whether reported colour changes are related to a current rash or itching.'}
];

function stringsForScreening(input) {
  const values = [input.question,input.topic,input.searchQuery,input.query,input.browserContext];
  if (Array.isArray(input.history)) for (const turn of input.history) {
    if (typeof turn === 'string') values.push(turn);
    else if (turn && typeof turn === 'object') values.push(turn.question,turn.text);
  }
  return values.filter(value => typeof value === 'string' && value.trim());
}

// A narrow General-only fallback. Identifiers, unsafe instructions, documents,
// and emergencies remain with the existing handlers. Educational questions do
// not become personal symptom reports just because they mention these concepts.
export function eligibleSymptomInput(input) {
  if (!input || typeof input !== 'object' || typeof input.question !== 'string' ||
      normalizeReadingRole(input.role) !== 'General reader' || input.attachments !== undefined ||
      (input.mode !== undefined && !['search','chat'].includes(input.mode))) return false;
  if (stringsForScreening(input).some(value => inspectQuery(value) !== 'ok') || !isSymptomReport(input.question)) return false;
  const ids = new Set(symptomConcepts(input.question).map(concept => concept.id));
  return ids.has('itching') && ids.has('rash');
}

export function symptomEvidence(input) {
  if (!eligibleSymptomInput(input)) return [];
  const ids = new Set(symptomConcepts(input.question).map(concept => concept.id));
  return records.filter(record => record.key !== 'pigment' || ids.has('pigmentation')).map(({key,...record}) => ({
    ...record,conceptIds:[...record.conceptIds],date:checked,sourceType:summaryType,summary:true,
    attribution:'HealthBrowse summary; read the linked publisher page for the original guidance.',scopeTerms:[]
  }));
}

const block = (text,references,title='') => ({title,text,references,citation:references[0],verification});

export function symptomGuidance(input,{enabled=true}={}) {
  if (!enabled || !eligibleSymptomInput(input)) return null;
  const sources = symptomEvidence(input);
  const ref = key => sources.find(source => source.id === records.find(record => record.key === key)?.id);
  const hasPigment = !!ref('pigment');
  const overview = 'Itching with a rash can have several causes. The information so far does not establish a diagnosis.'+
    (hasPigment?' The skin colour changes may be related or separate; their timing and appearance need clarification.':'');
  const followUpQuestions = [
    'When did the itching and rash start, and are they spreading or changing?',
    'Does the rash form raised patches that come and go, dry or scaly areas, small bumps, or blisters?',
    'Have you recently started a medicine or supplement, or changed soap, cosmetics or detergent?',
    hasPigment?'Are the colour changes darker or lighter, and did they start before or after the itching and rash?':
      'Which body areas are affected, and have you already had a medical assessment?'
  ];
  const careAdvice = {text:ref('assessment').text+' '+ref('comfort').text,references:[ref('assessment'),ref('comfort')]};
  // Questions also remain ordinary blocks for clients already open at deploy.
  // The current renderer uses followUpQuestions and avoids showing them twice.
  const blocks = [
    block(ref('emergency').text,[ref('emergency')],'Check urgent warning signs'),
    block(overview,[ref('causes'),...(hasPigment?[ref('pigment')]:[])],'What this means'),
    block(ref('rash').text,[ref('rash')],'When a rash needs prompt care'),
    {kind:'care-advice',...block(careAdvice.text,careAdvice.references)},
    {kind:'follow-up',title:'A few questions to understand your situation',text:followUpQuestions.join('\n'),references:[]}
  ];
  const deckBlocks = [
    [block('Heat or exposure to an allergen can cause itchy skin. Recent changes are useful to discuss with a clinician; no trigger has been established here.',[ref('causes')])],
    [block(hasPigment?ref('pigment').text:ref('causes').text,[ref(hasPigment?'pigment':'causes')])],
    [block(ref('emergency').text,[ref('emergency')]),block(ref('rash').text,[ref('rash')])],
    [block('A clinician can examine the skin and ask about the timing, appearance and distribution of symptoms. This report does not establish which tests, if any, are appropriate.',[ref('assessment')])],
    [block(ref('comfort').text,[ref('comfort')])],
    [block(ref('assessment').text,[ref('assessment')])]
  ];
  const decks = deckBlocks.map((blocks,index) => ({deck:index+1,title:domainTitle(index+1,'General reader'),blocks,
    ...(index===5?{state:'needs_clarification',gap:'A cause and recovery timeline have not been established. Condition-specific research needs a clearer clinical question.'}:{state:'available'})}));
  const text = blocks.map(entry => entry.text).join('\n\n');
  const answer = {title:'Itching and rash: next steps',text,blocks,citations:sources,checks:[],followUpQuestions,careAdvice,
    supported:true,private:true,symptomGuidance:true,style:'Plain-language symptom guidance',audienceDisclaimer:patientDisclaimer,
    modelNotice:'Source-linked guidance. A diagnosis has not been established.'};
  return {status:'sourced',protocol:'symptom-guidance-v1',model:null,symptomGuidance:true,private:true,ephemeral:true,answer,decks};
}
