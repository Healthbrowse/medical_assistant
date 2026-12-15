import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clinicalBuddyPrompt, compactClinicalBuddyPrompt, clinicalPromptVersion} from '../server/clinical-prompt.mjs';
import {openBioPrompt} from '../server/openbiollm.mjs';

test('clinician voice emphasizes the decision and calibrated confidence without impersonation',()=>{
 for(const policy of [clinicalBuddyPrompt,compactClinicalBuddyPrompt]){
  assert.match(policy,/bottom line/);
  assert.match(policy,/decision-changing/);
  assert.match(policy,/specific uncertainty/);
  assert.match(policy,/invented (first-person )?clinical experience/);
  assert.match(policy,/not a physician/);
 }
 const reference=readFileSync(new URL('../docs/clinical-buddy-prompt.md',import.meta.url),'utf8');
 assert(reference.includes(clinicalBuddyPrompt));
 assert(reference.includes(compactClinicalBuddyPrompt));
 assert(reference.includes('**Prompt version:** '+clinicalPromptVersion));
});

test('OpenBioLLM uses a brief clinician voice within its byte budget and preserves review rules',()=>{
 const source={id:'S1',text:'A cohort study reported a difference in its measured outcome.',sourceType:'research abstract'};
 const messages=[{role:'system',content:''},{role:'user',content:JSON.stringify({question:'What did the study find?',evidence:[source]})}];
 const schema={properties:{answer:{},deckClaims:{}}};
 const prompt=openBioPrompt(messages,schema);
 assert.match(prompt,/AI clinical colleague/);
 assert.match(prompt,/bottom line/);
 assert.match(prompt,/Use only supplied passages/);
 assert.match(prompt,/Do not infer doses, individual diagnoses or recommendations/);
 assert.match(prompt,/empty answer for insufficient evidence/);
 assert.match(prompt,/Leave deckClaims empty/);
 assert.ok(new TextEncoder().encode(prompt).length<=3600);
 assert.equal(JSON.parse(prompt.split('\n').at(-1)).passages[0].text,source.text);
 const review=openBioPrompt([messages[0],{role:'user',content:JSON.stringify({question:'What did the study find?',claims:[{id:'C1',text:source.text}],sources:[source]})}],{properties:{}});
 assert.match(review,/Audit each claim/);
 assert.match(review,/Withhold uncertain or conflicting claims/);
 assert.doesNotMatch(review,/AI clinical colleague/);
});
