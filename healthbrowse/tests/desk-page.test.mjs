import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {restoreDeskSession} from '../dist/desk-session.js';
import {waitForAuth} from '../dist/auth-startup-wait.js';
import {authCallbackDestination} from '../dist/account-flows.js';

const html=readFileSync('dist/index.html','utf8');
const script=readFileSync('dist/desk-entry.js','utf8').replace(/^import .*;\n/gm,'')
 .replace("import('./entry.js')",'loadWorkspaceEntry()').replace("import('./app.js')",'loadApp()');
const signedIn={user:{id:'fixture-user'},expires_at:Math.floor(Date.now()/1000)+3600};
const reply=session=>({data:{session},error:null});
const flush=async()=>{await new Promise(setImmediate);await new Promise(setImmediate)};
function classList(initial=''){
 const values=new Set(initial.split(/\s+/).filter(Boolean));
 return {contains:key=>values.has(key),add:(...keys)=>keys.forEach(key=>values.add(key)),remove:(...keys)=>keys.forEach(key=>values.delete(key)),toggle(key,force){if(force??!values.has(key)){values.add(key);return true}values.delete(key);return false}};
}
function page({getSession=async()=>reply(signedIn),recovery=false,enterWorkspace=async()=>{},modelOption=async()=>null}={}){
 let mutations;
 const nodes=new Map([...html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"[^>]*>/g)].map(([tag,type,id])=>[id,{
  tagName:type,hidden:/\bhidden\b/.test(tag),inert:/\binert\b/.test(tag),disabled:/\bdisabled\b/.test(tag),open:false,isConnected:true,
  textContent:'',attributes:{},classList:classList(tag.match(/class="([^"]+)"/)?.[1]),
  setAttribute(key,value){this.attributes[key]=value},focus(){this.focused=true},close(){this.open=false},showModal(){this.open=true;queueMicrotask(()=>mutations?.())},
 }]));
 const timers=new Set(),listeners={},authListeners=[],redirects=[],data=new Map();
 if(recovery)data.set('hb-account-recovery','1');
 let calls=0,entries=0,apps=0,clears=0,reloads=0,activeNotices=0;
 const document={body:{},documentElement:{classList:classList('checking-session')},getElementById:id=>{assert.ok(nodes.has(id),id);return nodes.get(id)},querySelectorAll:selector=>selector==='dialog[open]'?[...nodes.values()].filter(n=>n.tagName==='dialog'&&n.open):[]};
 const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const client={auth:{getSession:()=>{calls++;return getSession(calls)},onAuthStateChange(fn){authListeners.push(fn)},signOut:async()=>({})}};
 const context={document,URL,AbortSignal,console,sessionStorage:storage,location:{href:'https://health.example/',replace:target=>redirects.push(target),reload:()=>reloads++},
  window:{addEventListener(type,listener){(listeners[type]??=[]).push(listener)}},
  getAuthClient:async()=>client,restoreDeskSession,authCallbackDestination,
  MutationObserver:class{constructor(callback){mutations=callback}observe(){}},
  waitForAuth:operation=>waitForAuth(operation,{setTimer:fn=>{timers.add(fn);return fn},clearTimer:fn=>timers.delete(fn)}),
  publicConfig:{},accountRequest:async()=>({settings:{readingMode:'general'}}),clinicianModelOption:modelOption,
  startNotifications:()=>{activeNotices++;return ()=>activeNotices--},detachAlerts:async()=>{},
  clearResearchSession(){clears++;storage.removeItem('hb-account-recovery');storage.removeItem('hb-transcript')},
  loadWorkspaceEntry:async()=>({enterResearchWorkspace:async(...args)=>{entries++;await enterWorkspace(...args)}}),loadApp:async()=>{apps++},searchUI:{fail(){throw Error('unexpected app startup failure')}},
 };
 vm.runInNewContext(script,context,{filename:'desk-entry.js'});
 return {nodes,document,storage,authListeners,redirects,context,
  get calls(){return calls},get entries(){return entries},get apps(){return apps},get clears(){return clears},get reloads(){return reloads},get activeNotices(){return activeNotices},
  dispatch(type,event={}){for(const listener of listeners[type]||[])listener(event)},
  expire(){for(const timer of [...timers]){timers.delete(timer);timer()}},
 };
}
const checking=current=>current.document.documentElement.classList.contains('checking-session');

