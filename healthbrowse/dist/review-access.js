export function mobileReviewDevice(device){
 return device?.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(device?.userAgent||'')||
  (device?.platform==='MacIntel'&&device.maxTouchPoints>1);
}

export function reviewIssue(error){
 if(error?.moduleFailed)return {message:'The local review panel failed to load. Refresh this page and retry.'};
 if(error?.status===401)return {message:'Your session expired. Sign in again.',href:'/account.html',label:'Sign in'};
 if(error?.status===403&&error.reason==='credentials')return {
  message:'Local review requires a current approved registration and licensing authority. Check your imaging credentials before submitting any new application.',
  href:'/account.html#clinician-access',label:'Manage clinician access'
 };
 if(error?.status===403&&error.reason==='agreement')return {agreement:true,message:'Review the research-use agreement to continue.'};
 if(error?.status===403)return {message:'This workspace denied access. Reopen the research desk and check your account.'};
 if(error?.status===409)return {message:'Refresh the page to review the current agreement.'};
 if(error?.status===404)return {message:'Local review is unavailable on this deployment. Open the staging research desk.'};
 if(error?.name==='TimeoutError')return {message:'The access check timed out. Check your connection and retry.'};
 return {message:'The research service could not complete the access check. Retry shortly.'};
}
