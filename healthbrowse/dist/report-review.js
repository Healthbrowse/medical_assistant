import {assessBuddySafety} from './buddy-policy.js';
import {validateDocuments} from './document-policy.js';

// Extract exact report passages. Labels describe the author's wording, never
// estimated probabilities, disease severity, or interpretation of pixels/signals.
export const labels={
 stated:'What the report says',
 likely:'What the report suggests',
 possible:'What remains possible',
 negative:'Reported as absent or negative',
 review:'Needs a closer read'
};
const tests=[
 ['EEG',/\b(?:eeg|electroencephalo\w*|epileptiform)\b/i],
 ['ECG',/\b(?:ecg|ekg|electrocardio\w*|qtc|t-wave|st[- ]segment)\b/i],
 ['cardiac',/\b(?:echo(?:cardiogra\w*)?|lvef|ejection fraction|troponin|ef\s*[:=]?\s*\d+(?=%))\b/i],
 ['imaging',/\b(?:ct|mri|pet|x[- ]?ray|radiograph\w*|ultrasound|mammogra\w*|radiology|imaging note)\b/i],
 ['pathology',/\b(?:biopsy|pathology|oncotype|histology|immunohistochemistry)\b/i],
 ['lab',/\b(?:labs?|laboratory|cbc|ha?emoglobin|egfr|mmol\/l|mg\/dl|ng\/ml)\b/i]
];
const impression=/^(?:(?:EEG|ECG|EKG|CT|MRI|X-ray|Ultrasound|Echo)\s+)?(?:findings?|results?|impression|interpretation|conclusion|imaging note|labs?|diagnosis|final diagnosis|observations?)\s*:/i;
const background=/^(?:clinical (?:history|indication|question)|history|indication|reason for (?:exam|study)|technique|comparison|recommendations?|plan|protocol)\s*:/i;
const uncertain=/\b(?:may|might|could|possibly|possible|possibility|questionable|equivocal|indeterminate|uncertain|cannot (?:be )?(?:excluded?|ruled? out)|can not exclude|not excluded|not ruled out|suspicious for|differential|versus|vs|less likely|unlikely|potential(?:ly)?)\b/i;
const suggestive=/\b(?:likely|probable|probably|favou?rs?|suggest(?:s|ive of)?|consistent with|compatible with|presumed)\b/i;
const negative=/\b(?:no|not|without|absent|absence of|negative|neither|denies|free of|ruled out|excluded)\b/i;
const explicit=/\b(?:shows?|reveals?|demonstrates?|identified|seen|observed|measured|noted|recorded|present|detected|reported|positive|normal|abnormal|negative|absent|sinus rhythm)\b|\d\s*(?:%|mm\b|cm\b|ms\b|bpm\b|mmol\/l|mg\/dl|ng\/ml)|\brecurrence score of \d+/i;
const caution=/\b(?:history of|previously|prior study|limited|artifact|artefact|inadequate|non[- ]?diagnostic|unsatisfactory|unable to|recommend\w*|correlate|no change|no interval|not significantly|no significant change|no longer|stable since)\b/i;

function group(quote){
 if(/\b(?:node-negative|[a-z]+-negative|negative for .{1,90} positive|positive .{1,90}negative|no evidence of progression|no evidence of recurrence|no worsening|cannot confirm|not only|no increase|no decrease|no new|no definite|not assessable|not visualized|not seen well|no comparison|no prior|cannot assess|poor quality)\b/i.test(quote))return 'review';
 if(caution.test(quote)||/\b(?:but|however|although|except|whereas)\b/i.test(quote))return 'review';
 const remainder=quote.replace(/\b(?:cannot (?:be )?(?:excluded?|ruled? out)|not excluded|not ruled out|can not exclude)\b/gi,'');
 if(negative.test(remainder)){
  if(!/^(?:(?:findings|impression|results?|interpretation|conclusion|ECG|EEG|CT|MRI|X-ray)\s*:\s*)?(?:no |without |negative for |absence of |neither )/i.test(quote)&&
     !/\b(?:is|was|are|were) (?:negative|absent)[.;]?$/i.test(quote))return 'review';
  if(uncertain.test(quote)||suggestive.test(quote)||/[,;]|\band\b/i.test(quote))return 'review';
  return 'negative';
 }
 if(uncertain.test(quote))return 'possible';
 if(suggestive.test(quote))return 'likely';
 return explicit.test(quote)?'stated':'review';
}

