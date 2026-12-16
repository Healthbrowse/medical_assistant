import {accountRequest,publicConfig} from './account-client.js';
import {classify,sensitive,privacyNotice,guidelineQuery,gloss} from './advisory.js';
import {requestSynthesis} from './model-client.js';
import {inspectQuery} from './clinical-engine.js';
import {scores,explainScore} from './scores.js';

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',className:'act',onclick});
export const pilot=()=>publicConfig?.hospitalPilot===true;
export function track(q,clinical,action='lookup',ms=0){
 if(!pilot())return;
 const body={...classify(q,clinical,inspectQuery(q)==='emergency'),clinical,action,
  guideline:guidelineQuery(q),ms:Math.min(180000,Math.max(0,Math.round(ms)))};
 void accountRequest('/api/me/advisory',{method:'POST',body}).catch(()=>{});
}
export function intercept(q,clinical){
 if(!sensitive(q)&&inspectQuery(q)!=='private')return '';
 track(q,clinical,'blocked');
 return inspectQuery(q)==='emergency'?'Please seek local emergency help now. Do not wait for a search.':privacyNotice;
}
function panel(title){
 const dialog=node('dialog');dialog.className='advisory-panel';
 const content=node('section');
 dialog.append(button('Close',()=>dialog.close()),node('h2',title),content);
 dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();return content;
}
async function metrics(){
 const p=panel('Hospital pilot · past 30 days · IST');
 try{
  const d=await accountRequest('/api/me/advisory');
  for(const [key,v] of Object.entries({'Ward lookup mean (seconds)':d.meanMs===null?'—':(d.meanMs/1000).toFixed(1),
   'Ward lookups':d.ward,'Education drafts':d.sheets,'Guideline requests':d.checks,'Protocol reviews confirmed':d.completed,'Scores calculated':d.scores,
   'Screened queries':d.lookups+d.blocked,'Flagged inputs':d.blocked,'Identifier screen pass (%)':d.screenPass??'—'}))
   p.append(node('p',key+' · '+v));
  p.append(node('small','Client reports include unsuccessful requests. Pass rate cannot establish de-identification. Check adherence and consent separately.'),
   node('h3','Lookup patterns · groups of five or more'));
  for(const [k,n] of Object.entries(d.trends))p.append(node('p',k.replaceAll('_',' ')+' · '+n));
 }catch{p.textContent='Pilot data is available to designated reviewers only. Please check access or try later.'}
}

function calculator(name){
 const p=panel(name),[url,fields]=scores[name],link=node('a','Check component criteria ↗');
 Object.assign(link,{href:url,target:'_blank',rel:'noopener noreferrer'});
 p.append(node('p','Training only. Use the linked criteria for each component. Please leave unknowns blank. Never delay urgent care for a score.'),link);
 const out=node('output');
 out.setAttribute('aria-atomic','true');
 const selects=fields.map(([label,values])=>{
  const l=node('label',label+' '),select=node('select');
  select.add(new Option('Unknown',''));
  values.forEach(v=>select.add(new Option(v+' points',String(v))));
  select.onchange=()=>{out.textContent=''};l.append(select);p.append(l);return select;
 });
 p.append(button('Calculate',()=>{
  const result=explainScore(name,selects.map(x=>x.value));
  if(!result){
   out.textContent='A total requires all components. Leave unknowns blank until verified.';
   return;
  }
  out.replaceChildren(node('strong',name+' · '+result.points+(result.points===1?' point':' points')),
   node('span',result.meaning),
   node('span',result.contributors.length?'Points from '+result.contributors.join(', ')+'.':'All components scored zero.'));
  out.scrollIntoView({block:'nearest'});
  track(name,true,'score');
 }),out);
}

