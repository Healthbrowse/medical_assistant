// A small public vocabulary for the staging symptom-retrieval pilot. These
// concepts describe what was reported; they never infer a disease or diagnosis.
const vocabulary = [
  {id:'itching',label:'Itching',aliases:['itching','itchy','itch','itches','pruritus']},
  {id:'rash',label:'Rash',aliases:['rash','rashes','skin eruption','skin eruptions']},
  {id:'pigmentation',label:'Skin pigmentation changes',aliases:[
    'pigmentation','hyperpigmentation','hypopigmentation','skin discoloration','skin discolouration',
    'dark patches','darker patches','light patches','lighter patches','skin darkening','skin lightening'
  ]}
];
const normalize = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[’]/g,"'");
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// Resolve straightforward local negation only. List commas, clauses after "but"
// and a fresh personal statement start a new scope; uncertain cases remain for the
// conversation to clarify. This is not a general clinical negation model.
function negated(text, index, length) {
  const before = text.slice(0,index).split(/[,.!?;\n]|\b(?:but|however|although)\b/).at(-1);
  const scope = before.split(/\b(?:i have|i am having|i feel|i noticed|there is|there are)\b/).at(-1);
  const no = /\b(?:no|without|deny|denies|denied|denying|not having|don't have|do not have)\b([^.!?;]*)$/.exec(scope);
  if (no && no[1].trim().split(/\s+/).filter(Boolean).length <= 8) return true;
  return /^\s+(?:(?:is|are|was|were)\s+)?(?:absent|denied|not present)\b/.test(text.slice(index+length));
}

export function symptomConcepts(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1600) return [];
  const text = normalize(value);
  return vocabulary.filter(concept => concept.aliases.some(alias => {
    const matches = text.matchAll(new RegExp('\\b'+escape(alias)+'\\b','g'));
    return [...matches].some(match => !negated(text,match.index,match[0].length));
  })).map(({id,label,aliases}) => ({id,label,aliases:[...aliases]}));
}

export function isSymptomReport(value) {
  const concepts = symptomConcepts(value);
  if (!concepts.length) return false;
  const text = normalize(value).trim();
  const narrative = /^symptoms?\s*:/.test(text) || /\b(?:i have(?!\s+(?:(?:a|some|several)\s+)?questions?\b)|i (?:am (?:having|experiencing|itching|itchy)|feel|noticed|developed)|i'm (?:having|experiencing|itching|itchy)|my (?:skin|body|face|neck|itching|rash|pigmentation)|patient (?:has|reports|presents))\b/.test(text);
  if (narrative) return true;
  // Keep definition, comparison and literature questions in the ordinary
  // educational flow, even when they mention more than one symptom concept.
  if (/^(?:i have\s+(?:(?:a|some|several)\s+)?questions?\b|(?:(?:please|can you|could you)\s+)*(?:what|why|how|when|where|which|explain|define|describe|compare|summari[sz]e|tell me|find|show|list)\b)/.test(text)) return false;
  return concepts.length > 1 || /\b(?:all over|whole body|started|since)\b/.test(text);
}
