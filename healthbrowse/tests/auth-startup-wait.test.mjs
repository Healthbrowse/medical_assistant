import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForAuth} from '../dist/auth-startup-wait.js';
import {fetchAuthConfig} from '../dist/account-client.js';
import {createAccountRestorer} from '../dist/account-startup.js';

function deferred(){
  let resolve,reject;
  const promise=new Promise((done,fail)=>{resolve=done;reject=fail});
  return {promise,resolve,reject};
}
function clock(){
  let id=0;
  const pending=new Map(),delays=[];
  return {
    delays,
    setTimer(fn,ms){const next=++id;delays.push(ms);pending.set(next,fn);return next},
    clearTimer(id){pending.delete(id)},
    expire(){const tasks=[...pending.values()];pending.clear();for(const fn of tasks)fn()},
    get size(){return pending.size}
  };
}
const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)}};
const saved={user:{id:'fixture-user'},access_token:'fixture-token'};
const timeout={name:'AuthStartupTimeoutError',code:'auth_startup_timeout'};
const aborted=signal=>new Promise((_resolve,reject)=>{
  const fail=()=>reject(new DOMException('The operation was aborted.','AbortError'));
  if(signal.aborted)fail();else signal.addEventListener('abort',fail,{once:true});
});

test('auth waiting returns early success or the original failure and clears its deadline',async()=>{
  const timers=clock();
  assert.equal(await waitForAuth(Promise.resolve(saved),timers),saved);
  assert.deepEqual(timers.delays,[10000]);assert.equal(timers.size,0);
  const failure=new Error('Connection failed');
  await assert.rejects(waitForAuth(Promise.reject(failure),{...timers,timeoutMs:250}),error=>error===failure);
  assert.deepEqual(timers.delays,[10000,250]);assert.equal(timers.size,0);
});

test('a UI timeout preserves the pending callback exchange and retry waits for that operation',async()=>{
  const timers=clock(),exchange=deferred();let exchanges=0,clients=0,cleanups=0;
  const client={auth:{
    exchangeCodeForSession(){exchanges++;return exchange.promise},
    getSession:async()=>({data:{session:saved},error:null})
  }};
  const restore=createAccountRestorer({
    getClient:async()=>{clients++;return client},
    entry:new URL('https://example.test/account.html?code=fixture-code#profile'),
    storage:memory(),cleanCallback:()=>cleanups++
  });
  const operation=restore();
  const first=waitForAuth(operation,timers),failed=assert.rejects(first,timeout);
  await Promise.resolve();assert.equal(exchanges,1);
  timers.expire();await failed;
  assert.equal(restore(),operation);
  const retry=waitForAuth(restore(),timers);
  exchange.resolve({data:{session:saved}});
  assert.equal((await retry).session,saved);
  assert.equal(exchanges,1);assert.equal(clients,1);assert.equal(cleanups,1);assert.equal(timers.size,0);
});

test('a late callback failure is delivered to the retry without replaying the consumed code',async()=>{
  const timers=clock(),exchange=deferred();let exchanges=0;
  const client={auth:{
    exchangeCodeForSession(){exchanges++;return exchange.promise},
    getSession:async()=>({data:{session:null},error:null})
  }};
  const restore=createAccountRestorer({getClient:async()=>client,entry:new URL('https://example.test/account.html?code=fixture-code'),storage:memory()});
  const operation=restore(),first=waitForAuth(operation,timers),failed=assert.rejects(first,timeout);
  await Promise.resolve();timers.expire();await failed;
  const retry=waitForAuth(restore(),timers),error=Object.assign(new Error('Callback failed'),{code:'flow_state_not_found'});
  exchange.resolve({error});
  assert.equal((await retry).callbackError,error);
  assert.equal((await restore()).session,null);assert.equal(exchanges,1);
});

test('the timed-out waiter handles a later operation rejection without an unhandled rejection',async()=>{
  const timers=clock(),operation=deferred();
  const failed=assert.rejects(waitForAuth(operation.promise,timers),timeout);
  timers.expire();await failed;
  operation.reject(new Error('Late connection failure'));
  await new Promise(setImmediate);
  assert.equal(timers.size,0);
});

test('configuration bootstrap aborts stalled headers and can make a new request afterwards',async()=>{
  const timers=clock();let firstSignal;
  const failure=assert.rejects(fetchAuthConfig({...timers,fetcher:(_path,{signal})=>{firstSignal=signal;return aborted(signal)}}),timeout);
  assert.equal(firstSignal.aborted,false);timers.expire();await failure;
  assert.equal(firstSignal.aborted,true);assert.equal(timers.size,0);
  const config={supabaseUrl:'https://fixture.supabase.co',supabaseAnonKey:'public-fixture'};
  let secondSignal;
  const restored=await fetchAuthConfig({...timers,fetcher:async(path,options)=>{
    assert.equal(path,'/api/config');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');
    secondSignal=options.signal;return {ok:true,json:async()=>config};
  }});
  assert.equal(restored,config);assert.notEqual(secondSignal,firstSignal);assert.equal(secondSignal.aborted,false);
  assert.equal(timers.size,0);
});

test('configuration deadline stays active for a stalled response body and retains timeout classification',async()=>{
  const timers=clock();let signal,reading=false;
  const failure=assert.rejects(fetchAuthConfig({...timers,fetcher:async(_path,options)=>{
    signal=options.signal;return {ok:true,json:()=>{reading=true;return aborted(signal)}};
  }}),timeout);
  await Promise.resolve();assert.equal(reading,true);assert.equal(signal.aborted,false);
  timers.expire();await failure;assert.equal(signal.aborted,true);assert.equal(timers.size,0);
});

test('configuration HTTP, JSON and network failures keep their existing classification and clear timers',async()=>{
  const cases=[
    {fetcher:async()=>({ok:false,status:503}),match:{code:'auth_bootstrap_http',status:503}},
    {fetcher:async()=>({ok:true,json:async()=>{throw new SyntaxError('Invalid JSON')}}),match:{code:'auth_bootstrap_json'}}
  ];
  for(const {fetcher,match} of cases){
    const timers=clock();await assert.rejects(fetchAuthConfig({...timers,fetcher}),match);assert.equal(timers.size,0);
  }
  const timers=clock(),error=new TypeError('Network unavailable');
  await assert.rejects(fetchAuthConfig({...timers,fetcher:async()=>{throw error}}),failure=>failure===error);
  assert.equal(timers.size,0);
});

test('a body that finishes after its aborted deadline cannot be accepted as fresh configuration',async()=>{
  const timers=clock(),body=deferred();let reading=false;
  const failure=assert.rejects(fetchAuthConfig({...timers,fetcher:async()=>({ok:true,json:()=>{reading=true;return body.promise}})}),timeout);
  await Promise.resolve();assert.equal(reading,true);
  timers.expire();body.resolve({supabaseUrl:'https://fixture.supabase.co',supabaseAnonKey:'public-fixture'});
  await failure;assert.equal(timers.size,0);
});
