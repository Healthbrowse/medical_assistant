import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createAccountNavigation,accountReturnKey} from '../dist/account-navigation.js';
import {createAccountRestorer} from '../dist/account-startup.js';
import {waitForAuth} from '../dist/auth-startup-wait.js';
import * as flows from '../dist/account-flows.js';

const html=readFileSync('dist/account.html','utf8');
const script=readFileSync('dist/account.js','utf8').replace(/^import .*;\n/gm,'');
const signedIn={user:{id:'fixture-user',email:'fixture@example.test'},access_token:'fixture'};
const reply=session=>({data:{session},error:null});
const flush=async()=>{await new Promise(setImmediate);await new Promise(setImmediate)};
const memory=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)}};
function classList(initial=''){
  const values=new Set(initial.split(/\s+/).filter(Boolean));
  return {contains:key=>values.has(key),add:(...keys)=>keys.forEach(key=>values.add(key)),remove:(...keys)=>keys.forEach(key=>values.delete(key)),toggle(key,force){if(force??!values.has(key)){values.add(key);return true}values.delete(key);return false}};
}
function node(){
  return {hidden:false,value:'',textContent:'',disabled:false,checked:false,children:[],options:[],classList:classList(),attributes:{},
    append(...children){this.children.push(...children);this.options.push(...children)},
    replaceChildren(...children){this.children=children},setAttribute(key,value){this.attributes[key]=value},removeAttribute(key){delete this.attributes[key]},
    querySelector(){return this.button??=node()},reset(){this.resets=(this.resets||0)+1},addEventListener(){},focus(){},remove(){},showModal(){this.open=true},close(){this.open=false}};
}
function page({path='#profile',getSession=async()=>reply(signedIn),storage=memory(),getClientError=null,blockedTabStorage=false}={}){
  let url=new URL('https://health.example/account.html'+path);
  const nodes=new Map([...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)].map(([tag,id])=>{
    const element=node();element.hidden=/\bhidden\b/.test(tag);element.disabled=/\bdisabled\b/.test(tag);element.href=tag.match(/href="([^"]+)"/)?.[1]||'';
    return [id,element];
  }));
  nodes.get('pageTitle').textContent=html.match(/id="pageTitle">([^<]+)/)[1];
  nodes.get('profileRole').options.push({text:'Loading reading mode…'});
  const body=node();body.classList=classList(html.match(/<body class="([^"]+)"/)[1]);
  const document={body,title:html.match(/<title>([^<]+)/)[1],getElementById:id=>{assert.ok(nodes.has(id),id);return nodes.get(id)},createElement:node,querySelectorAll:()=>[]};
  const redirects=[],listeners={},authListeners=[],activations=[],authTimers=new Map();let timerId=0,reloads=0;
  const location={get href(){return url.href},get origin(){return url.origin},get pathname(){return url.pathname},get hash(){return url.hash},get search(){return url.search},replace:target=>redirects.push(target),reload(){reloads++}};
  const client={auth:{getSession,onAuthStateChange(listener){authListeners.push(listener)},signInWithPassword:async()=>reply(signedIn),verifyOtp:async()=>reply(signedIn),signInWithOtp:async()=>({}),signInWithOAuth:async()=>({}),signOut:async()=>({})}};
  const context={...flows,URL,URLSearchParams,console,setTimeout:fn=>{queueMicrotask(fn);return 0},clearTimeout(){},document,location,history:{replaceState(_state,_title,target){url=new URL(target,url)}},
    sessionStorage:storage,localStorage:memory(),window:{addEventListener(type,listener){(listeners[type]??=[]).push(listener)}},
    Option:class{constructor(label,value){this.text=label;this.value=value}},
    createAccountNavigation,createAccountRestorer,getAuthClient:async()=>{if(getClientError)throw getClientError;return client},
    waitForAuth:operation=>waitForAuth(operation,{setTimer:fn=>{authTimers.set(++timerId,fn);return timerId},clearTimer:id=>authTimers.delete(id)}),
    publicConfig:{},readingModes:['general','clinician'],readingLabel:value=>value,normalizeReadingRole:value=>value,researchUrl:topic=>'/?topic='+encodeURIComponent(topic),suggestedPassword:()=>'',
    clearResearchSession(){},startNotifications:()=>()=>{},detachAlerts:async()=>{},passwordChangedAlert:async()=>{},loadClinicianPanel(){},
    setupAccountSettings:()=>({activate(active){activations.push(active);nodes.get('settingsShell').hidden=!active},preferences(){},profile(){},security(){},formatTime:value=>value}),
    accountRequest:async path=>path.endsWith('/settings')?{settings:{readingMode:'general',theme:'system',saveHistory:true}}:path.endsWith('/profile')?{profile:{}}:{items:[]}};
  if(blockedTabStorage)Object.defineProperty(context,'sessionStorage',{get(){throw new Error('Storage is blocked')}});
  vm.runInNewContext(script,context,{filename:'account.js'});
  return {nodes,document,redirects,storage,authListeners,activations,client,context,get url(){return url},get reloads(){return reloads},
    async expireRestore(){const timers=[...authTimers.values()];authTimers.clear();timers.forEach(fn=>fn());await flush()},
    async dispatch(type,event){for(const listener of listeners[type]||[])listener(event);await flush()},
    async hash(value){url.hash=value;for(const listener of listeners.hashchange||[])listener({});await flush()}};
}