test('desk starts with a neutral navigation shell and keeps private workspace gated until authentication',async()=>{
 let resolve;const current=page({getSession:()=>new Promise(done=>{resolve=done})});await flush();
 assert.doesNotMatch(html,/Opening your research desk|Restoring your saved session/);
 assert.equal(checking(current),true);assert.equal(current.nodes.get('main').inert,true);
 assert.equal(current.nodes.get('deskSessionPlaceholder').hidden,false);
 assert.equal(current.nodes.get('deskSessionMessage').classList.contains('session-status-accessible'),true);
 assert.equal(current.nodes.get('deskSignOut').disabled,true);assert.equal(current.entries,0);assert.equal(current.apps,0);
 resolve(reply(signedIn));await flush();
 assert.equal(checking(current),false);assert.equal(current.nodes.get('main').inert,false);
 assert.equal(current.nodes.get('deskSessionStatus').hidden,true);assert.equal(current.apps,1);assert.equal(current.authListeners.length,1);
});

test('a stalled restoration offers Retry and retries share the original session operation',async()=>{
 let resolve;const current=page({getSession:()=>new Promise(done=>{resolve=done})});await flush();
 current.expire();await flush();
 assert.equal(current.nodes.get('deskSessionRetry').hidden,false);assert.equal(current.nodes.get('deskSessionPlaceholder').hidden,true);
 assert.equal(current.clears,0);assert.deepEqual(current.redirects,[]);
 current.nodes.get('deskSessionRetry').onclick();await flush();assert.equal(current.calls,1);
 resolve(reply(signedIn));await flush();
 assert.equal(checking(current),false);assert.equal(current.entries,1);assert.equal(current.apps,1);
});

test('temporary refresh failure preserves the saved sign-in and gates old workspace data',async()=>{
 const current=page({getSession:async()=>({data:{session:null},error:new Error('network unavailable')})});await flush();
 assert.equal(current.nodes.get('deskSessionRetry').hidden,false);assert.equal(checking(current),true);
 assert.equal(current.clears,0);assert.deepEqual(current.redirects,[]);assert.equal(current.apps,0);
});

test('Back and Forward revalidate the same owner without reloads or duplicate app and auth handlers',async()=>{
 let resolve;const current=page({getSession:calls=>calls===1?reply(signedIn):new Promise(done=>{resolve=done})});await flush();
 const dialog=current.nodes.get('buddyDialog');dialog.showModal();current.storage.setItem('hb-transcript','saved chat');
 current.dispatch('pagehide',{persisted:true});
 assert.equal(checking(current),true);assert.equal(current.nodes.get('main').inert,true);assert.equal(dialog.open,false);
 current.dispatch('pageshow',{persisted:true});await flush();
 assert.equal(checking(current),true);assert.equal(current.calls,2);
 resolve(reply(signedIn));await flush();
 assert.equal(current.reloads,0);assert.equal(checking(current),false);assert.equal(dialog.open,true);
 assert.equal(current.storage.getItem('hb-transcript'),'saved chat');assert.equal(current.clears,0);
 assert.equal(current.apps,1);assert.equal(current.entries,1);assert.equal(current.authListeners.length,1);assert.equal(current.activeNotices,1);
});

test('Back after sign-out keeps cached chats hidden and returns to account sign-in',async()=>{
 const current=page({getSession:async calls=>reply(calls===1?signedIn:null)});await flush();
 current.storage.setItem('hb-transcript','previous owner chat');
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 assert.equal(checking(current),true);assert.equal(current.nodes.get('main').inert,true);
 assert.deepEqual(current.redirects,['/account.html']);assert.equal(current.storage.getItem('hb-transcript'),null);assert.equal(current.apps,1);
});

test('Back after an account switch discards the old workspace before starting the new owner',async()=>{
 const other={...signedIn,user:{id:'other-user'}};
 const current=page({getSession:async calls=>reply(calls===1?signedIn:other)});await flush();
 current.storage.setItem('hb-transcript','previous owner chat');current.nodes.get('buddyDialog').showModal();
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 assert.equal(checking(current),true);assert.equal(current.nodes.get('buddyDialog').open,false);
 assert.deepEqual(current.redirects,['/']);assert.equal(current.storage.getItem('hb-transcript'),null);assert.equal(current.apps,1);
});

