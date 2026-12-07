const labels = Object.freeze({
  itching:'itching',rash:'rash',pigmentation:'skin pigmentation changes'
});
const gapLabels = Object.freeze({cause:'the cause of the symptoms',recovery_timeline:'the recovery timeline'});
const element = (tag,text,cls='') => Object.assign(document.createElement(tag),{textContent:text,className:cls});
const boundedCount = value => Number.isInteger(value) && value >= 0 && value <= 24;
function knownList(value,known,max) {
  return Array.isArray(value) && value.length <= max && new Set(value).size === value.length &&
    value.every(id => typeof id === 'string' && Object.hasOwn(known,id));
}

// This contract describes server-selected material and the existing automated
// review. A mention match never establishes claim support or a diagnosis.
export function validEvidenceAssessment(value) {
  if (!value || value.version !== 'evidence-assessment-v1' || value.scope !== 'symptom-guidance' ||
      !knownList(value.concepts,labels,3) || !value.concepts.length ||
      !knownList(value.matchedConcepts,labels,3) || !knownList(value.missingConcepts,labels,3) ||
      !knownList(value.gaps,gapLabels,2) || !boundedCount(value.selectedPassageCount) ||
      !boundedCount(value.withheldClaims) || typeof value.limited !== 'boolean' ||
      !['source_guidance','guidance_with_ai'].includes(value.answerBasis) ||
      !['completed','not_completed','not_requested'].includes(value.supportReview)) return false;
  const partition = [...value.matchedConcepts,...value.missingConcepts];
  return partition.length === value.concepts.length && new Set(partition).size === partition.length &&
    partition.every(id => value.concepts.includes(id)) &&
    (!value.matchedConcepts.length || value.selectedPassageCount > 0);
}

export function renderEvidenceAssessment(parent,assessment) {
  if (!validEvidenceAssessment(assessment)) return false;
  const detail = element('details','','evidence-assessment');
  detail.setAttribute('aria-label','Evidence and remaining gaps');
  const summary = element('summary','Evidence & gaps'+(assessment.missingConcepts.length
    ? ' · '+assessment.missingConcepts.length+' '+(assessment.missingConcepts.length===1?'topic':'topics')+' without a match' : ''));
  detail.append(summary);
  const body = element('div','','evidence-assessment-body');
  if (assessment.matchedConcepts.length) body.append(element('p',
    'Matching source material for recognised symptom topics: '+assessment.matchedConcepts.map(id=>labels[id]).join(', ')+'.'));
  if (assessment.missingConcepts.length) body.append(element('p',
    'No matching source material was selected for: '+assessment.missingConcepts.map(id=>labels[id]).join(', ')+'.','coverage-gap'));
  body.append(element('p',assessment.selectedPassageCount+' selected '+
    (assessment.selectedPassageCount===1?'passage or guidance summary.':'passages or guidance summaries.')));
  body.append(element('p',assessment.answerBasis==='guidance_with_ai'
    ? 'This answer combines HealthBrowse summaries of linked guidance with additional AI statements.'
    : 'This answer uses HealthBrowse summaries of linked guidance.'));
  if (assessment.supportReview==='completed') body.append(element('p',assessment.answerBasis==='guidance_with_ai'
    ? 'The included AI additions passed automated citation and claim-support checks.'
    : 'Automated review completed; no AI additions are included.'));
  else if (assessment.supportReview==='not_completed') body.append(element('p',
    'Automated claim-support review was not completed.','coverage-gap'));
  if (assessment.withheldClaims) body.append(element('p',assessment.withheldClaims+' proposed AI '+
    (assessment.withheldClaims===1?'statement was':'statements were')+' left out because support was not established.','coverage-gap'));
  if (assessment.gaps.length) body.append(element('p',
    'Still unresolved: '+assessment.gaps.map(id=>gapLabels[id]).join(' and ')+'.','coverage-gap'));
  if (assessment.limited) body.append(element('p',
    'The source selection was limited. Additional relevant material may exist.','coverage-gap'));
  body.append(element('small','Source matches concern only the symptom topics listed here. They do not establish a shared cause. Automated checks are not independent clinical validation.','meta'));
  detail.append(body);parent.append(detail);
  return true;
}
