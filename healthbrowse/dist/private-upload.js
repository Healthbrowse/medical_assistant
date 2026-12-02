import {getAccessToken} from './account-client.js';

export async function privateUpload(path,{method='POST',body,headers={},signal}={}){
 if(!path.startsWith('/api/me/')||new URL(path,location.origin).origin!==location.origin)throw Error('Invalid account endpoint.');
 const token=await getAccessToken();if(!token)throw Error('Sign in to continue.');
 const response=await fetch(path,{method,body,headers:{...headers,Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal});
 if(!response.ok){
  const data=await response.json().catch(()=>({}));throw Error(data.error||'Research request unavailable.');
 }
 return response;
}
export function uploadType(file,imaging=false){
 const extension=file?.name.toLowerCase().split('.').pop();
 const common={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png'};
 return common[extension]||(imaging&&({dcm:'application/dicom',nii:'application/nifti',zip:'application/zip'}[extension]||(/\.nii\.gz$/i.test(file?.name)&&'application/nifti')))||null;
}
