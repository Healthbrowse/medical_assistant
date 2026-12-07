import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreDeskSession} from '../dist/desk-session.js';

const session={user:{id:'fixture-user'},expires_at:Math.floor(Date.now()/1000)+3600};
const client=result=>({auth:{getSession:async()=>result}});

test('desk restoration reuses a saved account session',async()=>{
 const saved=client({data:{session},error:null});
 assert.deepEqual(await restoreDeskSession(async()=>saved),{state:'ready',client:saved,session});
});

test('bootstrap, storage and transient refresh failures offer a retry without signing out',async()=>{
 for(const error of [new TypeError('Failed to fetch'),{code:'auth_bootstrap_http',status:503},
  {code:'auth_storage_unavailable'},{name:'AuthRetryableFetchError',status:0}]){
  assert.deepEqual(await restoreDeskSession(async()=>{throw error}),{state:'retry'});
  assert.deepEqual(await restoreDeskSession(async()=>client({data:{session:null},error})),{state:'retry'});
 }
 assert.deepEqual(await restoreDeskSession(async()=>client({data:{session},error:null}),()=>{throw Error('storage blocked')}),{state:'retry'});
});

test('a retry can restore the same saved session after an unavailable connection',async()=>{
 let offline=true;
 const saved=client({data:{session},error:null});
 const getClient=async()=>{if(offline)throw Error('offline');return saved};
 assert.equal((await restoreDeskSession(getClient)).state,'retry');
 offline=false;
 assert.equal((await restoreDeskSession(getClient)).state,'ready');
});

test('only absent, ended or recovery sessions return to the account flow',async()=>{
 assert.deepEqual(await restoreDeskSession(async()=>client({data:{session:null},error:null})),{state:'signed-out'});
 for(const code of ['session_expired','session_not_found','refresh_token_not_found','refresh_token_already_used'])
  assert.deepEqual(await restoreDeskSession(async()=>client({data:{session:null},error:{code}})),{state:'signed-out'});
 assert.deepEqual(await restoreDeskSession(async()=>client({data:{session:null},error:{name:'AuthSessionMissingError'}})),{state:'signed-out'});
 assert.deepEqual(await restoreDeskSession(async()=>client({data:{session},error:null}),()=>true),{state:'signed-out'});
});

test('a refresh warning does not discard an account session still returned by the SDK',async()=>{
 for(const error of [{name:'AuthRetryableFetchError'},{name:'AuthSessionMissingError'},{code:'session_expired'}]){
  const saved=client({data:{session},error});
  assert.deepEqual(await restoreDeskSession(async()=>saved),{state:'ready',client:saved,session});
 }
});

test('an expired access token with a transient refresh error stays retryable within the saved login window',async()=>{
 const expired={...session,expires_at:Math.floor(Date.now()/1000)-1};
 assert.equal((await restoreDeskSession(async()=>client({data:{session:expired},error:{name:'AuthRetryableFetchError'}}))).state,'retry');
 assert.equal((await restoreDeskSession(async()=>client({data:{session:expired},error:{code:'session_expired'}}))).state,'signed-out');
 assert.equal((await restoreDeskSession(async()=>client({data:{session:expired},error:null}))).state,'retry');
});

test('an incomplete SDK result is retryable, not evidence of a signed-out account',async()=>{
 for(const result of [undefined,{}, {data:{}},{data:{session:{}}}])
  assert.deepEqual(await restoreDeskSession(async()=>client(result)),{state:'retry'});
});
