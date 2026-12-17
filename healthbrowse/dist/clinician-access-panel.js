import {authorityFor,authorities} from './licensing-authorities.js';
import {licenseDropzone,downloadLicense} from './clinician-license.js';
import {accountRequest} from './account-client.js';

const base='/api/me/clinician-access';
const messages={
 none:'Request access to use clinician models in Medical Browser and Buddy.',
 pending:'Your request is awaiting review. A designated HealthBrowse reviewer must verify your registration before you can use clinician models.',
 approved:'You have clinician research access. Open the research desk and choose Clinicians.',
 denied:'Your request was declined. You can submit corrected registration details.',
 revoked:'Your access was revoked. You can request a new review.'
};
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
function action(label,run){
 const button=node('button',label);
 button.type='button';button.onclick=run;
 return button;
}

export function loadClinicianPanel(host,enabled,userId){
 host.replaceChildren();host.hidden=!enabled;
 if(!enabled)return;
 // Each sign-in gets its own DOM subtree. Stale replies cannot update a new user's panel.
 const root=node('div'),notice=node('p'),own=node('div'),reviews=node('section');
 notice.setAttribute('role','status');
 host.append(root);root.append(node('h3','Clinician research access'),notice,own,reviews);
 async function load(){
  own.replaceChildren();reviews.replaceChildren();notice.textContent='Checking access…';
  try{
   const state=await accountRequest(base);
   if(!root.isConnected)return;
   notice.textContent=state.reviewerSetupRequired?'Your request is saved. A HealthBrowse administrator needs to designate another account to review it.':messages[state.status];
   const canApply=['none','denied','revoked'].includes(state.status)||state.needsImagingCredentials;
   if(canApply&&state.licenseUploadsAvailable===false){
    own.append(node('p','License uploads are temporarily unavailable. Applications will open when the private verification service is connected.'));
   }else if(canApply){
    const form=node('form');
    if(state.needsImagingCredentials)form.append(node('p','To add private imaging to your existing grant, submit your license for review. Submitting pauses clinician research access until a reviewer approves your credentials.'));
    form.append(node('p','Use the details on your public professional register. These are visible to HealthBrowse reviewers. Do not enter patient information.'));
    const submitLicense=licenseDropzone(form);
    for(const [name,title,limit] of [['fullName','Registered professional name',100],['authority','Licensing authority and jurisdiction',120],['registration','Professional registration number',64]]){
     const label=node('label',title),input=node('input');
     Object.assign(input,{name,required:true,minLength:2,maxLength:limit});
     if(name==='authority'){
      const options=node('datalist');options.id='licensingAuthorities';
      for(const a of authorities)options.append(new Option(a.label,a.label));
      input.setAttribute('list',options.id);form.append(options);
      label.append(node('small','Choose your exact issuing authority or enter the full council, state and country for manual review.'));
     }
     label.append(input);form.append(label);
    }
    const submit=node('button','Request clinician access');submit.type='submit';form.append(submit);own.append(form);
    form.onsubmit=async event=>{
     event.preventDefault();submit.disabled=true;
     try{
      await submitLicense(state.revision);
      await load();
     }catch(error){notice.textContent=error.message;submit.disabled=false;}
    };
   }else if(state.status==='pending')own.append(action('Refresh status',load));
   if(state.reviewer)setupReviews(reviews,userId);
   const target=location.hash==='#clinician-review'?reviews:location.hash==='#clinician-access'?root:null;
   const heading=target?.querySelector('h3');
   if(heading){heading.tabIndex=-1;heading.focus()}
  }catch(error){notice.textContent=error.message;own.append(action('Retry access check',load));}
 }
 void load();
}

function setupReviews(root,userId){
 const status=node('p'),filter=node('select'),list=node('div'),next=action('Load more',()=>refresh(cursor));
 status.setAttribute('role','status');next.hidden=true;
 filter.setAttribute('aria-label','Filter clinician requests');
 filter.add(new Option('Pending requests','pending'));filter.add(new Option('Approved accounts','approved'));
 root.append(node('h3','Review clinician access'),node('p','Confirm the applicant’s identity and current registration against the licensing authority before approving.'),filter,action('Refresh list',()=>refresh()),status,list,next);
 let generation=0,cursor=null;
 async function refresh(after=null){
  const version=++generation;
  if(!after)list.replaceChildren();next.hidden=true;status.textContent='Loading…';
  try{
   const params=new URLSearchParams({status:filter.value});if(after)params.set('after',after);
   const data=await accountRequest(base+'/reviews?'+params);
   if(version!==generation||!root.isConnected)return;
   for(const entry of data.items){
    const row=node('article');row.className='row';
    row.append(node('strong',entry.fullName||entry.email),node('p',[entry.email,entry.authority,entry.registration].filter(Boolean).join(' · ')));
    if(entry.status==='pending'){
     const authority=authorityFor(entry.authority);
     if(authority){
      const link=node('a','Check official register ↗');
      link.href=authority.url;link.target='_blank';link.rel='noopener noreferrer';row.append(link);
     }
     const note=entry.duplicateRegistration?'Registration also appears on another application. Check identity and registration manually.':
      !entry.hasLicense?'No licence scan on file. Request documentation before approval.':
      'Scan received. Verify identity and current registration with the issuing authority.';
     row.append(node('small',note));
    }
    if(entry.hasLicense)row.append(action('Download license for verification',async()=>{try{await downloadLicense(entry.id)}catch(error){status.textContent=error.message}}));
    if(entry.id===userId)row.append(node('small','Another reviewer must decide your own access.'));
    else for(const [decision,label] of (entry.status==='pending'?[['approved','Approve'],['denied','Decline']]:[['revoked','Revoke access']])){
     row.append(action(label,async()=>{
      if(!window.confirm(label+' for '+entry.email+'?'))return;
      for(const button of row.querySelectorAll('button'))button.disabled=true;
      try{
       await accountRequest(base+'/reviews/'+entry.id,{method:'POST',body:{decision,revision:entry.revision}});
       if(version===generation)await refresh();
      }catch(error){if(version===generation){status.textContent=error.message;for(const button of row.querySelectorAll('button'))button.disabled=false;}}
     }));
    }
    list.append(row);
   }
   cursor=data.next;next.hidden=!cursor;status.textContent=list.children.length?'':'No accounts in this list.';
  }catch(error){if(version===generation){status.textContent=error.message;next.hidden=!after;}}
 }
 filter.onchange=()=>refresh();void refresh();
}