test('Profile and History start in the account layout without a restoration page or sign-in flash',async()=>{
  for(const section of ['#profile','#chats']){
    let resolve;const current=page({path:section,getSession:()=>new Promise(done=>{resolve=done})});
    await flush();assert.equal(current.document.title,'Account settings · HealthBrowse AI');
    assert.equal(current.document.body.classList.contains('auth-entry'),false);
    assert.equal(current.nodes.get('pageTitle').textContent,'Account settings');
    assert.equal(current.nodes.get('accountLoading').hidden,false);
    assert.equal(current.nodes.get('accountSignOut').disabled,true);
    for(const id of ['authPanel','authForm','socialOptions','authLinks','settingsShell','accountStartupNotice'])assert.equal(current.nodes.get(id).hidden,true,id);
    resolve(reply(signedIn));await flush();
    assert.equal(current.url.hash,section);assert.deepEqual(current.redirects,[]);
    assert.equal(current.nodes.get('authPanel').hidden,true);assert.equal(current.nodes.get('settingsShell').hidden,false);
    assert.equal(current.document.title,'Account settings · HealthBrowse AI');assert.equal(current.authListeners.length,1);
    assert.equal(current.nodes.get('accountLoading').hidden,true);assert.equal(current.nodes.get('accountSignOut').disabled,false);
  }
});

test('restore error shows retry without credentials and retry does not duplicate listeners or options',async()=>{
  let calls=0;const current=page({getSession:async()=>++calls===1?{error:new Error('Failed to fetch')}:reply(signedIn)});
  await flush();assert.equal(current.nodes.get('authRetry').hidden,false);
  for(const id of ['authForm','socialOptions','authLinks'])assert.equal(current.nodes.get(id).hidden,true,id);
  assert.equal(current.url.hash,'#profile');assert.deepEqual(current.redirects,[]);
  await current.nodes.get('authRetry').onclick();await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,false);assert.equal(current.authListeners.length,1);
  assert.equal(current.nodes.get('readingMode').options.length,2);assert.equal(current.nodes.get('profileRole').options.length,3);
});

test('blocked browser storage shows an actionable retry instead of an endless loading page',async()=>{
  const current=page({blockedTabStorage:true});await flush();
  assert.equal(current.nodes.get('authRetry').hidden,false);
  assert.match(current.nodes.get('accountStartupStatus').textContent,/storage is unavailable/);
  assert.equal(current.nodes.get('authForm').hidden,true);
  current.nodes.get('authRetry').onclick();assert.equal(current.nodes.get('authRetry').hidden,false);
  assert.equal(current.authListeners.length,0);assert.deepEqual(current.redirects,[]);
});

