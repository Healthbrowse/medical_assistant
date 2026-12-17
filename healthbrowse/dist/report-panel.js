import {labels,reviewReports,reportQuestions,planReview} from './report-review.js';
const el=(name,text='')=>Object.assign(document.createElement(name),{textContent:text});

// A local review never submits a prompt, starts a network request or writes a transcript.
export function reportPanel(files,composer,onDraft=()=>{}){
 let reports;
 try{reports=reviewReports(files)}catch{return null}
 if(!reports.length)return null;
 const panel=el('details');panel.className='report-summary';panel.open=true;
 panel.append(el('summary','Written report review'),el('p','These excerpts reflect report wording, not a diagnosis or probability. Check the full report. Images and waveforms are not interpreted.'));
 const location={page:'Page',slide:'Slide',section:'Section'};
 for(const report of reports){
  const heading=el('strong');
  heading.append(el('span','Document'),document.createTextNode(' '+report.title.split(' ')[1]));
  panel.append(heading);
  if(report.partial)panel.append(el('p','Some text was skipped. Read the complete original before relying on any excerpt.'));
  if(!report.rows.length)panel.append(el('p','No usable findings. Add the written report or check the extracted text.'));
  for(const [key,label] of Object.entries(labels)){
   const rows=report.rows.filter(r=>r.group===key);
   if(!rows.length)continue;
   panel.append(el('h4',label));
   for(const row of rows){
    const quote=el('blockquote',row.quote);quote.translate=false;
    const source=el('small');source.append(el('span',location[row.kind]),document.createTextNode(' '+row.page));
    panel.append(quote,source);
   }
  }
 }
 if(!reports.some(r=>r.rows.length))return panel;
 panel.append(el('h4','Prepare a question'),el('small','Choose a draft, edit it and send when ready.'));
 const feedback=el('p');feedback.setAttribute('role','status');
 let draft='';
 function insert(question){
  if(composer.value.trim()&&composer.value!==draft){
   feedback.textContent='Keep or clear your current question before selecting a draft.';return;
  }
  draft=question;composer.value=question;feedback.textContent='';
  onDraft();composer.dispatchEvent(new Event('input',{bubbles:true}));composer.focus();
 }
 const prepare=el('button','Draft a combined question');prepare.type='button';
 prepare.onclick=async()=>{
  const before=composer.value;
  prepare.disabled=true;
  try{
   const question=await planReview(reports);
   if(panel.isConnected&&composer.value===before)insert(question);
  }finally{prepare.disabled=false}
 };
 panel.append(prepare);
 for(const question of reportQuestions(reports)){
  const button=el('button',question);button.type='button';
  button.onclick=()=>insert(question);
  panel.append(button);
 }
 panel.append(feedback);
 return panel;
}
