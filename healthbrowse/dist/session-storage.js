export const authStorageKey='hb-supabase-session';
export const signInWindowMs=3*24*60*60*1000;

function sessionIdentity(value){
  try{
    const {access_token,refresh_token}=JSON.parse(value);
    const payload=JSON.parse(atob(access_token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));
    return typeof payload.session_id==='string'&&refresh_token?payload.session_id:null;
  }catch{return null}
}

export function createAuthStorage({persistent,tab,now=Date.now,onExpiry=()=>{}}){
  let storage=persistent;
  try{storage.getItem(authStorageKey)}catch{storage=tab}
  const read=()=>{
    try{
      const record=JSON.parse(storage.getItem(authStorageKey));
      return typeof record?.id==='string'&&Number.isFinite(record.until)?record:null;
    }catch{return null}
  };
  const write=record=>storage.setItem(authStorageKey,JSON.stringify(record));
  const recovery=()=>tab.getItem('hb-account-recovery')==='1';
  return {
    getItem(key){
      if(key!==authStorageKey||recovery())return tab.getItem(key);
      const record=read();
      if(!record){
        const legacy=tab.getItem(key);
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
      if(key!==authStorageKey||recovery()){tab.setItem(key,value);return}
      const id=sessionIdentity(value);
      if(!id)return;
      const prior=read();
      const until=prior?.id===id?prior.until:now()+signInWindowMs;
      if(until<=now())return;
      write({id,until,value});
      if(storage!==tab)tab.removeItem(key);
      onExpiry(until);
    },
    removeItem(key){
      if(key===authStorageKey&&!recovery()){
        storage.removeItem(key);
        onExpiry(null);
      }
      tab.removeItem(key);
    }
  };
}