export function reviewReports(input){
 const files=validateDocuments(input);
 const reports=[];
 for(const file of files){
  const types=new Set(),rows=[];
  let partial=false;
  for(const page of file.pages){
   // Do not recover a fragment from a blocked or malformed instruction-bearing page.
   if(assessBuddySafety(page.text).action!=='allow'){partial=true;continue}
   let section='';
   // A line break after a negation must not turn the continuation into a positive finding.
   const joined=page.text.replace(/\b(no(?: evidence of)?|negative for|without|cannot (?:exclude|rule out)|possible|likely|suggestive of|not)[ \t]*\n[ \t]*/gi,'$1 ');
   for(const paragraph of joined.split(/\n+/)){
    const line=paragraph.trim();
    if(background.test(line))section='background';
    if(impression.test(line))section='report';

    for(const quote of line.split(/(?<=[.!?;])\s+/)){
     if(impression.test(quote))section='report';
     if(background.test(quote))section='background';
     if(section==='background'||!quote||quote.includes('?')||/\b(?:rule out|evaluate for|screen for|r\/o|ordered for|scheduled for|if present)\b/i.test(quote)||/^(?:please|can |should |what |how |give |rule out|evaluate for|assess for)/i.test(quote))continue;
     const matched=tests.filter(([,pattern])=>pattern.test(quote));
     if(!section&&!matched.length&&!/\b(?:findings|impression|results?)\s*:/i.test(quote))continue;
     for(const [type] of matched)types.add(type);
     if(quote.length>700||rows.length>=40){partial=true;continue}
     if(!quote.replace(impression,'').trim()||/^(?:ECG|EEG|MRI|CT|X-ray|Lab)\s*(?:report)?\s*:?$/i.test(quote))continue;
     if(!section&&!explicit.test(quote)&&!uncertain.test(quote)&&!suggestive.test(quote)&&!negative.test(quote))continue;
     rows.push({group:group(quote),quote,page:page.number,kind:file.kind||'page'});
    }
   }
  }
  if(rows.length||partial||types.size)reports.push({title:file.title,types:[...types],rows,partial});
 }
 return reports;
}

const drafts={
 ECG:'Quote the reported ECG rhythm, intervals and ST or T-wave changes. Preserve lead names and any uncertainty.',
 EEG:'Quote the EEG background, slowing and epileptiform activity as reported. Keep negative findings and recording limitations separate.',
 cardiac:'List cardiac measurements, units, timing and comparison values exactly as printed. Cite each source.',
 imaging:'Quote the imaging findings and impression separately. Keep size, location, side and comparison dates as reported.',
 pathology:'Quote the pathology findings, biomarkers and scores. Preserve positive and negative markers without inferring stage or treatment.',
 lab:'List lab values with the units and reference ranges shown. Flag missing ranges without inventing them.'
};
export function reportQuestions(reports){
 const types=new Set(reports.flatMap(r=>r.types));
 return [...types].map(t=>drafts[t]).filter(Boolean).concat([
  'Which findings are stated, suggested or only possible? Quote each passage and keep negative findings separate.',
  'What follow-up is explicitly recommended in the report? Cite the passage or say it is not stated.'
 ]);
}

// The local model plans a short two-part query from a closed set. It receives
// only fixed categories and counts. Never render generated prose or give a
// model the power to change findings, submit documents or grant access.
export async function planReview(reports,model=globalThis.LanguageModel){
 const choices=reportQuestions(reports);
 const fallback=[choices[0],choices.at(-1)].join(' ');
 let session;
 try{
  if(!model||await model.availability()!=='available')return fallback;
  const counts=Object.fromEntries(Object.keys(labels).map(k=>[k,0]));
  for(const report of reports)for(const row of report.rows)counts[row.group]++;
  const signal=AbortSignal.timeout(6000);
  session=await model.create({signal});
  const reply=await session.prompt(
   'Select two complementary questions for reviewing written reports. Prefer relevant test details and explicit uncertainty when present. Return only two distinct zero-based indexes as a JSON array. '+
   JSON.stringify({counts,choices}),{signal});
  const ids=JSON.parse(reply);
  if(Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&
    ids.every(i=>Number.isInteger(i)&&i>=0&&i<choices.length))return ids.map(i=>choices[i]).join(' ');
 }catch{/* Unsupported browser, timeout or invalid choice. Use fixed drafts. */}
 finally{session?.destroy?.()}
 return fallback;
}
