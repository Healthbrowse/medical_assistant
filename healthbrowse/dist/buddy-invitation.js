import {roleIndex} from './reading-profiles.js';

// Describe only topics with an answer the user can trace back to a source.
export function invitationTopic(answer, topic, question = '') {
  if (!topic || answer.safety || answer.kind === 'platform' || answer.documentMode ||
      answer.diagnosisNotice || answer.followUpQuestions?.length || answer.educationalOnly) return '';
  const cited = block => block?.references?.length || block?.citation;
  if (!answer.citations?.length && !answer.blocks?.some(cited) &&
      !answer.buddyDecks?.some(deck => deck.blocks?.some(cited))) return '';
  const index = question.toLowerCase().indexOf(topic.toLowerCase());
  return index < 0 ? topic : question.slice(index, index + topic.length);
}

export function invitationReply(text) {
  const reply = text.trim().toLowerCase().replace(/[,!.?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:yes(?: please)?|yes tell me more|sure(?: thing)?|please do|tell me more|go on)$/.test(reply)) return 'open';
  if (/^(?:no(?: thanks| thank you)?|not now|maybe later)$/.test(reply)) return 'dismiss';
  return '';
}

export function invitationChoices(turn, choices, general, role) {
  if (general) return [
    {label:'Check the cited claims', prompt:'Check the claims in the browser answer.'},
    {label:'Explore methods and limitations', prompt:'Explain the methodology and limitations.'}
  ];
  const covered = turn.buddyDecks?.filter(deck => deck.blocks?.length).map(deck => deck.deck);
  const first = [2, 3, 4, 1, 5, 6];
  const available = covered?.length ? first.filter(id => covered.includes(id)) : first.filter(id => id !== turn.deck);
  return available.slice(0, 3).flatMap(id => {
    const choice=choices.find(item => item.deck === id);
    if (!choice) return [];
    if (roleIndex(role)===1) return [choice];
    const label=turn.buddyDecks?.find(deck => deck.deck===id)?.title || choice.label.replace(/\s+\([^()]+\)$/,'');
    return [{...choice,label}];
  });
}

export function buddyEvidenceChoices(topic, question, role) {
  const subject=String(topic||'').trim();
  if(!subject||subject.length>100||!/[a-z]{2}/i.test(subject)||/[?!.]$/.test(subject))return null;
  const clinical=roleIndex(role)===1;
  const options=clinical?[
    ['Clinical features','What are the clinical features of '],
    ['Diagnostic approach','What is the diagnostic approach to '],
    ['Management evidence','What is the evidence for managing '],
    ['Evidence limitations','What limitations are reported in studies of ']
  ]:[
    ['What it means','What is '],
    ['Common signs and symptoms','What are the symptoms of '],
    ['How it is checked','How do clinicians test for '],
    ['Care and next steps','What are common care options for ']
  ];
  const normalize=text=>text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const choices=options.map(([label,prefix])=>({label,query:prefix+subject+'?'}))
    .filter(choice=>normalize(choice.query)!==normalize(question));
  return {title:'Which part of '+subject+' would you like to explore?',text:'Choose a narrower question so Buddy can look for more specific sources.',choices,allowEdit:true};
}
