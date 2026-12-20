import {authStorageKey,createAuthStorage} from './session-storage.js';
import {authStartupTimeoutError} from './auth-startup-wait.js';
let pendingClient;
// The desk loads after session initialization and reuses this public bootstrap response.
export let publicConfig;
const configError='Sign-in is currently unavailable. Please try again later.';
const configurationError=code=>Object.assign(new Error(configError),{code});
function configurationCode(config){
  for(const [field,status] of [['url',config?.authConfig?.urlStatus],['key',config?.authConfig?.keyStatus]])
    if(status==='missing'||status==='invalid')return 'auth_'+field+'_'+status;
  return !config?.supabaseUrl?'auth_url_missing':'auth_key_missing';
}

export function publicAuthConfig(config) {
  if(!config?.supabaseUrl||!config?.supabaseAnonKey)throw configurationError(configurationCode(config));
  if(typeof config.supabaseUrl!=='string')throw configurationError('auth_url_invalid');
  if(typeof config.supabaseAnonKey!=='string')throw configurationError('auth_key_invalid');
  let url;try{url=new URL(config.supabaseUrl)}catch{throw configurationError('auth_url_invalid')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||
      (url.protocol!=='https:'&&!(local&&url.protocol==='http:')))throw configurationError('auth_url_invalid');
  return {url:url.origin,key:config.supabaseAnonKey};
}

