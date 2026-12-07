import test from 'node:test';
import assert from 'node:assert/strict';
import {authStorageKey,createAuthStorage,signInWindowMs} from '../dist/session-storage.js';

function memory(){
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
function session(id,refresh){
  const claims=Buffer.from(JSON.stringify({session_id:id})).toString('base64url');
  return JSON.stringify({access_token:'header.'+claims+'.signature',refresh_token:refresh});
}
function restricted(){
  const store=memory(),access={read:true,write:true,remove:true};
  return {access,store:{
    getItem(key){if(!access.read)throw new Error('Read blocked');return store.getItem(key)},
    setItem(key,value){if(!access.write)throw new Error('Write blocked');return store.setItem(key,value)},
    removeItem(key){if(!access.remove)throw new Error('Removal blocked');return store.removeItem(key)}
  }};
}

test('sign-in survives reopening the tab and refresh cannot extend the three-day deadline',()=>{
  const persistent=memory(),opened=1000,first=session('first','initial'),refreshed=session('first','rotated');
  let time=opened;
  const newTab=()=>createAuthStorage({persistent,tab:memory(),now:()=>time});
  newTab().setItem(authStorageKey,first);
  const reopened=newTab();
  assert.equal(reopened.getItem(authStorageKey),first);
  time+=signInWindowMs-1;
  reopened.setItem(authStorageKey,refreshed);
  assert.equal(reopened.getItem(authStorageKey),refreshed);
  time++;
  assert.equal(reopened.getItem(authStorageKey),null);
  assert.doesNotMatch(persistent.getItem(authStorageKey),/rotated/);
  reopened.setItem(authStorageKey,refreshed);
  assert.equal(reopened.getItem(authStorageKey),null);
  reopened.setItem(authStorageKey,session('second','new-login'));
  assert.ok(reopened.getItem(authStorageKey));
  reopened.removeItem(authStorageKey);
  assert.equal(newTab().getItem(authStorageKey),null);
});

test('legacy sessions migrate, while PKCE and password recovery stay in the initiating tab',()=>{
  const persistent=memory(),tab=memory(),first=session('first','initial'),reset=session('reset','reset-only');
  tab.setItem(authStorageKey,first);
  const storage=createAuthStorage({persistent,tab});
  assert.equal(storage.getItem(authStorageKey),first);
  assert.equal(tab.getItem(authStorageKey),null);
  const verifier=authStorageKey+'-code-verifier';
  storage.setItem(verifier,'verifier');
  assert.equal(tab.getItem(verifier),'verifier');
  assert.equal(persistent.getItem(verifier),null);
  tab.setItem('hb-account-recovery','1');
  storage.setItem(authStorageKey,reset);
  assert.equal(storage.getItem(authStorageKey),reset);
  const other=createAuthStorage({persistent,tab:memory()});
  assert.equal(other.getItem(authStorageKey),first);
  storage.removeItem(authStorageKey);
  assert.equal(storage.getItem(authStorageKey),null);
  assert.equal(other.getItem(authStorageKey),first);
});

test('readable but write-blocked persistence retains the existing session and its original deadline',()=>{
  const {store:persistent,access}=restricted(),tab=memory(),opened=2000;
  let time=opened;
  const initial=session('first','initial'),rotated=session('first','rotated');
  createAuthStorage({persistent,tab:memory(),now:()=>time}).setItem(authStorageKey,initial);
  access.write=false;time+=signInWindowMs-500;
  const fallback=createAuthStorage({persistent,tab,now:()=>time});
  assert.equal(fallback.getItem(authStorageKey),initial);
  fallback.setItem(authStorageKey,rotated);
  assert.equal(createAuthStorage({persistent,tab,now:()=>time}).getItem(authStorageKey),rotated);
  time+=500;
  const expired=createAuthStorage({persistent,tab,now:()=>time});
  assert.equal(expired.getItem(authStorageKey),null);
  expired.setItem(authStorageKey,rotated);
  assert.equal(expired.getItem(authStorageKey),null,'Fallback must not restart the existing 72-hour window');
  access.write=true;
  assert.equal(createAuthStorage({persistent,tab,now:()=>time}).getItem(authStorageKey),null);
  assert.equal(createAuthStorage({persistent,tab:memory(),now:()=>time}).getItem(authStorageKey),null);
  assert.doesNotMatch(persistent.getItem(authStorageKey),/initial|rotated/);
});

test('a write that becomes blocked during refresh falls back and later restores persistent storage',()=>{
  const {store:persistent,access}=restricted(),tab=memory(),opened=3000;
  let time=opened;
  const storage=createAuthStorage({persistent,tab,now:()=>time}),initial=session('first','initial'),rotated=session('first','rotated');
  storage.setItem(authStorageKey,initial);time+=1000;access.write=false;
  storage.setItem(authStorageKey,rotated);
  assert.equal(storage.getItem(authStorageKey),rotated);
  assert.equal(createAuthStorage({persistent,tab,now:()=>time}).getItem(authStorageKey),rotated);
  access.write=true;
  assert.equal(createAuthStorage({persistent,tab,now:()=>time}).getItem(authStorageKey),rotated);
  const reopened=createAuthStorage({persistent,tab:memory(),now:()=>time});
  assert.equal(reopened.getItem(authStorageKey),rotated);
  assert.equal(JSON.parse(persistent.getItem(authStorageKey)).until,opened+signInWindowMs);
  reopened.removeItem(authStorageKey);
  assert.equal(createAuthStorage({persistent,tab,now:()=>time}).getItem(authStorageKey),null);
});

test('a shared sign-out or new sign-in supersedes a stale tab fallback',()=>{
  for(const replace of [false,true]){
    const {store:persistent,access}=restricted(),tab=memory(),first=session('first','initial'),second=session('second','new-sign-in');
    const storage=createAuthStorage({persistent,tab});storage.setItem(authStorageKey,first);
    access.write=false;storage.setItem(authStorageKey,session('first','tab-refresh'));
    access.write=true;
    const other=createAuthStorage({persistent,tab:memory()});
    if(replace)other.setItem(authStorageKey,second);else other.removeItem(authStorageKey);
    assert.equal(storage.getItem(authStorageKey),replace?second:null);
  }
});

test('blocked persistence still isolates recovery and PKCE while preserving the normal fallback session',()=>{
  const {store:persistent,access}=restricted(),tab=memory();
  const initial=session('first','initial'),rotated=session('first','rotated'),reset=session('reset','recovery');
  createAuthStorage({persistent,tab:memory()}).setItem(authStorageKey,initial);
  access.write=false;
  const storage=createAuthStorage({persistent,tab});storage.setItem(authStorageKey,rotated);
  const verifier=authStorageKey+'-code-verifier';storage.setItem(verifier,'verifier');
  assert.equal(persistent.getItem(verifier),null);assert.equal(tab.getItem(verifier),'verifier');
  tab.setItem('hb-account-recovery','1');storage.setItem(authStorageKey,reset);
  assert.equal(storage.getItem(authStorageKey),reset);
  storage.removeItem(authStorageKey);tab.removeItem('hb-account-recovery');
  assert.equal(storage.getItem(authStorageKey),rotated);
  assert.equal(createAuthStorage({persistent,tab:memory()}).getItem(authStorageKey),initial);
});

test('unavailable persistent storage uses the tab, while unavailable stores surface an actionable error',()=>{
  const tab=memory(),initial=session('first','initial');
  const storage=createAuthStorage({tab});storage.setItem(authStorageKey,initial);
  assert.equal(createAuthStorage({tab}).getItem(authStorageKey),initial);
  storage.removeItem(authStorageKey);assert.equal(storage.getItem(authStorageKey),null);
  assert.throws(()=>createAuthStorage({}),{code:'auth_storage_unavailable'});
  const {store:persistent,access}=restricted();access.write=false;
  assert.throws(()=>createAuthStorage({persistent}),{code:'auth_storage_unavailable'});
  access.write=true;
  const onlyPersistent=createAuthStorage({persistent});onlyPersistent.setItem(authStorageKey,initial);
  assert.equal(onlyPersistent.getItem(authStorageKey),initial);
  assert.throws(()=>onlyPersistent.setItem(authStorageKey+'-code-verifier','verifier'),{code:'auth_storage_unavailable'});
});

test('a newly blocked read and a failed sign-out are errors, never evidence of a missing session',()=>{
  const {store:persistent,access}=restricted(),tab=memory(),initial=session('first','initial');
  const storage=createAuthStorage({persistent,tab});storage.setItem(authStorageKey,initial);
  access.read=false;
  assert.throws(()=>storage.getItem(authStorageKey),{code:'auth_storage_unavailable'});
  access.read=true;access.remove=false;
  assert.throws(()=>storage.removeItem(authStorageKey),{code:'auth_storage_unavailable'});
  assert.equal(storage.getItem(authStorageKey),initial);
});

test('old tab-wrapper fallback sessions migrate without extending their deadline',()=>{
  const tab=memory(),persistent=memory(),value=session('old-fallback','initial'),until=12345;
  tab.setItem(authStorageKey,JSON.stringify({id:'old-fallback',until,value}));
  const storage=createAuthStorage({persistent,tab,now:()=>10000});
  assert.equal(storage.getItem(authStorageKey),value);
  assert.equal(JSON.parse(persistent.getItem(authStorageKey)).until,until);
  assert.equal(tab.getItem(authStorageKey),null);
});
