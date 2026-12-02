import {privateUpload,uploadType} from './private-upload.js';
const base='/api/me/clinician-access';

export function licenseDropzone(form){
 const zone=document.createElement('label'),input=document.createElement('input'),status=document.createElement('p');
 zone.className='license-upload';zone.append('Professional license · drop a PDF, JPG or PNG here, or choose a file (up to 4 MiB).');
 input.type='file';input.accept='.pdf,.jpg,.jpeg,.png';input.required=true;zone.append(input);
 status.setAttribute('role','status');form.append(zone,status);
 let generation=0,selected=null,proof=null;
 async function scan(file){
  const version=++generation;proof=null;selected=null;
  const type=uploadType(file);
  if(!type||file.size===0||file.size>4*1024*1024){input.value='';status.textContent='Choose a PDF, JPG or PNG up to 4 MiB.';return}
  status.textContent='Reading the license privately…';
  const before=Object.fromEntries(new FormData(form));
  try{
   const data=await (await privateUpload(base+'/license-scan',{body:file,headers:{'content-type':type},signal:AbortSignal.timeout(38000)})).json();
   if(version!==generation||!form.isConnected)return;
   selected=file;proof=data.proof;
   for(const key of ['fullName','authority','registration']){
    const field=form.elements.namedItem(key);
    if(field.value===before[key]&&data.fields[key])field.value=data.fields[key];
   }
   status.textContent='Check the extracted details and complete or correct any fields below.';
  }catch(error){if(version===generation)status.textContent=error.message+' Select a file to retry.'}
 }
 input.onchange=()=>{if(input.files[0])void scan(input.files[0])};
 zone.ondragover=e=>e.preventDefault();
 zone.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length===1){input.files=e.dataTransfer.files;void scan(input.files[0])}};
 return async revision=>{
  if(!proof||!selected||selected!==input.files[0])throw Error('Select a license and wait for the private scan to finish.');
  const body=new FormData(form);body.set('license',new Blob([selected],{type:uploadType(selected)}),'license');body.set('proof',proof);body.set('revision',String(revision));
  await privateUpload(base,{body});
 };
}
export async function downloadLicense(id){
 const response=await privateUpload(base+'/licenses/'+encodeURIComponent(id),{method:'GET'});
 const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download='professional-license.'+({'image/png':'png','image/jpeg':'jpg','application/pdf':'pdf'}[blob.type]||'bin');
 link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