test('a sign-out event supersedes a late successful restoration',async()=>{
 let resolve;const current=page({getSession:calls=>calls===1?reply(signedIn):new Promise(done=>{resolve=done})});await flush();
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 current.authListeners[0]('SIGNED_OUT',null);resolve(reply(signedIn));await flush();
 assert.equal(checking(current),true);assert.deepEqual(current.redirects,['/account.html']);assert.equal(current.apps,1);
});

test('a page restored during pending startup checks storage again before displaying any account data',async()=>{
 let resolve;const current=page({getSession:calls=>calls===1?new Promise(done=>{resolve=done}):reply(null)});await flush();
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 assert.equal(current.calls,1);resolve(reply(signedIn));await flush();
 assert.equal(current.calls,2);assert.equal(checking(current),true);assert.equal(current.apps,0);assert.equal(current.entries,0);
 assert.deepEqual(current.redirects,['/account.html']);
});

test('recovery redirects preserve the recovery marker while clearing old research state',async()=>{
 const current=page({recovery:true});await flush();
 assert.deepEqual(current.redirects,['/account.html']);assert.equal(current.storage.getItem('hb-account-recovery'),'1');
 assert.equal(current.apps,0);assert.equal(checking(current),true);
});

test('a late agreement lookup cannot open an invisible modal over the restoration Retry control',async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve});
 const current=page({enterWorkspace:async(_client,_user,{presentDialog})=>{await pending;presentDialog(current.nodes.get('welcome'),true)}});
 await flush();assert.equal(current.entries,1);
 current.expire();await flush();assert.equal(current.nodes.get('deskSessionRetry').hidden,false);
 finish();await flush();
 assert.equal(checking(current),true);assert.equal(current.nodes.get('welcome').open,false);
 assert.equal(current.nodes.get('deskSessionRetry').hidden,false);assert.equal(current.apps,0);
 current.nodes.get('deskSessionRetry').onclick();await flush();
 assert.equal(checking(current),false);assert.equal(current.nodes.get('welcome').open,true);
 assert.equal(current.entries,1);assert.equal(current.apps,1);
});

test('a late agreement completion after sign-out cannot open a stale modal',async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve});
 const current=page({enterWorkspace:async(_client,_user,{presentDialog})=>{await pending;presentDialog(current.nodes.get('welcome'),true)}});
 await flush();current.authListeners[0]('SIGNED_OUT',null);finish();await flush();
 assert.equal(current.nodes.get('welcome').open,false);assert.equal(current.apps,0);
 assert.equal(checking(current),true);assert.deepEqual(current.redirects,['/account.html']);
});

test('a deferred app import waits for the current Back navigation generation',async()=>{
 let finish,calls=0;const current=page({modelOption:()=>++calls===1?new Promise(resolve=>{finish=resolve}):Promise.resolve(null)});
 await flush();assert.equal(current.apps,0);assert.equal(checking(current),false);
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 finish(null);await flush();
 assert.equal(calls,2);assert.equal(current.apps,1);assert.equal(checking(current),false);
});

test('model readiness after sign-out cannot start the private application',async()=>{
 let finish;const current=page({modelOption:()=>new Promise(resolve=>{finish=resolve})});await flush();
 current.authListeners[0]('SIGNED_OUT',null);finish(null);await flush();
 assert.equal(current.apps,0);assert.equal(checking(current),true);assert.deepEqual(current.redirects,['/account.html']);
});

test('a late private dialog stays closed until cached account revalidation succeeds',async()=>{
 let finish;const current=page({getSession:calls=>calls===1?reply(signedIn):new Promise(resolve=>{finish=resolve})});await flush();
 current.dispatch('pagehide',{persisted:true});current.dispatch('pageshow',{persisted:true});await flush();
 // Represents an attachment parser that finished after pagehide.
 current.nodes.get('buddyDialog').showModal();await flush();
 assert.equal(current.nodes.get('buddyDialog').open,false);assert.equal(checking(current),true);
 finish(reply(signedIn));await flush();
 assert.equal(current.nodes.get('buddyDialog').open,true);assert.equal(checking(current),false);
});
