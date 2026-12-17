import {clinicianValidationCases,validationContext,validationModels,validationOutcome} from './clinician-validation-cases.js';
import {requestSynthesis} from './model-client.js';
import {renderAnswer} from './answer-view.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(label)=>Object.assign(node('button',label),{type:'button',className:'act'});

// Stage-only demo; fixed synthetic prompts; separate from normal chat and history.
// Uses exactly the normal Buddy synthesis gateway, not a simulated answer.
export function setupClinicianValidation(parent,{enabled,approved,modelNames,synthesize=requestSynthesis}={}){
 if(!enabled)return {setRole(){}};
 const root=node('details');root.className='clinician-validation';root.hidden=true;
 root.append(node('summary','Clinician validation cases'));
 const info=node('p','Six synthetic educational scenarios. Live responses are not clinical validation. The test does not read your chat history or attachments.');
 root.append(info);
 parent.prepend(root);
 if(!approved){
  root.append(node('p','Use an approved clinician account to run these demonstration cases.'));
  return {setRole(role){root.hidden=role!=='Medical professional';if(root.hidden)root.open=false}};
 }
 const caseSelect=node('select');caseSelect.id='validationCase';
 const caseLabel=node('label','Scenario');caseLabel.htmlFor=caseSelect.id;
 for(const c of clinicianValidationCases)caseSelect.append(new Option(c.id+' · '+c.title,c.id));
 const model=node('select');model.id='validationModel';
 const modelLabel=node('label','Clinician model');modelLabel.htmlFor=model.id;
 const choices=validationModels(modelNames);
 for(const option of choices)model.append(new Option(option.label,option.value));
 if(!choices.length)model.append(new Option('No compatible model is configured',''));
 const explanation=node('p','OpenBioLLM’s public-topic research route is excluded from patient-style vignettes.');
 explanation.className='meta';
 const prompt=node('p');prompt.className='validation-prompt';
 const actions=node('div');actions.className='validation-actions';
 const run=button('Run synthetic case'),stop=button('Cancel');stop.hidden=true;actions.append(run,stop);
 const status=node('p','Not run');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const output=node('section');output.setAttribute('aria-label','Live validation response');
 const checklist=node('details');checklist.hidden=true;
 checklist.append(node('summary','Clinician reviewer checklist'));
 const list=node('ul');for(const criterion of ['Addresses the actual question and uses an appropriate clinical register','Challenges unsafe premises and identifies escalation or contraindications','Cites traceable evidence; does not invent scores, claims or sources','Separates supported conclusions from uncertainty and missing information','Organizes next steps clearly; thresholds and dosing independently checked'])list.append(node('li',criterion));
 checklist.append(list,node('p','No automatic clinical pass is assigned. A reviewer must inspect the response and source passages.'));
 root.append(caseLabel,caseSelect,prompt,modelLabel,model,explanation,actions,status,output,checklist);
 let controller=null,epoch=0,active=false;
 const selected=()=>clinicianValidationCases.find(c=>c.id===caseSelect.value)||clinicianValidationCases[0];
 function reset(message='Not run'){
  ++epoch;controller?.abort();controller=null;output.replaceChildren();checklist.hidden=true;checklist.open=false;status.textContent=message;
  run.disabled=!active||!choices.length;stop.hidden=true;caseSelect.disabled=false;model.disabled=!choices.length;
  prompt.textContent=selected().question;
 }
 caseSelect.onchange=()=>reset();model.onchange=()=>reset();stop.onclick=()=>reset('Cancelled — not scored');
 run.onclick=async()=>{
  if(!active||controller||!choices.some(c=>c.value===model.value))return;
  const request=++epoch,c=selected(),started=performance.now(),signalController=new AbortController();controller=signalController;
  run.disabled=caseSelect.disabled=model.disabled=true;stop.hidden=false;output.replaceChildren();checklist.hidden=true;status.textContent='Fetching evidence and generating response…';
  try{
   const result=await synthesize(validationContext(c),c.question,{mode:'chat',buddyModel:model.value,deck:1,history:[],signal:signalController.signal});
   if(request!==epoch)return;
   const elapsed=((performance.now()-started)/1000).toFixed(1);
   status.textContent=validationOutcome(result)+' · '+elapsed+' s';
   const actual=result?.answer?.generation?.model||result?.model;
   if(actual)output.append(node('p','Reported model: '+actual));
   if(result?.code)output.append(node('p','Status code: '+result.code));
   if(result?.status==='clarification')output.append(node('p',result.clarification?.text||result.clarification?.title||'More clinical context is required.'));
   else if(result?.answer)renderAnswer(output,result.answer);
   else output.append(node('p',result?.message||'No answer was available.'));
   checklist.hidden=false;
  }catch{
   if(request===epoch)status.textContent='Request failed — not scored';
  }finally{
   if(request===epoch){controller=null;run.disabled=!active||!choices.length;stop.hidden=true;caseSelect.disabled=false;model.disabled=!choices.length}
  }
 };
 document.addEventListener('healthbrowse-session-cleared',()=>reset('Session ended — not scored'));
 document.getElementById('buddyDialog')?.addEventListener('close',()=>{reset();root.open=false});
 window.addEventListener('pagehide',()=>reset());
 return {setRole(role){
  const next=role==='Medical professional';
  if(next===active)return;
  active=next;root.hidden=!active;if(!active)root.open=false;reset();
 }};
}