test('password and OTP success stay on the originally requested account section',async()=>{
  for(const [method,section] of [['password','#profile'],['otp','#chats']]){
    const current=page({path:(method==='otp'?'?view=otp':'')+section,getSession:async()=>reply(null)});await flush();
    assert.equal(current.nodes.get('authForm').hidden,false);
    current.nodes.get('email').value='fixture@example.test';current.nodes.get('password').value='fixture-password';
    await current.nodes.get('authForm').onsubmit({preventDefault(){}});
    if(method==='otp'){current.nodes.get('code').value='123456';await current.nodes.get('authForm').onsubmit({preventDefault(){}})}
    await flush();assert.equal(current.url.hash,section);assert.equal(current.url.search,'');
    assert.deepEqual(current.redirects,[]);assert.equal(current.nodes.get('settingsShell').hidden,false);
  }
});

test('sign-out after navigating to History saves the current destination for OAuth and OTP',async()=>{
  const current=page();await flush();assert.equal(current.storage.getItem(accountReturnKey),null);
  await current.hash('#chats');current.authListeners[0]('SIGNED_OUT',null);await flush();
  assert.equal(current.nodes.get('authPanel').hidden,false);
  assert.equal(current.storage.getItem(accountReturnKey),'#chats');
  assert.ok(current.nodes.get('otpLink').href.endsWith('#chats'));
  await current.nodes.get('google').onclick();
  assert.equal(current.storage.getItem(accountReturnKey),'#chats');
  const callback=createAccountNavigation(new URL('https://health.example/account.html?code=fixture'),current.storage);
  assert.equal(callback.section(''),'#chats');
});

test('signed-in event restores a previously signed-out account page without revisiting the desk',async()=>{
  const current=page({path:'#chats',getSession:async()=>reply(null)});await flush();
  assert.equal(current.nodes.get('authPanel').hidden,false);
  current.authListeners[0]('SIGNED_IN',signedIn);await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,false);assert.equal(current.url.hash,'#chats');
  assert.deepEqual(current.redirects,[]);
});

test('account switching clears rendered research before loading the next owner',async()=>{
  const current=page();await flush();
  current.nodes.get('accountChats').append({textContent:'owner A chat'});
  current.nodes.get('savedItems').append({textContent:'owner A saved research'});
  let release;current.context.accountRequest=()=>new Promise(resolve=>{release=resolve});
  current.authListeners[0]('SIGNED_IN',{...signedIn,user:{id:'second-user'}});await flush();
  assert.equal(current.nodes.get('accountChats').children.length,0);assert.equal(current.nodes.get('savedItems').children.length,0);
  assert.ok(current.activations.includes(false));assert.equal(typeof release,'function');
});

test('a stalled restore offers inline Retry and late success opens the requested section without a second lookup',async()=>{
  let release,calls=0;
  const current=page({path:'#chats',getSession:()=>{calls++;return new Promise(resolve=>{release=resolve})}});
  await flush();await current.expireRestore();
  assert.equal(current.nodes.get('accountStartupNotice').hidden,false);
  assert.equal(current.nodes.get('authRetry').hidden,false);
  assert.equal(current.nodes.get('authPanel').hidden,true);assert.equal(current.document.body.classList.contains('auth-entry'),false);
  const retry=current.nodes.get('authRetry').onclick();await flush();assert.equal(calls,1);
  release(reply(signedIn));await retry;await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,false);assert.equal(current.nodes.get('accountStartupNotice').hidden,true);
  assert.equal(current.url.hash,'#chats');assert.equal(current.authListeners.length,1);assert.equal(calls,1);
});

test('a late successful restore recovers automatically after the visible deadline',async()=>{
  let release;const current=page({getSession:()=>new Promise(resolve=>{release=resolve})});
  await flush();await current.expireRestore();assert.equal(current.nodes.get('authRetry').hidden,false);
  release(reply(signedIn));await flush();
  assert.equal(current.nodes.get('accountLoading').hidden,true);assert.equal(current.nodes.get('accountStartupNotice').hidden,true);
  assert.equal(current.nodes.get('settingsShell').hidden,false);assert.deepEqual(current.redirects,[]);
});

test('slow account data does not restart authentication or show a startup timeout',async()=>{
  const current=page();current.context.accountRequest=()=>new Promise(()=>{});
  await flush();await current.expireRestore();
  assert.equal(current.nodes.get('settingsShell').hidden,false);
  assert.equal(current.nodes.get('accountStartupNotice').hidden,true);assert.equal(current.nodes.get('accountLoading').hidden,true);
});

