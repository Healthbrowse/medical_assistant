import {privateUpload,uploadType} from './private-upload.js';
import {renderAnswer} from './answer-view.js';
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
export function imagingPanel(host){
 const panel=el('details',''),form=el('form',''),input=el('input',''),attest=el('input',''),ct=el('input','');
 panel.append(el('summary','Private imaging and reports · MONAI'));
 form.append(el('p','Research use only. Remove identifying metadata, names, dates and burned-in labels before uploading. This workflow has no clinical diagnostic clearance.'));
 const choose=el('label','De-identified report or image (up to 24 MiB) ');
 input.type='file';input.required=true;input.accept='.pdf,.png,.jpg,.jpeg,.nii,.nii.gz,.dcm,.zip';choose.append(input);
 const confirm=el('label',' I verified that this file contains no identifying information.');
 attest.type='checkbox';attest.required=true;confirm.prepend(attest);
 const ctLabel=el('label',' This volume is an abdominal CT with intensities in Hounsfield units.');
 ct.type='checkbox';ctLabel.prepend(ct);ctLabel.hidden=true;
 const submit=el('button','Analyze privately'),feedback=el('p',''),result=el('div','');
 submit.type='submit';feedback.setAttribute('role','status');
 form.append(choose,el('p','For spleen segmentation, use a NIfTI volume or a ZIP of a complete de-identified DICOM CT series. Single slices, PDFs and photos support private review only.'),confirm,ctLabel,submit,feedback,result);
 panel.append(form);host.append(panel);
 let controller;
 function reset(){controller?.abort();controller=null;result.replaceChildren();feedback.textContent='';submit.disabled=false}
 input.onchange=()=>{reset();attest.checked=false;ct.checked=false;ctLabel.hidden=!['application/nifti','application/dicom','application/zip'].includes(uploadType(input.files[0],true));ct.required=!ctLabel.hidden};
 form.onsubmit=async e=>{
  e.preventDefault();reset();
  const file=input.files[0],mime=uploadType(file,true);
  if(!mime||!file.size||file.size>24*1024*1024){feedback.textContent='Choose a supported file up to 24 MiB.';return}
  const run=new AbortController();controller=run;submit.disabled=true;feedback.textContent='Processing on the private research service…';
  try{
   const response=await privateUpload('/api/me/imaging',{body:file,signal:run.signal,headers:{'content-type':mime,'x-deidentified':attest.checked?'yes':'no','x-study':ct.checked?'abdominal-ct':'document'}});
   const {id,result:data}=await response.json();if(run.signal.aborted)return;
   if(data.kind==='spleen_ct'){result.append(el('strong','MONAI spleen CT segmentation v'+data.version),el('p','Predicted mask volume: '+data.volumeMl.toLocaleString()+' mL (resampled grid). Review segmentation quality independently.'),el('p',data.volumeMl===0?'The model labeled no measurable spleen volume. An empty mask cannot establish that the spleen is absent.':'This estimate counts the volume of voxels the model labeled as spleen. It does not establish whether the spleen is enlarged.'));}
   else if(data.kind==='ct_slice')result.append(el('p','Single CT slice accepted. A complete CT series is required for a volume measurement.'));
   else result.append(el('p','Private '+(data.kind==='report'?'report':'image')+' review · '+data.pages+' page(s).'+(data.terms.length?' Recognized terms: '+data.terms.join(', ')+'.':'')+' No segmentation was run.'));
   const explain=el('button','Explain the method with cited literature');explain.type='button';
   result.append(explain);feedback.textContent='Research output only.';
   explain.onclick=async()=>{
    explain.disabled=true;feedback.textContent='Checking the literature…';
    try{
     const reply=await (await privateUpload('/api/me/imaging/explain',{signal:run.signal,headers:{'x-study-id':id}})).json();
     if(run.signal.aborted)return;
     if(reply.answer)renderAnswer(result,reply.answer);
     for(const source of reply.imagingSources||[]){
      const links=el('section','');links.append(el('strong',source.name));
      if(!source.items.length)links.append(el('p',source.available?'No matching public records.':'Source temporarily unavailable.'));
      for(const item of source.items){const link=el('a',item.title);link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';const line=el('p','');line.append(link);links.append(line)}
      result.append(links);
     }
     feedback.textContent=(reply.model?'Explanation model: '+reply.model+'. ':'')+(reply.message||reply.error||'Literature review complete.')+' The model receives only a general question about the method.';
    }catch(error){if(!run.signal.aborted){explain.disabled=false;feedback.textContent=error.message}}
   };
  }catch(error){if(!run.signal.aborted)feedback.textContent=error.message}
  finally{if(!run.signal.aborted)submit.disabled=false}
 };
 return enabled=>{host.hidden=!enabled;if(!enabled){reset();form.reset();ctLabel.hidden=true;ct.required=false;panel.open=false}};
}
