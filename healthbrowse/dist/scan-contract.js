export const modalities=['CT','MRI','X-ray','Ultrasound','Mammography','PET/CT','PET','Nuclear medicine','Fluoroscopy','Other / Unknown'];
export const sites=['Thoracic / Lung','Breast / Axilla','Brain / CNS','Head and neck','Abdomen / Liver','Pelvis','Bone / Soft tissue','Skin','Cardiac / Vascular','Spine','Kidney / Urinary','Musculoskeletal','Whole body','Other / Unknown'];
export const sections={deep:'Deep findings · central zone',superficial:'Superficial findings · outer band',indeterminate:'Idiopathic / indeterminate findings',result:'Result'};
export const notice='Synthetic teaching example · Unverified single-frame review. No diagnosis, staging or treatment decisions.';
export function validDraft(value){
 return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===4&&
  Object.keys(sections).every(key=>typeof value[key]==='string'&&value[key].trim()&&value[key].length<=1000&&!/[\u0000-\u0008\u000b-\u001f]/.test(value[key]));
}

export const scanErrors={
 incomplete:'The model returned an incomplete review. Try again or set the modality and site manually.',
 withheld:'The review was withheld by safety checks. Verify the synthetic frame and labels before retrying.',
 timeout:'The review timed out. Try again in a moment.'
};
export function scanErrorMessage(error){
 if(error?.status===502&&Object.values(scanErrors).includes(error.message))return error.message;
 switch(error?.status){
  case 401:return 'Sign in again and reopen the agent.';
  case 403:case 409:return 'Clinician access changed. Reopen the agent.';
  case 400:case 413:case 415:case 422:return 'The preview was rejected. Try a smaller supported synthetic image.';
  case 429:return 'Hourly review limit reached. Try again later.';
  case 504:return scanErrors.timeout;
  case 502:case 503:return 'Hosted review is unavailable. Try again later.';
  default:return 'Review could not finish. Check your connection and reopen the agent.';
 }
}
