export const authStorageKey='hb-supabase-session';
export const signInWindowMs=3*24*60*60*1000;
const fallbackKey=authStorageKey+'-fallback';
const storageError=()=>Object.assign(new Error('Your browser could not restore or save your sign-in. Allow site storage and try again.'),{code:'auth_storage_unavailable'});

function sessionIdentity(value){
  try{
    const {access_token,refresh_token}=JSON.parse(value);
    const payload=JSON.parse(atob(access_token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));
    return typeof payload.session_id==='string'&&refresh_token?payload.session_id:null;
  }catch{return null}
}

export function createAuthStorage({persistent,tab,now=Date.now,onExpiry=()=>{}}){
  const recordFrom=value=>{
    try{
      const record=JSON.parse(value);
      return typeof record?.id==='string'&&Number.isFinite(record.until)?record:null;
    }catch{return null}
  };
  const usable=store=>{
    const probe=authStorageKey+'-probe';
    try{store.getItem(probe);store.setItem(probe,'1');store.removeItem(probe);return true}catch{return false}
  };
  let persistentWritable=usable(persistent);
  const tabWritable=usable(tab);
  if(!persistentWritable&&!tabWritable)throw storageError();
  const tabRead=key=>{
    if(!tab)return null;
    try{return tab.getItem(key)}catch{throw storageError()}
  };
  const tabWrite=(key,value)=>{
    try{if(!tabWritable)throw storageError();tab.setItem(key,value)}catch{throw storageError()}
  };
  const tabRemove=key=>{
    if(!tab||tabRead(key)===null)return;
    try{tab.removeItem(key)}catch{throw storageError()}
  };
  const primary=()=>{
    try{return {readable:true,record:recordFrom(persistent.getItem(authStorageKey))}}
    catch{return {readable:false,record:null}}
  };
  let primaryWasReadable=primary().readable;
  const version=record=>record?(record.revision||record.id+':'+record.until):null;
  const normalRecord=({id,until,value,revision})=>({id,until,...(value?{value}:{}),...(revision?{revision}:{})});
  const write=record=>{
    const next={...normalRecord(record),revision:crypto.randomUUID()};
    if(persistentWritable){
      try{persistent.setItem(authStorageKey,JSON.stringify(next))}
      catch{persistentWritable=false}
      if(persistentWritable){tabRemove(fallbackKey);return}
    }
    const prior=primary(),fallback=recordFrom(tabRead(fallbackKey));
    const sourceVersion=prior.readable?version(prior.record):fallback?.sourceVersion??null;
    tabWrite(fallbackKey,JSON.stringify({...next,sourceVersion}));
  };
  const read=()=>{
    const saved=primary();
    let fallback=recordFrom(tabRead(fallbackKey));
    if(saved.readable){
      primaryWasReadable=true;
      // A sign-out or another sign-in in shared storage supersedes a tab fallback.
      if(fallback&&fallback.sourceVersion!==version(saved.record)){
        tabRemove(fallbackKey);fallback=null;
      }
      if(fallback&&persistentWritable){write(fallback);return normalRecord(fallback)}
      if(!fallback&&!persistentWritable&&saved.record){write(saved.record);return saved.record}
      return fallback||saved.record;
    }
    if(fallback)return fallback;
    // A newly blocked read must not masquerade as an absent session.
    if(primaryWasReadable||persistentWritable)throw storageError();
    return null;
  };
  const recovery=()=>tabRead('hb-account-recovery')==='1';
  return {
    getItem(key){
      if(key!==authStorageKey||recovery())return tabRead(key);
      const record=read();
      if(!record){
        const legacy=tabRead(key),legacyRecord=recordFrom(legacy);
        if(legacyRecord){write(legacyRecord);tabRemove(key);return this.getItem(key)}
        if(legacy&&sessionIdentity(legacy)){this.setItem(key,legacy);return this.getItem(key)}
        return null;
      }
      if(record.until<=now()){
        if(record.value)write({id:record.id,until:record.until});
        return null;
      }
      onExpiry(record.until);
      return record.value||null;
    },
    setItem(key,value){
      if(key!==authStorageKey||recovery()){tabWrite(key,value);return}
      const id=sessionIdentity(value);
      if(!id)return;
      const prior=read();
      const until=prior?.id===id?prior.until:now()+signInWindowMs;
      if(until<=now())return;
      write({id,until,value});
      tabRemove(key);
      onExpiry(until);
    },
    removeItem(key){
      if(key===authStorageKey&&!recovery()){
        try{persistent?.removeItem(key)}catch{throw storageError()}
        tabRemove(fallbackKey);
        onExpiry(null);
      }
      tabRemove(key);
    }
  };
}
