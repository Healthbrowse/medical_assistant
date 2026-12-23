export const modalities=['CT','MRI','X-ray','Ultrasound','Mammography','PET/CT','PET','Nuclear medicine','Fluoroscopy','Other / Unknown'];
export const sites=['Thoracic / Lung','Breast / Axilla','Brain / CNS','Head and neck','Abdomen / Liver','Pelvis','Bone / Soft tissue','Skin','Cardiac / Vascular','Spine','Kidney / Urinary','Musculoskeletal','Whole body','Other / Unknown'];
export const sections={deep:'Deep findings · central zone',superficial:'Superficial findings · outer band',indeterminate:'Idiopathic / indeterminate findings',result:'Result'};
export const notice='Synthetic teaching example · Unverified single-frame review. No diagnosis, staging or treatment decisions.';
export function validDraft(value){
 return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===4&&
  Object.keys(sections).every(key=>typeof value[key]==='string'&&value[key].trim()&&value[key].length<=1000&&!/[\u0000-\u0008\u000b-\u001f]/.test(value[key]));
}