// Unlike the non-cancellable SDK restoration operation, this bootstrap request
// can be aborted. Keep its deadline active while reading the response body too.
export async function fetchAuthConfig({fetcher=(...args)=>fetch(...args),timeoutMs=10000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
  const controller=new AbortController();
  const timer=setTimer(()=>controller.abort(authStartupTimeoutError()),timeoutMs);
  try{
    const response=await fetcher('/api/config',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
    controller.signal.throwIfAborted();
    if(!response.ok)throw Object.assign(configurationError('auth_bootstrap_http'),{status:response.status});
    let config;
    try{config=await response.json()}catch(error){
      if(controller.signal.aborted)throw controller.signal.reason;
      throw configurationError('auth_bootstrap_json');
    }
    controller.signal.throwIfAborted();
    return config;
  }catch(error){
    if(controller.signal.aborted)throw controller.signal.reason;
    throw error;
  }finally{clearTimer(timer)}
}

export async function getAuthClient(){
  if(!pendingClient)pendingClient=(async()=>{
    publicConfig=await fetchAuthConfig();
    const {url,key}=publicAuthConfig(publicConfig);
    const {createClient}=await import('./supabase-client.js');
    let client,timer,deadline,persistent,tab;
    try{persistent=window.localStorage}catch{}
    try{tab=window.sessionStorage}catch{}
    const recovery=()=>tab?.getItem('hb-account-recovery')==='1';
    const storage=createAuthStorage({persistent,tab,onExpiry:until=>{
      if(deadline===until)return;
      deadline=until;
      clearTimeout(timer);
      if(until!==null)timer=setTimeout(()=>{
        // A different tab may have signed in again during this timer.
        try{
          if(!storage.getItem(authStorageKey)&&!recovery())void client.auth.signOut({scope:'local'}).catch(()=>{});
        }catch{/* A storage failure is not evidence that the session expired. */}
      },Math.max(0,until-Date.now()));
    }});
    client=createClient(url,key,{auth:{
      flowType:'pkce',storage,storageKey:authStorageKey,
      persistSession:true,autoRefreshToken:true,detectSessionInUrl:false
    }});
    window.addEventListener('storage',event=>{
      if(event.storageArea!==persistent||event.key!==authStorageKey)return;
      try{if(recovery())return}catch{return}
      let previous,next;
      try{previous=JSON.parse(event.oldValue);next=JSON.parse(event.newValue)}catch{return}
      if(previous?.id&&next?.id&&previous.id!==next.id){
        clearResearchSession();
        location.reload();
      }
    });
    return client;
  })().catch(error=>{pendingClient=null;throw error});
  return pendingClient;
}

export async function getAccessToken(){
  const client=await getAuthClient();
  const {data,error}=await client.auth.getSession();
  if(error)throw error;
  return data.session?.access_token||null;
}

export function createAccountRequester({getClient=getAuthClient,fetcher=(...args)=>fetch(...args),origin=()=>location.origin}={}){
  let pendingRefresh;
  const currentSession=async client=>{
    const {data,error}=await client.auth.getSession();
    if(error)throw error;
    return data.session;
  };
  const checkAbort=signal=>{
    if(signal?.aborted)throw signal.reason??new DOMException('The operation was aborted.','AbortError');
  };
  const abortable=(promise,signal)=>{
    if(!signal)return promise;
    return new Promise((resolve,reject)=>{
      const cleanup=()=>signal.removeEventListener('abort',abort);
      const abort=()=>{cleanup();reject(signal.reason??new DOMException('The operation was aborted.','AbortError'))};
      signal.addEventListener('abort',abort,{once:true});
      if(signal.aborted)abort();
      Promise.resolve(promise).then(value=>{cleanup();resolve(value)},error=>{cleanup();reject(error)});
    });
  };
  const refreshSession=client=>{
    if(!pendingRefresh)pendingRefresh=(async()=>{
      const {data,error}=await client.auth.refreshSession();
      if(error)throw error;
      return data.session;
    })().finally(()=>{pendingRefresh=null});
    return pendingRefresh;
  };
  return async function accountRequest(path,{method='GET',body,signal,expectedOwner}={}){
    const requestOrigin=origin();
    if(!/^\/api\/(?:me\/|feedback(?:$|\?)|contact(?:$|\?))/.test(path)||new URL(path,requestOrigin).origin!==requestOrigin)
      throw new Error('Invalid account endpoint.');
    const checkOwner=value=>{
      if(expectedOwner!==undefined&&(typeof expectedOwner!=='string'||!expectedOwner.length||value?.user?.id!==expectedOwner))
        throw Object.assign(new Error('Your account session changed. Open this action again to confirm.'),{status:409,code:'account_owner_changed'});
    };
    checkAbort(signal);
    const client=await abortable(getClient(),signal);
    checkAbort(signal);
    const session=await abortable(currentSession(client),signal);
    let token=session?.access_token;
    checkAbort(signal);
    checkOwner(session);
    if(!token)throw Object.assign(new Error('Sign in first to use your account.'),{status:401});
    const requestBody=body===undefined?undefined:JSON.stringify(body);
    const send=()=>fetcher(path,{method,signal,cache:'no-store',redirect:'error',
      headers:{Authorization:'Bearer '+token,...(requestBody===undefined?{}:{'Content-Type':'application/json'})},
      ...(requestBody===undefined?{}:{body:requestBody})
    });
    let response=await send();
    if(response.status===401){
      checkAbort(signal);
      // A parallel request or tab may have already rotated this access token.
      const current=await abortable(currentSession(client),signal);
      checkAbort(signal);
      checkOwner(current);
      const accountId=session.user?.id;
      const sameAccount=value=>typeof accountId==='string'&&accountId.length>0&&value?.access_token&&value.user?.id===accountId;
      if(sameAccount(current)){
        const refreshed=current.access_token!==token?current:await abortable(refreshSession(client),signal);
        checkAbort(signal);
        checkOwner(refreshed);
        // Do not replay an in-flight mutation against a different signed-in account.
        if(sameAccount(refreshed)){token=refreshed.access_token;response=await send()}
      }
    }
    checkAbort(signal);
    if(response.status===204)return null;
    const data=await response.json().catch(()=>{checkAbort(signal);return {}});
    checkAbort(signal);
    if(!response.ok)throw Object.assign(new Error(typeof data.error==='string'?data.error:'Account request failed. Try again.'),{status:response.status,...(path==='/api/me/imaging/local-access'&&response.status===403?{reason:data.reason}:{})});
    return data;
  };
}

export const accountRequest=createAccountRequester();

export function clearResearchSession(){
  if(typeof document!=='undefined')document.dispatchEvent(new Event('healthbrowse-session-cleared'));
  for(const key of ['hb-context','hb-transcript','hb-reader','hb-terms','hb-welcome','hb-account-recovery','hb-email-change','hb-study-notes']){
    sessionStorage.removeItem(key);
  }
}