test('Back and Forward restore the account section in place without reloading or exposing the cached owner',async()=>{
  const current=page({path:'#chats'});await flush();
  current.nodes.get('accountChats').append({textContent:'previous private chat'});
  await current.dispatch('pagehide',{persisted:true});
  assert.equal(current.nodes.get('settingsShell').hidden,true);assert.equal(current.nodes.get('accountChats').children.length,0);
  let release;current.client.auth.getSession=()=>new Promise(resolve=>{release=resolve});
  await current.dispatch('pageshow',{persisted:true});
  assert.equal(current.reloads,0);assert.equal(current.nodes.get('settingsShell').hidden,true);
  release(reply(signedIn));await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,false);assert.equal(current.url.hash,'#chats');assert.equal(current.authListeners.length,1);
});

test('a session ended while the page was cached opens sign-in without exposing the cached account',async()=>{
  const current=page();await flush();await current.dispatch('pagehide',{persisted:true});
  current.client.auth.getSession=async()=>reply(null);
  await current.dispatch('pageshow',{persisted:true});
  assert.equal(current.reloads,0);assert.equal(current.nodes.get('settingsShell').hidden,true);
  assert.equal(current.nodes.get('authForm').hidden,false);assert.equal(current.nodes.get('accountLoading').hidden,true);
  assert.equal(current.document.title,'Sign in · HealthBrowse AI');
});

test('sign-out during Back/Forward revalidation invalidates a late stale restoration result',async()=>{
  const current=page();await flush();await current.dispatch('pagehide',{persisted:true});
  let release;current.client.auth.getSession=()=>new Promise(resolve=>{release=resolve});
  await current.dispatch('pageshow',{persisted:true});
  current.authListeners[0]('SIGNED_OUT',null);await flush();
  release(reply(signedIn));await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,true);assert.equal(current.nodes.get('authForm').hidden,false);
  assert.equal(current.document.title,'Sign in · HealthBrowse AI');assert.equal(current.reloads,0);
});

test('account switch during a pending restore keeps the new owner and discards the old result',async()=>{
  const current=page();await flush();await current.dispatch('pagehide',{persisted:true});
  let release;current.client.auth.getSession=()=>new Promise(resolve=>{release=resolve});
  await current.dispatch('pageshow',{persisted:true});
  const second={...signedIn,user:{id:'second-user'}};
  current.authListeners[0]('SIGNED_IN',second);await flush();
  assert.equal(current.nodes.get('settingsShell').hidden,false);
  release(reply(signedIn));await flush();
  assert.equal(vm.runInNewContext('session.user.id',current.context),'second-user');
  assert.equal(current.nodes.get('accountLoading').hidden,true);assert.equal(current.reloads,0);
});

test('Back/Forward and account switching discard an armed destructive confirmation',async()=>{
  for(const transition of ['pagehide','account-switch']){
    const current=page();await flush();
    current.nodes.get('deleteChatsDialog').showModal();
    current.nodes.get('deleteConfirmation').value='DELETE';current.nodes.get('confirmDeleteChats').disabled=false;
    if(transition==='pagehide')await current.dispatch('pagehide',{persisted:true});
    else {current.authListeners[0]('SIGNED_IN',{...signedIn,user:{id:'new-owner'}});await flush()}
    assert.equal(current.nodes.get('deleteChatsDialog').open,false);
    assert.equal(current.nodes.get('deleteConfirmation').value,'');assert.equal(current.nodes.get('confirmDeleteChats').disabled,true);
  }
});

test('Back during an unfinished interactive sign-in reloads without enabling a second login',async()=>{
  const current=page({getSession:async()=>reply(null)});await flush();
  let release,calls=0;
  current.client.auth.signInWithPassword=()=>{calls++;return new Promise(resolve=>{release=resolve})};
  current.nodes.get('email').value='fixture@example.test';current.nodes.get('password').value='fixture-password';
  const pending=current.nodes.get('authForm').onsubmit({preventDefault(){}});await flush();
  await current.dispatch('pagehide',{persisted:true});await current.dispatch('pageshow',{persisted:true});
  assert.equal(current.reloads,1);assert.equal(current.nodes.get('authSubmit').disabled,true);
  await current.nodes.get('authForm').onsubmit({preventDefault(){}});assert.equal(calls,1);
  release(reply(signedIn));await pending;
});
