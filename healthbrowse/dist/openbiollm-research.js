import {imagingQuestions,imagingTopic} from './imaging-methods.js';
import {heartIntent} from './heart-visual.js';
import {faqQuestions} from './faq-spec.js';
import {buddyLearningQuestions} from './learning-questions.js';
import {inspectInput} from './clinical-engine.js';

// Construct outbound questions from public catalog labels and fixed wording.
// A missed identifier in the legacy screening rules cannot enter a query, RAG
// search, backup model, or review through an unmatched free-text field.
const normalize=text=>text.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const anatomy=new Map(['Heart','Human heart','Pituitary gland','Cardiac cycle'].map(label=>[normalize(label),label]));
const facets='definition|anatomy|main function|function|physiology|mechanism|pathophysiology|causes|common causes|risk factors|symptoms|common symptoms|signs and symptoms|diagnostic criteria|diagnosis|tests|treatment options|treatments|management|side effects|contraindications|treatment|prognosis|complications|prevention|clinical significance|evidence';
const facetPattern=new RegExp('^(?:(?:what (?:are|is)|describe|explain|summarize|review) (?:the )?)?('+facets+')(?: (?:of|for|in) (.+))?$');
const deckQuestions=[...faqQuestions,...buddyLearningQuestions('Medical professional'),'Show all six decks'];

// Milliseconds per stage. Generation includes one fallback. The client also
// allows time for sign-in, quota checks and the response to cross the network.
export const researchTimeouts=Object.freeze({
 lookup:5000,space:30000,generation:42000,review:16000,firstReviewer:7000,request:60000,client:75000
});
// The deployed Space requests a 90-second GPU lease. An explicit selection
// also allows 15 seconds of queue and transport overhead before switching.
export const selectedResearchTimeouts=Object.freeze({
 ...researchTimeouts,space:105000,generation:117000,request:140000,client:155000
});
export function researchWaitNotice(selected){
 const seconds=(selected?selectedResearchTimeouts:researchTimeouts).space/1000;
 return 'Requesting OpenBioLLM-8B. Waiting up to '+seconds+' seconds for the Space before trying the clinician fallback.';
}
export const researchTopicNotice='Use a public topic question such as “What are the symptoms of asthma?” Remove patient details and attachments for this research model.';
export function publicResearchInput(input,index){
 if(input.attachments!==undefined||input.clinicalContext?.caseQuestion||
    [input.question,input.topic,input.searchQuery||'',...(input.history||[]),input.browserContext||'',
     ...Object.values(input.clinicalContext||{}).filter(x=>typeof x==='string')].some(s=>inspectInput(s)!=='ok'))return null;
 if(!index)return null;
 const label=text=>{const name=normalize(text);return anatomy.get(name)||index.get(name)};
 const active=label(input.topic||'');
 const subject=text=>!text||/^(it|this|this condition|this disease|this topic|the condition)$/.test(text)?active:label(text);
 const q=normalize(input.question);
 if(!q)return null;
 let topic,question;
 const deck=deckQuestions.find(item=>q===normalize(item)||(active&&q===normalize(input.topic+' '+item)));
 const namedDecks=q.match(/^(?:(?:please )?(?:show|give|list)(?: me)? )?(?:all )?(?:six|6) decks (?:for|on|about) (.+)$/);
 const facet=q.match(facetPattern);
 const relation=q.match(/^how (?:does|do) (.+?) (affect|cause|prevent|regulate|treat|influence) (.+)$/);
 const role=q.match(/^what is the role of (.+?) in (.+)$/);
 const compare=q.match(/^(?:compare|(?:what is|explain) the difference between) (.+?) (?:with|and|versus) (.+)$/);
 const verb=q.match(/^(?:how (?:is|does) (.+?) (work|diagnosed|treated|pump blood)|what causes (.+)|how (?:do|does) (.+?) (function))$/);
 const cardiac={flow:'How does the heart pump blood?',chambers:'What are the chambers of the human heart?',valves:'What are the valves of the heart?',conditions:'What are common heart conditions?'}[heartIntent(q)];
 const method=Object.keys(imagingQuestions).find(kind=>input.question===imagingQuestions[kind]&&input.topic===imagingTopic(kind));
 if(method){topic=imagingTopic(method);question=imagingQuestions[method];}
 else if(namedDecks){topic=label(namedDecks[1]);question='What is '+topic+'?';}
 else if(cardiac){topic='Heart';question=cardiac;}
 else if(deck&&active){topic=active;question=topic+' — '+deck;}
 else if(relation||role){
  const match=relation||role;
  topic=label(match[1]);const other=label(relation?match[3]:match[2]);
  if(!topic||!other)return null;
  question=relation?'How does '+topic+' '+match[2]+' '+other+'?':'What is the role of '+topic+' in '+other+'?';
 }else if(compare){
  topic=label(compare[1]);const other=label(compare[2]);if(!topic||!other)return null;
  question='Compare '+topic+' and '+other+'.';
 }else if(facet){
  topic=subject(facet[2]);question='Explain the '+facet[1]+' of '+topic+'.';
 }else if(verb){
  topic=subject(verb[1]||verb[3]||verb[4]);const action=verb[2];
  question=verb[3]?'What causes '+topic+'?':['diagnosed','treated'].includes(action)?'How is '+topic+' '+action+'?':'How does '+topic+' '+(action||'function')+'?';
 }else{
  topic=subject(q.replace(/^(?:what (?:is|are)|describe|explain|tell me about|give (?:me )?an overview of) (?:the |an? )?/,''));
  question='What is '+topic+'?';
 }
 if(!topic)return null;
 return {topic,question,searchQuery:question,role:input.role,mode:input.mode,deck:input.deck,persona:input.persona};
}
