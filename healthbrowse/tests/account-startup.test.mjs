import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountRestorer} from '../dist/account-startup.js';
import {authStorageKey} from '../dist/session-storage.js';

const entry=path=>new URL('https://health.example/account.html'+path);
const memory=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)}};
const saved={user:{id:'fixture-user'},access_token:'fixture'};
const reply=session=>({data:{session},error:null});
const temporary=()=>Object.assign(new Error('Failed to fetch'),{name:'AuthRetryableFetchError',status:503});

test('restoration waits for the SDK and distinguishes a saved session from a signed-out browser',async()=>{
  let release;
  const client={auth:{getSession:()=>new Promise(resolve=>{release=resolve})}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('#profile'),storage:memory()});
  let settled=false;const first=restore().then(value=>{settled=true;return value});
  await Promise.resolve();assert.equal(settled,false);
  release(reply(saved));assert.equal((await first).session,saved);
  client.auth.getSession=async()=>reply(null);assert.equal((await restore()).session,null);
});

test('temporary restoration failure preserves the session and retries without signing in',async()=>{
  let calls=0;const storage=memory();storage.setItem(authStorageKey,'saved-session-fixture');
  const client={auth:{getSession:async()=>++calls===1?{data:{session:null},error:temporary()}:reply(saved)}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('#chats'),storage});
  await assert.rejects(restore(),/fetch/);assert.equal(storage.getItem(authStorageKey),'saved-session-fixture');
  assert.equal((await restore()).session,saved);assert.equal(calls,2);
});

test('configuration failures can retry and concurrent restore clicks share one request',async()=>{
  let calls=0,release;
  const client={auth:{getSession:async()=>reply(saved)}};
  const restore=createAccountRestorer({getClient:()=>{calls++;return new Promise(resolve=>{release=resolve})},entry:entry(''),storage:memory()});
  const first=restore(),second=restore();assert.equal(first,second);assert.equal(calls,1);
  release(client);await first;
  let attempt=0;const retry=createAccountRestorer({getClient:async()=>{if(++attempt===1)throw temporary();return client},entry:entry(''),storage:memory()});
  await assert.rejects(retry());assert.equal((await retry()).session,saved);
});

test('successful callback is not exchanged twice when subsequent session lookup needs a retry',async()=>{
  let exchanges=0,lookups=0,cleaned=0;
  const client={auth:{exchangeCodeForSession:async()=>{exchanges++;return {data:{session:saved}}},getSession:async()=>++lookups===1?{error:temporary()}:reply(saved)}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('?code=fixture'),storage:memory(),cleanCallback:()=>cleaned++});
  await assert.rejects(restore());assert.equal((await restore()).session,saved);
  assert.equal(exchanges,1);assert.equal(cleaned,1);
});

test('failed callback exchange is not replayed after the SDK consumes its PKCE verifier',async()=>{
  let exchanges=0,cleaned=0;const received=[];
  const client={auth:{exchangeCodeForSession:async(...args)=>{received.push(args);return ++exchanges===1?{error:temporary()}:{data:{session:saved}}},getSession:async()=>reply(saved)}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('?code=fixture&sb_flow_id=flow-fixture'),storage:memory(),cleanCallback:()=>cleaned++});
  const state=await restore();assert.match(state.callbackError.message,/fetch/);assert.equal(state.session,null);
  assert.equal((await restore()).session,saved);
  assert.deepEqual(received,[['fixture',{flowId:'flow-fixture'}]]);assert.equal(cleaned,1);
});

test('provider callback denial remains an actionable sign-in error rather than a restore loop',async()=>{
  let calls=0;const client={auth:{getSession:async()=>{calls++;return reply(saved)}}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('?error=access_denied'),storage:memory()});
  const state=await restore();assert.equal(state.callbackError.code,'access_denied');assert.equal(state.session,null);assert.equal(calls,0);
});

test('recovery is isolated before exchange and survives a later restoration retry',async()=>{
  const storage=memory();storage.setItem(authStorageKey+'-flow-fixture-code-verifier','"verifier/recovery"');
  let lookups=0,exchanges=0;
  const client={auth:{exchangeCodeForSession:async()=>{exchanges++;assert.equal(storage.getItem('hb-account-recovery'),'1');return {data:{session:saved,redirectType:'recovery'}}},getSession:async()=>++lookups===1?{error:temporary()}:reply(saved)}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('?code=fixture&sb_flow_id=fixture#profile'),storage});
  await assert.rejects(restore());const state=await restore();assert.equal(state.recovering,true);assert.equal(exchanges,1);
});

test('failed recovery callback clears only the recovery marker and email change remains pending',async()=>{
  const storage=memory();storage.setItem('hb-email-change','1');storage.setItem(authStorageKey,'saved-fixture');
  const client={auth:{exchangeCodeForSession:async()=>({error:{code:'otp_expired'}})}};
  const state=await createAccountRestorer({getClient:async()=>client,entry:entry('?code=fixture&flow=recovery'),storage})();
  assert.equal(state.callbackError.code,'otp_expired');assert.equal(storage.getItem('hb-account-recovery'),null);
  assert.equal(storage.getItem('hb-email-change'),'1');assert.equal(storage.getItem(authStorageKey),'saved-fixture');
});

test('email-change destination is retained after successful callback and later lookup retry',async()=>{
  const storage=memory();storage.setItem('hb-email-change','1');let calls=0;
  const client={auth:{exchangeCodeForSession:async()=>({data:{session:saved}}),getSession:async()=>++calls===1?{error:temporary()}:reply(saved)}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('?code=fixture'),storage});
  await assert.rejects(restore());const state=await restore();assert.equal(state.emailChanged,true);assert.equal(storage.getItem('hb-email-change'),null);
});

test('valid access survives a refresh warning; expired and ended sessions are handled separately',async()=>{
  let response={data:{session:saved},error:temporary()};
  const client={auth:{getSession:async()=>response}};
  const restore=createAccountRestorer({getClient:async()=>client,entry:entry('#chats'),storage:memory()});
  assert.equal((await restore()).session,saved);
  response={data:{session:{...saved,expires_at:1}},error:temporary()};await assert.rejects(restore());
  response={data:{session:null},error:{code:'session_expired'}};assert.equal((await restore()).session,null);
  response={data:{session:{...saved,expires_at:1}}};await assert.rejects(restore(),/restore/);
  response={data:{}};await assert.rejects(restore(),/restore/);
});

test('an ended recovery session clears its marker before a fresh ordinary sign-in',async()=>{
  for(const response of [reply(null),{data:{session:null},error:{code:'session_expired'}}]){
    const storage=memory();storage.setItem('hb-account-recovery','1');
    const client={auth:{getSession:async()=>response}};
    const state=await createAccountRestorer({getClient:async()=>client,entry:entry('#profile'),storage})();
    assert.equal(state.session,null);assert.equal(state.recovering,false);assert.equal(storage.getItem('hb-account-recovery'),null);
  }
  const storage=memory();storage.setItem('hb-account-recovery','1');
  await assert.rejects(createAccountRestorer({getClient:async()=>({auth:{getSession:async()=>({error:temporary()})}}),entry:entry(''),storage})());
  assert.equal(storage.getItem('hb-account-recovery'),'1');
});
