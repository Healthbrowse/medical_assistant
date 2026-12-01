// Resolve browser-safe authentication configuration once for every runtime
// consumer. Diagnostics contain fixed statuses, never rejected values.
const missing=value=>value==null||(typeof value==='string'&&!value.trim());

function browserKey(value){
 if(value.startsWith('sb_secret_'))return false;
 if(value.startsWith('sb_publishable_'))return /^sb_publishable_[^\s"'\x60\x00-\x1f\x7f-\x9f]+$/.test(value);
 if(value.split('.').length!==3)return false;
 try{
  const payload=value.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  return JSON.parse(atob(payload)).role==='anon';
 }catch{return false}
}

export function resolveAuthConfig(env={}){
 const settings=env??{};
 const rawUrl=settings.SUPABASE_URL;
 let url='',urlStatus=missing(rawUrl)?'missing':'invalid';
 if(typeof rawUrl==='string'&&!missing(rawUrl))try{
  const parsed=new URL(rawUrl.trim());
  const local=['localhost','127.0.0.1','[::1]'].includes(parsed.hostname);
  if(!parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash&&parsed.pathname==='/'&&
     (parsed.protocol==='https:'||(parsed.protocol==='http:'&&local))){
   url=parsed.origin;urlStatus='valid';
  }
 }catch{}

 // A supplied new key takes precedence. An invalid value must not silently
 // fall back to a different credential; only an absent/blank alias falls back.
 const primary=settings.SUPABASE_PUBLISHABLE_KEY;
 const rawKey=missing(primary)?settings.SUPABASE_ANON_KEY:primary;
 let key='',keyStatus=missing(rawKey)?'missing':'invalid';
 if(typeof rawKey==='string'&&!missing(rawKey)){
  const normalized=rawKey.trim();
  if(browserKey(normalized)){key=normalized;keyStatus='valid'}
 }
 // Valid describes allowed local syntax, not activation at the auth service.
 const configured=urlStatus==='valid'&&keyStatus==='valid';
 return {url:configured?url:'',key:configured?key:'',authConfig:{configured,urlStatus,keyStatus}};
}