const questions=['What will this help us find out or treat?','What other options do I have?','What should I do about food and medicines beforehand?','When should I call for help, and whom should I call?'];
async function explain(p,topic,deck){
 p.replaceChildren();
 const sheet=Boolean(deck);
 if(!topic||topic.length>160||sensitive(topic)||inspectQuery(topic)!=='ok'){
  const emergency=inspectQuery(topic)==='emergency';
  p.textContent=emergency?'Please seek local emergency help now.':privacyNotice+' Please use a short public medical term.';
  track(topic,sheet,'blocked');return;
 }
 if(/^cag$/i.test(topic)){
  p.append(node('p','CAG can have different meanings. Do you mean coronary angiography?'),
   button('Yes, coronary angiography',()=>explain(p,'coronary angiography (CAG)',deck)),
   node('p','Otherwise, please enter the full name from your doctor.'));
  return;
 }
 if(/^ercp$/i.test(topic))topic='endoscopic retrograde cholangiopancreatography (ERCP)';
 const q='My doctor recommended '+topic+'. '+(sheet?'Explain discharge and follow-up for '+deck.title+'. ':'')+
  'What is it, why is it recommended, and what happens before, during and after?';
 const start=performance.now();
 p.textContent='Buddy is checking sources…';
 try{
  const result=await requestSynthesis({topic,query:topic,role:'General reader',
   answerSummary:sheet?deck.blocks[0].text.slice(0,550):''},q,{mode:'chat',deck:0});
  if(!p.isConnected)return;
  const blocks=result.answer?.blocks?.filter(b=>b.references?.some(r=>/^https?:\/\//.test(r.url)))||[];
  if(!['generated','sourced'].includes(result.status)||!blocks.length||(sheet&&result.status!=='generated')){
   p.textContent=result.answer?.safety?result.answer.text:'I couldn’t verify enough information. Please check the exact term with your care team.';return;
  }
  p.replaceChildren(node('h3',topic));
  if(sheet)p.prepend(node('strong',publicConfig.hospitalName+' · '+deck.title),node('p','Education draft for clinician review. Your care team must confirm your discharge plan. This sheet cannot replace consent.'));
  const group=[[],[],[]];
  for(const b of blocks){
   const i=/^(before|during|after|what to expect)|\b(recovery|preparation|ana?esthesia|minutes|fasting|discharge|follow.up)\b/i.test(b.text)?2:
     /^why|\b(used to|ordered|reason|rule out|look for|detect|diagnose)\b/i.test(b.text)?1:0;
   group[i].push(b);
  }
  ['What it is','Why doctors recommend it','Before, during and after'].forEach((title,i)=>{
   p.append(node('h4',title));
   if(!group[i].length)p.append(node('p','Please ask your care team. I couldn’t verify this part.'));
   for(const b of group[i]){
    p.append(node('p',gloss(b.text)));
    for(const r of b.references)if(/^https?:\/\//.test(r.url))
     p.append(Object.assign(node('a',(r.title||'Source')+' ↗ '),{href:r.url,target:'_blank',rel:'noopener noreferrer'}));
   }
  });
  p.append(node('h4','Questions to ask your doctor'));
  for(const question of questions)p.append(node('p','• '+question));
  if(sheet){
   p.append(node('h4','Before leaving hospital'),node('p','Ask the team to confirm your medicines, home care, warning signs and follow-up date. Repeat the plan in your own words so they can check it with you.'));
   p.append(button('Print review copy',()=>window.print()));
   track(q,true,'sheet');
  }
 }catch{p.textContent='I’m sorry, this check didn’t finish. Please try again.'}
 finally{if(!sheet)track(q,false,'lookup',performance.now()-start)}
}
export function reviewButton(){
 return button('Review against protocol',()=>{
  const p=panel('Guideline review');
  p.append(node('p','Please open the current hospital protocol or relevant published guidance. Escalate any uncertainty to your supervisor.'),
   Object.assign(node('a','ICMR treatment workflows ↗'),{href:'https://www.icmr.gov.in/standard-treatment-workflows-stws',target:'_blank',rel:'noopener noreferrer'}));
  const checks=['I checked the source date and applicable population.','I compared the suggested plan with the protocol.','I reviewed exceptions, contraindications and escalation needs.'].map(text=>{
   const box=Object.assign(node('input'),{type:'checkbox'}),label=node('label',text);
   label.prepend(box);p.append(label);return box;
  });
  const save=button('Confirm review',async()=>{
   save.disabled=true;
   try{
    await accountRequest('/api/me/advisory',{method:'POST',body:{...classify('protocol',true),clinical:true,action:'checked',guideline:true,ms:0}});
    p.textContent='Review submitted. This records completion only.';
   }catch{save.textContent='Could not submit. Please retry.';save.disabled=false}
  });
  save.disabled=true;p.append(save);
  for(const box of checks)box.onchange=()=>{save.disabled=!checks.every(x=>x.checked)};
 });
}
export function sheetButton(topic,deck){
 return button('Create discharge explainer',()=>explain(panel('Procedure & discharge education'),topic,deck));
}
export function toolsFor(clinical,ask){
 const box=node('div');box.className='advisory-tools';
 if(clinical){
  const details=node('details');details.append(node('summary','Clinicians · Ward checks & viva'));
  for(const name of Object.keys(scores))details.append(button(name,()=>calculator(name)));
  for(const prompt of ['Differential checklist','ICMR or AIIMS guideline check','Drug dosing and renal adjustment','Viva and case presentation'])
   details.append(button(prompt,()=>ask(prompt+' for ')));
  box.append(details);
 }else box.append(button('Understand What My Doctor Recommended',()=>{
  const p=panel('Understand your doctor’s recommendation'),field=node('textarea'),out=node('article');
  field.maxLength=160;field.placeholder='Test, diagnosis or procedure only, e.g. MRI with contrast';
  field.setAttribute('aria-label','Medical term');out.setAttribute('aria-live','polite');
  const go=button('Explain in everyday words',async()=>{go.disabled=true;try{await explain(out,field.value.trim())}finally{go.disabled=false}});
  p.append(node('p','Leave out personal details. For CAG, please confirm you mean coronary angiography.'),field,go,out);
  field.focus();
 }));
 if(pilot())box.append(node('small','Temporary pilot · public topics only · aggregate usage counts'),button('Pilot metrics',metrics));
 return box;
}
