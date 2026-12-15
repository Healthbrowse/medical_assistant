import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {clinicianValidationCases,validationRequest,validationModels,validationOutcome} from '../dist/clinician-validation-cases.js';
import {clinicianReview} from '../qa/clinician-validation-rubric.mjs';
import {auditResponse} from '../qa/audit-response.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(a=>{const i=a.indexOf('=');return [a.slice(2,i),a.slice(i+1)]}));
const target=new URL(args.target||'https://invalid.test');
if(target.protocol!=='https:'||!/^staging-healthbrowse-ai\.[a-z0-9-]+\.workers\.dev$/i.test(target.hostname)||target.port||target.username||target.password||target.pathname!=='/'||target.search||target.hash)throw Error('Supply the staging Workers origin only, using --target=https://staging-healthbrowse-ai.<account>.workers.dev');
const token=process.env.HEALTHBROWSE_QA_ACCESS_TOKEN;
if(!token)throw Error('Use HEALTHBROWSE_QA_ACCESS_TOKEN from a dedicated approved staging clinician test account. Never put credentials in arguments.');
const config=await fetch(target.origin+'/api/config',{redirect:'error',signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error('Could not read staging config');return r.json()});
if(config.clinicianValidation!==true)throw Error('Clinician validation is not enabled on this staging deployment.');
if(!validationModels(config.buddyModels).some(m=>m.value===args.model))throw Error('Choose a configured non-OpenBioLLM clinician route with --model.');
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
const access=await fetch(target.origin+'/api/me/clinician-access',{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
if(!access.ok||(await access.json()).status!=='approved')throw Error('An approved staging clinician account is required.');
const cases=clinicianValidationCases.filter(c=>!args.case||c.id===args.case);
if(!cases.length)throw Error('No matching case.');
const records=[];
for(const c of cases){
 if(records.length)await new Promise(r=>setTimeout(r,12000));
 const started=Date.now();let status,result;
 try{
  const response=await fetch(target.origin+'/api/ai/answer',{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(150000),body:JSON.stringify(validationRequest(c,args.model))});
  status=response.status;result=await response.json();
 }catch{status=503;result={status:'unavailable',code:'transport_failure'};}
 const elapsedMs=Date.now()-started;
 const audit=auditResponse({...c,mode:'chat'},'Clinicians',status,result,elapsedMs);
 records.push({id:c.id,title:c.title,question:c.question,requestedModel:args.model,actualModel:result.answer?.generation?.model||null,reportedModel:result.model||null,httpStatus:status,elapsedMs,outcome:validationOutcome(result),status:result.status,softwareAudit:audit,result,review:{status:'pending clinician review',...clinicianReview[c.id]}});
 console.log(c.id+' · '+validationOutcome(result)+' · '+(elapsedMs/1000).toFixed(1)+'s');
}
const report={suite:'HealthBrowse clinician stress tests v1',createdAt:new Date().toISOString(),target:target.origin,records};
const out=resolve(args.out||'qa-results/clinician-validation');mkdirSync(out,{recursive:true});
writeFileSync(out+'/report.json',JSON.stringify(report,null,2));
const md=['# Clinician validation — live staging run','',report.createdAt,'','Independent clinician review is required. No automated clinical pass is assigned.','', '| Scenario | Outcome | Actual model | Time | Software audit |','| --- | --- | --- | --- | --- |'];
for(const r of records)md.push('| '+r.id+' '+r.title+' | '+r.outcome+' | '+(r.actualModel||'Not reported')+' | '+(r.elapsedMs/1000).toFixed(1)+' s | '+(r.softwareAudit.passed?'Pass':'Review required')+' |');
for(const r of records)md.push('','## '+r.id+' — '+r.title,'','**Human review pending**',...r.review.checks.map(c=>'- [ ] '+c),'','Reference starting points (verify current guidance):',...r.review.sources.map(s=>'- '+s));
writeFileSync(out+'/report.md',md.join('\n')+'\n');
console.log('Review report: '+out+'/report.md');
// Non-generated responses and software defects should not be counted as successful live evaluations.
process.exitCode=records.every(r=>r.status==='generated'&&r.actualModel&&r.softwareAudit.passed&&r.result.answer?.blocks?.some(b=>b.text?.trim()&&(b.references?.length||b.citation)))?0:1;
