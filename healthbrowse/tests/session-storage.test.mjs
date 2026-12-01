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
