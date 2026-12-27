import {clinicalWorkflow,studyIntent} from './study-intent.js';
import {pilot,toolsFor,sheetButton,reviewButton,intercept,track} from './pilot-ui.js';
import {asksPressureRoutine,pressureDecks,pressureAnswer,pressureSections,pressureTopic,pressureQuestion} from './blood-pressure-routine.js';
import {buddyHealthTask,buddyHealthGuide} from './health-questions.js';
import {buddyLearningQuestions} from './learning-questions.js';
import {buddyDeckIntent,isClinicalTopicOverview} from './buddy-deck-intent.js';
import {invitationTopic,invitationChoices,invitationReply,buddyEvidenceChoices} from './buddy-invitation.js';
import {renderEducationalVisual} from './education-visual.js';
import {loadBuddySnapshot} from './buddy-snapshot.js';
import {localBuddyDecks,mergeBuddyDecks,renderBuddyDecks} from './buddy-decks.js';
import {getAttachments,attachmentKey} from './attachments.js';
import {auditBrowserAnswer,generalBuddyAnswer} from './buddy-audit.js';
import {screenGeneralQuery,classifyResponseMode} from './response-mode.js';
import {clarifyQuery,renderClarification,retrievalTerms,usesActiveTopic,isMedicalSectionFollowUp} from './query-understanding.js';
import {withAudienceDisclaimer} from './medical-contract.js';
import {renderClinicalFeedback} from './clinical-response-extras.js';
import {notifySafety} from './safety-notification.js';
import {safetyAnswer} from './safety-policy.js';
import {buddyHelpAnswer} from './buddy-policy.js';
import {deckCount,domainAnswer,searchAnswer,isOverviewQuestion} from './search-experience.js';
import {researchTopicNotice,researchWaitNotice} from './openbiollm-research.js';
import {prepareQuery,canSaveResearchQuestion,missingSymptomTopic} from './query-input.js';
import {readingProfile,roleQuestions} from './reading-profiles.js';
import {requestSynthesis} from './model-client.js';
import {renderAnswer,renderClinicalSynthesis} from './answer-view.js';
import {frameworkVersion,domains,domainTitle,roleLabel} from './disease-framework.js';
import {renderCheck} from './research-session.js';
import {clinicalClarification,clinicalPreferences,resolveClinicalTurn,complexClinicalQuestion} from './clinical-interaction.js';
import {symptomGuidance} from './symptom-guidance.js';
import {symptomConcepts} from './symptom-concepts.js';
export const deckNames=domains.map(d=>d.title);
const $=id=>document.getElementById(id);
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
export function guardMessage(status){return status==='unsafe'?safetyAnswer().text:status==='emergency'?'If these symptoms or immediate danger are happening now, contact local emergency services now or ask someone nearby to call. Do not wait for a search response.':'Please remove identifying details, passwords, tokens, contact information, birth dates or record numbers. You can still describe symptoms in your own words. This input was not sent for retrieval.'}
function save(key,value){if(pilot())return;try{sessionStorage.setItem(key,JSON.stringify(value))}catch{}}
export function readSession(key,fallback){if(pilot()&&['hb-context','hb-transcript'].includes(key))return fallback;try{return JSON.parse(sessionStorage.getItem(key))??fallback}catch{return fallback}}
export function isBrowserAuditQuestion(question){
 return /\b(?:check|audit|verify|fact[- ]?check|trace|compare)\b.{0,36}\b(?:(?:this|that|these|the|your|browser) (?:browser )?(?:claims?|answer|sources?|information|citations?|summary)|the information in (?:it|this))\b/i.test(question)
  || /^(?:explain|check|review|show)(?: (?:me|the|its|their))* (?:methodology|methods)(?: and (?:limitations|validation))?(?: (?:of|in) (?:this|the) (?:answer|study|report))?[.?!]*$/i.test(question.trim());
}
function isRecordListing(question){
 return /^(?:(?:please |can you )?(?:list|find|show|locate)(?: me)?|which institutions|what (?:institutions|grants|trials) are)\b/i.test(question.trim())
  && /\b(?:papers|publications|studies|trials|grants|institutions)\b/i.test(question)
  && !/\b(?:compar(?:e|ison)|versus|efficacy|benefits?|harms?|outcomes?|limitations?|effect sizes?)\b/i.test(question);
}
export function setupCopilot(browserContext,actions={}){
 function getContext(){
  const browser=browserContext()||{topic:'',query:'',role:'General reader',responseMode:'general',passages:[],records:[],sections:[]};
  const attachments=getAttachments();
  return attachments.length?{...browser,attachments,attachmentVersion:attachmentKey()}:browser;
 }
 let sequence=0,active=1,history=[],identity='',publicTurns=[],busy=false,modelRequest=null,privateConversation=false,conversationTopic='',learningTopic='',generalConversation=null;
 let pendingTurn=null,pendingClinical=null,clinicalCase='',clinicianPreferences={};
 const deckViews=new WeakMap();
 const collapsedInvitations=new WeakSet();
 document.addEventListener('healthbrowse-session-cleared',()=>{sequence++;modelRequest?.abort();busy=false;pendingClinical=null;clinicalCase='';clinicianPreferences={}});
 const questions=c=>c?.deckQuestions?.length===6?c.deckQuestions.map((label,i)=>({deck:i+1,label,prompt:label})):roleQuestions(c?.role);
 const controls=[$('deckSelect'),$('question'),$('ask').querySelector('button[type=submit]')];
 controls.forEach(control=>control.disabled=true);
 function conversationContext(browser) {
  const context=topicContext(browser);
  const last=history.at(-1);
  const routine=last ? last.pressureRoutine && last.topic===context.topic : (!conversationTopic || conversationTopic===browser.topic) && asksPressureRoutine(browser.query);
  if(!browser.attachments?.length && readingProfile(browser.role).index===0 && routine){
   return {...context,topic:pressureTopic,query:pressureQuestion,responseMode:'medical',deckQuestions:pressureSections,learningMode:false};
  }
  return context;
 }
 function topicContext(browser) {
  if(generalConversation)return {...browser,...generalConversation};
  const learning=conversationTopic && conversationTopic===learningTopic;
  if(!conversationTopic||conversationTopic===browser.topic){
   return learning?{...browser,learningMode:true,deckQuestions:buddyLearningQuestions(browser.role)}:browser;
  }
  return {...browser,topic:conversationTopic,query:conversationTopic,responseMode:'medical',
   passages:actions.passagesForTopic?.(conversationTopic)||[],sections:[],records:[],aliases:[],visibleTexts:[],
   answerSummary:'',directAnswer:null,browserSources:[],deckSummaries:[],learningMode:!!learning,deckQuestions:learning?buddyLearningQuestions(browser.role):null};
 }
 function renderInvitation(response,turn,c) {
  if(!turn.inviteTopic)return;
  const prompt='Would you like to know more about '+turn.inviteTopic+'?';
  if(turn!==history.at(-1)||busy||$('scopeQuestion').childElementCount)return;
  const choices=invitationChoices(turn,questions(c),c.responseMode==='general',c.role);
  if(!choices.length)return;
  const details=node('details','');details.className='buddy-invitation';
  details.open=!collapsedInvitations.has(turn);
  details.ontoggle=()=>{if(details.isConnected){if(details.open)collapsedInvitations.delete(turn);else collapsedInvitations.add(turn)}};
  details.append(node('summary',prompt));
  const buttons=node('div','');
  for(const choice of choices){
   const b=node('button',choice.label);b.type='button';b.className='act';
   b.onclick=()=>void ask(choice.prompt,true,choice.deck);buttons.append(b);
  }
  details.append(buttons);response.append(details);
 }
 function sync(){
  const browser=getContext();if(!browser)return;
  let c=browser;
  const scope=frameworkVersion+'|audience-v2|'+(c.responseMode||'medical')+'|'+c.topic+'|'+c.role+'|'+(c.attachmentVersion||'');
  if(identity!==scope){pendingClinical=null;clinicalCase='';clinicianPreferences={};generalConversation=null;learningTopic='';conversationTopic=c.topic;modelRequest?.abort();history=[];publicTurns=[];privateConversation=false;busy=false;++sequence;$('scopeQuestion').replaceChildren();const last=readSession('hb-context',{});active=last.scope===scope&&Number.isInteger(last.deck)?Math.max(1,Math.min(last.deck,6)):1;if(last.scope===scope){history=publicTurns=readSession('hb-transcript',[]);conversationTopic=history.at(-1)?.topic||c.topic}identity=scope}
  c=conversationContext(browser);
  controls.forEach(control=>control.disabled=busy);
  $('buddyStop').hidden=!busy;
  if(privateConversation||c.private||c.attachments?.length||c.responseMode==='general'||!canSaveResearchQuestion(c.query)){save('hb-transcript',[])}else{save('hb-context',{topic:c.topic,role:c.role,scope,deck:active});save('hb-transcript',publicTurns)}
  [...$('deckSelect').options].forEach((option,i)=>{option.textContent=(i+1)+' · '+(c.deckQuestions?.[i]||domainTitle(i+1,c.role));option.hidden=i>=deckCount(c.role)});
  $('deckSelect').value=String(active);$('copilotScope').textContent=c.attachments?.length?'Reviewing attached documents':conversationTopic||c.topic||'Research and document review';
  $('copilotHint').textContent=busy?'Checking sources…':'';
  const medical=!!c.topic&&!c.attachments?.length&&c.responseMode!=='general';
  $('buddyWelcome').hidden=false;$('buddyQuestions').hidden=false;
  $('buddyWelcome').replaceChildren(node('p',medical?'Explore '+c.topic+' with Buddy.':'Ask about the answer, compare its sources or attach a document for review.'));
  $('buddyQuestions').replaceChildren();
  const choices=c.attachments?.length?['Summarize the documents and cite the relevant passages.','Compare the stated controls, supporting evidence and gaps.','Explain the lab results using the units and reference ranges printed in the report.','Explain the written radiology impression in plain language.']:
   !medical&&c.answerSummary?['Check the claims in the browser answer.','Explain the methodology and limitations.']:[];
  if(!c.attachments?.length)$('buddyQuestions').append(toolsFor(readingProfile(c.role).index===1,prompt=>{
   $('question').value=prompt+(c.topic||'');$('question').focus();
  }));
  for(const prompt of choices){const b=node('button',prompt);b.type='button';b.disabled=busy;b.onclick=()=>ask(prompt);$('buddyQuestions').append(b)}
  if(medical)for(const choice of questions(c)){const b=node('button',choice.label);b.type='button';b.disabled=busy;b.onclick=()=>ask(choice.prompt,true,choice.deck);$('buddyQuestions').append(b)}
  $('deckPicker').hidden=!medical;$('buddyResearch').hidden=!medical;
  const notice=document.querySelector('.buddy-pinned-notice');if(notice)notice.hidden=!medical;
  $('ask').querySelector('label').textContent='Ask a follow-up question';$('copilot').querySelector('.eyebrow').textContent='HEALTHBROWSE';
  $('thread').replaceChildren();
  // Display progress immediately after submit, even before the first answer turn
  // exists (during validation, source lookup or model initialization).
  if(busy&&!pendingTurn){
   const pending=node('div','Fetching medical evidence and generating your answer…');
   pending.className='hb-answer-progress';pending.setAttribute('role','status');pending.setAttribute('aria-live','polite');
   $('thread').append(pending);
  }
  for(const t of history){const turn=node('div','');turn.className='turn';const question=node('p',t.question);question.className='buddy-user-message';question.setAttribute('aria-label','You');const response=node('div','');response.className='buddy-response';const author=node('span','Buddy');author.className='buddy-message-author';response.append(author);turn.append(question,response);
   // Never display a provisional answer before the outstanding request completes.
   // Keep the question visible, then show one accessible progress indicator.
   if(busy&&t===pendingTurn){
    const pending=node('div','Fetching medical evidence and generating your answer…');
    pending.className='hb-answer-progress';pending.setAttribute('role','status');pending.setAttribute('aria-live','polite');
    response.append(pending);$('thread').append(turn);continue;
   }
   const renderTurn=t.clinicalSynthesis?renderClinicalSynthesis:renderAnswer;
   if(readingProfile(c.role).index===1&&(t.clinicalSynthesis||t.buddyDecks)&&(!busy||t!==history.at(-1))){
    renderClinicalFeedback(response,t);
   }
   const localOnly=!!(t.localOnly||privateConversation||c.private||c.attachments?.length||pilot());
   renderTurn(response,{...t,localOnly,blocks:t.blocks||[],style:t.style||''},renderCheck,t===history.at(-1)&&!busy?()=>{history=history.filter(item=>item!==t);publicTurns=publicTurns.filter(item=>item!==t);void ask(t.question,true,t.buddyDecks?0:t.deck)}:undefined);
   if(t.buddyDecks){
    // Enrichment updates a turn in place while the reader may have a deck open.
    const previous=deckViews.get(t);
    const expanded=previous&&[...previous.querySelectorAll('.buddy-deck')].map(item=>item.open);
    renderBuddyDecks(response,t.buddyDecks,renderCheck,busy && t === history.at(-1),{localOnly,
     clinical:readingProfile(c.role).index===1,
     review:actions.verified&&pilot()&&!c.attachments?.length&&readingProfile(c.role).index===1?reviewButton:null,
     handout:actions.verified&&pilot()&&!c.attachments?.length&&readingProfile(c.role).index===1
      ?deck=>sheetButton(t.topic||c.topic,deck):null
    });
    if(expanded && (previous.querySelector('.buddy-deck .inline-citations a') || expanded.some((open,i)=>open && i>0) || !expanded.some(Boolean)))response.querySelectorAll('.buddy-deck').forEach((item,i)=>item.open=expanded[i]??false);
    deckViews.set(t,response);
   }

   if(t.visual)renderEducationalVisual(response,t.visual);
   if(t.frameworkVersion!==frameworkVersion)response.append(node('small','Saved using the previous framework. Section numbers refer to that version.'));
   if(t.evidenceChoices&&t===history.at(-1)&&!busy&&!$('scopeQuestion').childElementCount){
    const choices=node('div','');
    renderClarification(choices,t.evidenceChoices,query=>void ask(query),()=>{
     $('question').value=t.question;$('question').focus();
    });
    response.append(choices);
   }else renderInvitation(response,t,c);
   $('thread').append(turn);
  }
  $('followups').replaceChildren();
  if(medical&&!history.at(-1)?.buddyDecks&&!history.at(-1)?.safety){
   const overview=node('button','Show all six decks');overview.type='button';overview.className='act';
   overview.disabled=busy;overview.onclick=()=>void ask('Show all six decks',true);
   $('followups').append(overview);
  }
  document.dispatchEvent(new CustomEvent('healthbrowse-chat-updated',{detail:{count:history.length,busy}}));
 }
 async function respond(q,fromSuggestion=false,guidedDeck=0){
  const browser=getContext();if(!browser||!q.trim())return;
  const buddyModel=$('buddyModel')?.value||undefined;
  let c=conversationContext(browser);
  let enteredQuestion=q;
  const clinician=readingProfile(c.role).index===1;
  const researchActive=clinician&&c.researchModel&&((!buddyModel&&!clinicalWorkflow({...c,question:q,mode:'chat'})&&!pendingClinical)||buddyModel===c.researchModel);
  if(pendingClinical?.reportVersion!==undefined&&pendingClinical.reportVersion!==(c.attachmentVersion||0)){
   pendingClinical=null;clinicalCase='';
  }
  const clinicalTurn=clinician?resolveClinicalTurn(q,{pending:pendingClinical,caseQuestion:clinicalCase,preferences:clinicianPreferences}):null;
  if(clinicalTurn){q=clinicalTurn.question;c={...c,clinicalContext:clinicalTurn.context};}
  const clinicalFocused=clinician&&(clinicalWorkflow({...c,question:q,mode:'chat'})||complexClinicalQuestion(q)||!!clinicalTurn?.caseQuestion);
  const fileMode=!!c.attachments?.length;
  const symptomStart=!fileMode&&!guidedDeck?symptomGuidance({question:q,role:c.role,mode:'chat',topic:'',deck:0},{enabled:c.evidenceGraph===true}):null;
  const audit=!fileMode&&c.directAnswer&&isBrowserAuditQuestion(q);
  const queryMode=studyIntent({question:q,mode:'chat',topic:c.topic})?'medical':actions.classify?.(q,c)??classifyResponseMode(q,{topic:c.topic,previousMode:c.responseMode||'medical'});
  const intent=buddyDeckIntent(q,{...c,queryMode});
  const previousSymptom=history.findLast(turn=>turn.symptomGuidance&&turn.topic===c.topic);
  const symptomRepeat=!symptomStart&&!fileMode&&(guidedDeck||intent.explicit&&!intent.topic)?
   symptomGuidance({question:previousSymptom?.question||c.query,role:c.role,mode:'chat',topic:c.topic,deck:guidedDeck||0},{enabled:c.evidenceGraph===true}):null;
  const namedRoutine=!fileMode && readingProfile(c.role).index===0 && asksPressureRoutine(q);
  const routine=namedRoutine || (!fileMode && c.deckQuestions===pressureSections &&
   ((intent.explicit&&!intent.topic) || (guidedDeck>0&&q===pressureSections[guidedDeck-1])));
  const sectionFollowUp=c.topic&&c.responseMode!=='general'&&isMedicalSectionFollowUp(q);
  const general=!symptomStart&&!researchActive&&!clinicalFocused&&!routine&&!fileMode&&!guidedDeck&&(audit?c.responseMode==='general':queryMode==='general'&&!intent.overview&&!sectionFollowUp);
  const prepared=(fileMode||general||audit)?{...screenGeneralQuery(q,[c.topic,history.at(-1)?.question].filter(Boolean).join(' ')),query:q}:prepareQuery(q,[c.topic,c.query,history.at(-1)?.question].filter(Boolean).join(' ')),status=prepared.status;q=prepared.query;$('question').value='';$('scopeQuestion').replaceChildren();
  if(status==='ok'&&symptomStart){q=enteredQuestion;prepared.query=q;prepared.ephemeral=true;privateConversation=true;}
  if(status!=='ok')notifySafety({status,safety:prepared.safety?.safety});
  const help=status==='ok'&&!fileMode&&!audit?buddyHelpAnswer(q):null;
  if(status==='ok'&&researchActive&&!help&&!audit){
   const safe=actions.publicResearch({...c,question:enteredQuestion});
   if(!safe){$('scopeQuestion').textContent=researchTopicNotice;return}
   q=safe.question;enteredQuestion=q;c={...c,topic:safe.topic,query:q};
  }
  if(status==='ok'&&(c.private||symptomRepeat||prepared.ephemeral||!canSaveResearchQuestion(q,c.query)))privateConversation=true;
  const healthTask=status==='ok'&&!fileMode&&!guidedDeck&&buddyHealthTask(q);
  if(healthTask){showHealthGuide(healthTask,q);return;}
  const saveable=!pilot()&&status==='ok'&&!privateConversation&&!fileMode&&!audit&&!general&&!(researchActive&&help);
  const run=++sequence,scope=identity;
  const narrativeTopic=status==='ok'&&!routine&&!general&&!audit&&!guidedDeck&&!fileMode&&readingProfile(c.role).index===0?actions.personalTopic?.(q,c.topic):null;
  const missingDeckTopic=intent.explicit&&!intent.topic&&!c.topic?{
   title:'Which medical topic should the six decks cover?',text:'Enter a condition or a biology topic.',choices:[],allowEdit:true
  }:null;
  const clarification=(symptomStart||symptomRepeat)&&status==='ok'?null:status==='ok'&&!fileMode&&!guidedDeck&&missingDeckTopic?missingDeckTopic:narrativeTopic===''?missingSymptomTopic:status==='ok'&&!general&&!audit&&!guidedDeck&&!fileMode?clarifyQuery(q,{topic:c.topic,context:true}):null;
  if(clarification){renderClarification($('scopeQuestion'),clarification,query=>void ask(query),draft=>{if(draft!==undefined)$('question').value=draft;$('question').focus()});return;}
  const clinicalQuestionPrompt=status==='ok'&&clinician&&!researchActive&&!help&&!general&&!audit&&!guidedDeck
   ?clinicalClarification({question:q,role:'Medical professional',mode:'chat',topic:c.topic,
     documentMode:fileMode,clinicalContext:c.clinicalContext}):null;
  if(clinicalQuestionPrompt){
   pendingClinical=fileMode?{...clinicalQuestionPrompt,reportVersion:c.attachmentVersion||0}:clinicalQuestionPrompt;clinicianPreferences=clinicalPreferences(clinicalQuestionPrompt.clinicalContext);
   renderClarification($('scopeQuestion'),clinicalQuestionPrompt,query=>void ask(query),()=>{$('question').focus()});return;
  }
  if(status==='ok'&&clinicalTurn){pendingClinical=null;clinicalCase=fileMode?'':clinicalTurn.caseQuestion;clinicianPreferences=clinicalPreferences(clinicalTurn.context);}
  const choices=narrativeTopic==null&&status==='ok'&&!general&&!audit&&!fileMode&&!guidedDeck?actions.scopeChoice?.(q)||[]:[];
  const previousTopic=c.topic;
  if(status==='ok'&&symptomStart){
   generalConversation=null;learningTopic='';conversationTopic=symptomConcepts(q).map(concept=>concept.label).join(', ');
   c={...topicContext(browser),topic:conversationTopic,query:q,responseMode:'medical',learningMode:false,private:true};active=1;
  }
  const namedQuestion=/^(?:what (?:is|are)|what about|explain|describe|tell me about|how does)\b/i.test(q);
  const changesSubject=!routine&&(narrativeTopic||intent.topic||(!intent.explicit&&!usesActiveTopic(q)&&(choices.length||namedQuestion||intent.overview)));
  if(status==='ok'&&!symptomStart&&!general&&!audit&&!fileMode&&!guidedDeck&&changesSubject){
   generalConversation=null;
   const terms=retrievalTerms(q);
   const normalFunction=/\b(?:functions?|anatomy|physiology) (?:of|does)\b/i.test(q);
   const next=narrativeTopic||intent.topic||(intent.overview||normalFunction?terms:choices.length===1?choices[0]:terms);
   if(next&&next.toLowerCase()!==c.topic.toLowerCase()){conversationTopic=next[0].toUpperCase()+next.slice(1);c={...conversationContext(browser),query:q};active=1;}
  }
  if(status==='ok' && routine){
   generalConversation=null;learningTopic='';conversationTopic=pressureTopic;
   c={...topicContext(browser),topic:pressureTopic,query:pressureQuestion,responseMode:'medical',learningMode:false,deckQuestions:pressureSections};
   if(!guidedDeck)active=1;
  }
  // Introduce a new medical subject with a direct answer and the six sections.
  // Once the conversation is underway, a targeted follow-up can stay focused.
  const newSubject=!!c.topic&&(!history.length||previousTopic!==c.topic);
  const asksForBrief=/\b(?:brief(?:ly)?|short answer|one sentence|just the answer|only|(?:no|without|skip|omit|avoid|do not|don.t)\b[^.!?]{0,35}\bdecks?)\b/i.test(q);
  const overview=clinician?intent.overview&&!clinicalFocused&&isClinicalTopicOverview(enteredQuestion,c)
   :routine||intent.overview||newSubject&&!isRecordListing(q);
  const fullTopic=intent.explicit||(!asksForBrief&&overview);
  const report=status==='ok'&&(symptomStart&&!asksForBrief||fullTopic&&!prepared.ephemeral&&canSaveResearchQuestion(q))&&!help&&!general&&!audit&&!fileMode&&!guidedDeck;
  const localQuestion=report&&intent.explicit?c.topic:q;
  const careDecks=status==='ok'&&routine?pressureDecks():null;
  let answer;
  if(status!=='ok')answer={...(prepared.safety||{text:guardMessage(status),citations:[],checks:[]}),deck:active};
  else if(help)answer={...help,deck:active};
  else if(symptomStart)answer={...symptomStart.answer,deck:active};
  else if(symptomRepeat){
   const selected=guidedDeck?symptomRepeat.decks[guidedDeck-1]:null;
   answer=selected?{...symptomRepeat.answer,blocks:selected.blocks,text:selected.blocks.map(block=>block.text).join('\n\n'),followUpQuestions:[],careAdvice:null,deck:guidedDeck}:{...symptomRepeat.answer,deck:active};
  }
  else if(careDecks)answer=pressureAnswer(careDecks,guidedDeck);
  else if(audit)answer=auditBrowserAnswer(c,q);
  else if(fileMode||general||clinicalFocused)answer={text:'Checking the sources…',blocks:[],citations:[]};
  else answer=guidedDeck?domainAnswer(c,guidedDeck):searchAnswer(c,localQuestion,{detail:true,activeDeck:active});
  if(!answer)return;
  if(status==='ok'&&c.attachments?.length&&!help)answer={text:'Reading the attached documents…',blocks:[],citations:[],checks:[],deck:active};
  if(status==='ok'&&!help&&!general&&!audit&&!fileMode)answer=withAudienceDisclaimer(answer,c.role);
  const clinicalQuestion=status==='ok'&&!help&&!general&&!audit&&!fileMode&&readingProfile(c.role).index===1;
  if(report&&!answer.safety)answer={...answer,buddyDecks:symptomStart?.decks||symptomRepeat?.decks||careDecks||localBuddyDecks(c),deck:active};
  if(clinicalQuestion&&!report&&!answer.safety&&answer.blocks?.length)answer={...answer,clinicalSynthesis:true};
  // Give the visitor the source-backed response now; optional remote services
  // can enrich this same turn without holding the conversation blank.
  const turn={...answer,...(careDecks?{pressureRoutine:true}:{}),frameworkVersion,topic:c.topic,question:status==='ok'?(clinicalTurn?enteredQuestion:q):'Input withheld',overview:report||isOverviewQuestion(c,q)};
  if(status==='ok'){active=answer.deck||active;if(!help&&!audit&&!general&&!fileMode)turn.modelNotice=researchActive?researchWaitNotice(!!buddyModel):'Checking for additional evidence. You can read the cited response below.'}
  history=[...history.slice(-9),turn];pendingTurn=turn;if(fromSuggestion&&saveable)publicTurns=[...publicTurns.slice(-9),turn];
  sync();$('thread').lastElementChild?.scrollIntoView({block:'nearest'});
  let catalogAnswer = !!symptomRepeat || !!careDecks && (guidedDeck>0 || intent.explicit);
  if(catalogAnswer)delete turn.modelNotice;
  const presetDeck = guidedDeck && questions(c)[guidedDeck-1]?.prompt === q;
  const publicDeckRequest = (report || presetDeck) && status === 'ok' && !privateConversation
   && !fileMode && !help && !audit && !general && !answer.safety && canSaveResearchQuestion(c.topic,c.query);
  if (publicDeckRequest && !careDecks) {
   const previous = history.slice(0,-1).findLast(item => item.topic === c.topic && item.buddyDecks?.length === 6);
   const cachedDeck = guidedDeck && previous?.buddyDecks[guidedDeck-1];
   const snapshot = cachedDeck?.blocks?.length && cachedDeck.title === (c.deckQuestions?.[guidedDeck-1] || domainTitle(guidedDeck,c.role))
    ? {decks:previous.buddyDecks,learningMode:!!c.learningMode}
    : await loadBuddySnapshot(c.topic,c.role);
   if (run !== sequence || identity !== scope) return;
   if (snapshot?.decks?.some(d => d.blocks.length)) {
    if (report) {
     if (snapshot.learningMode) learningTopic=c.topic;
     answer={...answer,buddyDecks:mergeBuddyDecks(snapshot.decks,answer.buddyDecks)};
     catalogAnswer=intent.explicit && snapshot.decks.every(d=>d.blocks.length);
     if (catalogAnswer) answer={deck:active,style:readingProfile(c.role).style,text:'Cited passages for '+c.topic+'.',
      buddyDecks:answer.buddyDecks,blocks:[],citations:[],checks:[],supported:true};
    } else {
     const selected=snapshot.decks[guidedDeck-1];
     const requestedTitle=c.deckQuestions?.[guidedDeck-1] || domainTitle(guidedDeck,c.role);
     if(selected?.title === requestedTitle && selected.blocks.length){
      const blocks=selected.blocks;
      answer={deck:guidedDeck,style:readingProfile(c.role).style,blocks,citations:blocks.flatMap(b=>b.references),
       text:blocks.map(b=>b.text).join('\n\n'),supported:true,modelNotice:'From the cited sources.'};
      if(clinicalQuestion)answer.clinicalSynthesis=true;
      catalogAnswer=true;
     }
    }
    Object.assign(turn,answer);
    if(catalogAnswer)delete turn.modelNotice;
    sync();
   }
  }
  let researchAnswer=null, needsNarrowerQuestion=false;
  if(status==='ok'&&!report&&!help&&!general&&!audit&&!guidedDeck&&!prepared.ephemeral&&!fileMode&&(!clinicalQuestion||isRecordListing(q))){try{researchAnswer=await actions.research?.(q)}catch{}if(run!==sequence||identity!==scope)return}
  if(researchAnswer)answer=researchAnswer;
  else if(status==='ok'&&general&&!audit&&!help){
   modelRequest?.abort();modelRequest=new AbortController();
   try{answer=await generalBuddyAnswer(q,c.responseMode==='general'?c.topic:'',modelRequest.signal)}
   catch{if(modelRequest.signal.aborted)return;answer={text:'The research service is unavailable. Please try again.',blocks:[],citations:[]}}
  }else if(status==='ok'&&!help&&!audit&&!catalogAnswer){
   modelRequest?.abort();modelRequest=new AbortController();
   const modelQuestion=presetDeck && !fileMode ? c.topic + ' — ' + q : q;
   const synthesisContext=clinicalTurn?{...c,clinicalContext:clinicalTurn.context}:c;
   const result=await requestSynthesis(synthesisContext,clinicalTurn?.context.caseQuestion?enteredQuestion:modelQuestion,{mode:'chat',buddyModel,deck:report?0:guidedDeck||active,history:history.slice(0,-1).filter(turn=>turn.topic===c.topic&&!turn.healthGuide),signal:modelRequest.signal});
   if(run!==sequence||identity!==scope)return;
   if(result.status==='blocked')notifySafety({status:'blocked',safety:result.answer?.safety});
   if(result.status==='clarification'){
    if(result.clarification.kind==='clinical'){pendingClinical=result.clarification;clinicianPreferences=clinicalPreferences(result.clarification.clinicalContext);}
    renderClarification($('scopeQuestion'),result.clarification,query=>void ask(query),draft=>{if(draft!==undefined)$('question').value=draft;$('question').focus()});answer={text:result.clarification.text,blocks:[],citations:[],checks:[],supported:false};
   }
   else if(['generated','sourced','blocked','platform'].includes(result.status)){
    const grounded=['sourced','generated'].includes(result.status);
    needsNarrowerQuestion=grounded&&!result.symptomGuidance&&!result.answer?.generation&&!result.answer?.safety;
    if(grounded&&!general&&!fileMode&&result.learningMode)learningTopic=c.topic;
    const decks=report&&grounded?careDecks||mergeBuddyDecks(result.decks,answer.buddyDecks):null;
    answer=decks?{...result.answer,deck:active,buddyDecks:decks}:result.answer;
    if(grounded&&!fileMode&&result.visual)answer={...answer,visual:result.visual};
    if(clinicalQuestion&&grounded)answer={...answer,clinicalSynthesis:true};
   }else{
    needsNarrowerQuestion=true;
    const hasPassages=!!answer.blocks?.length;
    answer={...answer,clinicalSynthesis:clinicalQuestion&&!report&&!answer.safety&&hasPassages,
     text:fileMode?'Buddy could not complete the document review.':hasPassages?answer.text:result.message||'Buddy could not complete this answer.',
     modelNotice:fileMode||hasPassages?result.message:undefined,code:result.code,retryAt:result.retryAt};
   }
  }
  if(run!==sequence||identity!==scope)return;
  if(general&&!audit&&answer?.topic&&answer?.blocks?.length){
   conversationTopic=answer.topic;
   generalConversation={query:q,topic:answer.topic,responseMode:'general',answerSummary:answer.text,directAnswer:answer,browserSources:answer.citations};
  }
  if(status==='ok'){active=answer.deck||active;if(!help&&!general&&!audit&&!fileMode)answer=withAudienceDisclaimer(answer,c.role);}
  // Preserve the shared turn object, but replace all provisional response fields
  // so an enriched answer cannot inherit an obsolete coverage-gap message.
  for(const key of Object.keys(turn))delete turn[key];
  const finalTopic=general&&!audit?answer.topic:c.topic;
  Object.assign(turn,answer,{...(careDecks?{pressureRoutine:true}:{}),frameworkVersion,topic:finalTopic||c.topic,question:status==='ok'?(clinicalTurn?enteredQuestion:q):'Input withheld',overview:report||isOverviewQuestion(c,q)});
  if(status==='ok'&&!privateConversation&&!prepared.symptom&&!help&&!audit&&!fileMode){
   if(needsNarrowerQuestion&&!general&&!careDecks)
    turn.evidenceChoices=buddyEvidenceChoices(finalTopic,q,c.role);
   if(!turn.evidenceChoices)turn.inviteTopic=invitationTopic(answer,finalTopic,q);
  }
  if(status==='ok'&&saveable){void actions.onChat?.(c,active);try{void actions.onTurn?.(turn)}catch{}}
  else if(status==='ok'&&(fileMode||privateConversation))$('chatSaveStatus').textContent=fileMode?'Document conversations stay in memory and are not saved to your account.':'Personal questions stay in this tab and are not saved to your account.';
 }
 async function ask(q,fromSuggestion=false,guidedDeck=0){
  if(busy||!q.trim())return;
  const clinical=readingProfile(getContext().role).index===1;
  const stop=intercept(q,clinical);
  if(stop){$('scopeQuestion').textContent=stop;return}
  const started=performance.now();
  const invite=$('thread').lastElementChild?.querySelector('.buddy-invitation');
  const reply=invite&&!guidedDeck&&invitationReply(q);
  if(reply){
   $('question').value='';
   if(reply==='open'){
    invite.open=true;collapsedInvitations.delete(history.at(-1));invite.querySelector('button')?.focus();
   }else{
    history.at(-1).inviteTopic='';sync();$('question').focus();
   }
   return;
  }
  busy=true;pendingTurn=null;sync();let failed=false;const scope=identity;
  let run;
  try{
   // Let the progress icon paint before even synchronous local responses.
   if(typeof requestAnimationFrame==='function')await new Promise(resolve=>requestAnimationFrame(resolve));
   if(!busy||scope!==identity)return;
   const response=respond(q,fromSuggestion,guidedDeck);run=sequence;await response
  }catch{failed=true}
  finally{track(q,clinical,'lookup',performance.now()-started);if(scope===identity&&run===sequence){busy=false;pendingTurn=null;sync();if(failed&&!modelRequest?.signal.aborted){const error=node('p','Additional evidence could not be loaded. The cited response remains available.');error.setAttribute('role','status');$('thread').append(error)}$('thread').lastElementChild?.scrollIntoView({block:'nearest'})}}
 }
 deckNames.forEach((name,i)=>$('deckSelect').append(new Option((i+1)+' · '+name,String(i+1))));
 $('deckSelect').onchange=()=>{active=Number($('deckSelect').value);sync()};
 $('ask').onsubmit=e=>{e.preventDefault();ask($('question').value)};
  $('buddyStop').onclick=()=>{sequence++;modelRequest?.abort();busy=false;if(history.at(-1))history.at(-1).modelNotice='Additional lookup stopped. The available cited response is shown below.';sync()};
  $('clearChat').onclick=()=>{sequence++;modelRequest?.abort();busy=false;$('scopeQuestion').replaceChildren();history=[];publicTurns=[];privateConversation=false;generalConversation=null;pendingClinical=null;clinicalCase='';clinicianPreferences={};conversationTopic=getContext()?.topic||'';sync()};
 document.addEventListener('healthbrowse-documents-changed',sync);
 $('buddyDialog').addEventListener('buddy-opened',sync);
 function showHealthGuide(task,question){
  const dialog=$('buddyDialog');
  dialog.dispatchEvent(new Event('buddy-return-to-chat'));
  const guide={...buddyHealthGuide(task),question,frameworkVersion,healthGuide:true,topic:getContext().topic,deck:active};
  history=[...history.slice(-9),guide];sync();
  $('thread').lastElementChild?.scrollIntoView({block:'nearest'});
  if(task==='visit')$('question').focus();
  else {
   const input=$('question');
   if(!input.value.trim()){
    input.value=task==='imaging'?'Explain the written radiology impression in plain language.':'Explain the lab results using the units and reference ranges printed in the report.';
    input.dispatchEvent(new Event('input',{bubbles:true}));
   }
   dialog.querySelector('.attachment-trigger')?.focus({preventScroll:true});
  }
 }
 return {sync,showHealthGuide,verify(){
  $('buddyDialog').dispatchEvent(new Event('buddy-verification'));
  if(busy){modelRequest?.abort();++sequence;busy=false}
  const c=getContext();generalConversation=null;conversationTopic=c.topic;
  const prompt=c.query?'Source check for “'+c.query+'”':'Check the browser answer';
  const result=auditBrowserAnswer(c);
  const turn={...result,question:prompt,frameworkVersion,topic:c.topic,deck:active};
  history=[...history.slice(-9),turn];
  sync();$('thread').lastElementChild?.scrollIntoView({block:'nearest'})
 },askDomain(n){const choice=questions(conversationContext(getContext()))[n-1];if(choice)void ask(choice.prompt,true,n)},clear(){sequence++;modelRequest?.abort();busy=false;history=[];publicTurns=[];privateConversation=false;generalConversation=null;pendingClinical=null;clinicalCase='';clinicianPreferences={};conversationTopic=getContext()?.topic||'';$('scopeQuestion').replaceChildren();save('hb-transcript',[]);sync()},restore(turns){
  pendingClinical=null;clinicalCase='';clinicianPreferences={};
  sequence++;modelRequest?.abort();busy=false;publicTurns=[];generalConversation=null;
  privateConversation=turns.some(t=>!canSaveResearchQuestion(t.question));
  history=turns.map(t=>t.buddyDecks&&!privateConversation?{...t,inviteTopic:invitationTopic(t,t.topic,t.question)}:t);
  conversationTopic=turns.at(-1)?.topic||getContext()?.topic||'';
  learningTopic=turns.some(turn=>turn.topic===conversationTopic&&turn.buddyDecks?.[0]?.title===buddyLearningQuestions(getContext()?.role)[0])?conversationTopic:'';
  active=turns.at(-1)?.frameworkVersion===frameworkVersion?turns.at(-1).deck:1;sync();
 },activate(deck,focus=false){active=deck;sync();if(focus)$('question').focus({preventScroll:true})}};
}
