import test from 'node:test';
import assert from 'node:assert/strict';
import {createResearchAgreementCache} from '../dist/research-agreement-cache.js';
import {enterResearchWorkspace} from '../dist/entry.js';

const receipt={accepted:true,version:'research-v1',acceptedAt:'2026-12-07T00:00:00.000Z'};
const account={issuer:'https://auth.example',userId:'fixture-user'};
function memory(){
 const values=new Map();
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
function view(t){
 const dialog={open:false,opened:0,addEventListener(){},showModal(){this.open=true;this.opened++},close(){this.open=false}};
 const elements={welcome:dialog,consent:{checked:false,reportValidity(){return this.checked}},enterDesk:{},agreementStatus:{}};
 const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
 globalThis.document={getElementById:id=>elements[id],dispatchEvent(){}};
 t.after(()=>{if(prior)Object.defineProperty(globalThis,'document',prior);else delete globalThis.document});
 return elements;
}

test('confirmed agreement receipt survives new tabs and stays scoped to account, issuer and version',()=>{
 const persistent=memory(),cache=createResearchAgreementCache({...account,persistent,tab:memory()});
 assert.equal(cache.accepted(),false);assert.equal(cache.remember(receipt),true);
 assert.equal(createResearchAgreementCache({...account,issuer:'https://auth.example/',persistent,tab:memory()}).accepted(),true);
 for(const scope of [{userId:'another-user'},{issuer:'https://other-auth.example'},{version:'research-v2'}, {userId:undefined}])
  assert.equal(createResearchAgreementCache({...account,...scope,persistent,tab:memory()}).accepted(),false);
});

test('negative, malformed and obsolete responses cannot create an acceptance receipt',()=>{
 const cache=createResearchAgreementCache({...account,persistent:memory(),tab:memory()});
 for(const value of [null,{}, {...receipt,accepted:false},{...receipt,accepted:'true'},
  {...receipt,version:'research-v0'},{...receipt,acceptedAt:null},{...receipt,acceptedAt:'invalid'}]){
  assert.equal(cache.remember(value),false);assert.equal(cache.accepted(),false);
 }
});

test('blocked persistent storage falls back to the current tab without failing agreement confirmation',()=>{
 const persistent={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}},tab=memory();
 const cache=createResearchAgreementCache({...account,persistent,tab});
 assert.equal(cache.remember(receipt),true);
 assert.equal(createResearchAgreementCache({...account,persistent,tab}).accepted(),true);
 assert.equal(createResearchAgreementCache({...account}).remember(receipt),true);
});

test('an already acknowledged account opens the desk without another lookup or confirmation dialog',async t=>{
 const elements=view(t),persistent=memory();
 createResearchAgreementCache({...account,persistent}).remember(receipt);
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,request:async()=>{throw Error('Must not call the server again')}});
 assert.equal(elements.welcome.opened,0);assert.equal(elements.welcome.open,false);
});

test('first confirmation is saved on the server before later navigation can use its receipt',async t=>{
 const elements=view(t),persistent=memory(),calls=[];
 const request=async(path,options)=>{calls.push({path,options});return options?.method==='POST'?receipt:{accepted:false,version:receipt.version,acceptedAt:null}};
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,request});
 assert.equal(elements.welcome.open,true);assert.equal(calls.length,1);
 await elements.enterDesk.onclick();assert.equal(calls.length,1,'unchecked agreement is not accepted');
 elements.consent.checked=true;await elements.enterDesk.onclick();
 assert.equal(calls.length,2);assert.deepEqual(calls[1].options.body,{version:'research-v1',accepted:true});
 assert.equal(elements.welcome.open,false);
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,request});
 assert.equal(calls.length,2,'later navigation does not repeat the agreement network check');
});

test('failed lookup and rejected acceptance remain retryable and never become cached acceptance',async t=>{
 const elements=view(t),persistent=memory();let failure=true;
 const request=async()=>{if(failure)throw Error('temporary network error');return {accepted:false,version:'research-v1',acceptedAt:null}};
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,request});
 assert.equal(elements.welcome.open,true);assert.equal(elements.consent.disabled,true);
 assert.equal(elements.enterDesk.textContent,'Retry');
 failure=false;await elements.enterDesk.onclick();
 assert.equal(elements.consent.disabled,false);assert.equal(elements.welcome.open,true);
 elements.consent.checked=true;await elements.enterDesk.onclick();
 assert.match(elements.agreementStatus.textContent,/Could not save/);
 assert.equal(createResearchAgreementCache({...account,persistent}).accepted(),false);
});

test('an agreement response for another version never opens the desk or creates a receipt',async t=>{
 const elements=view(t),persistent=memory();
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,
  request:async()=>({...receipt,version:'research-v2'})});
 assert.equal(elements.welcome.open,true);assert.equal(elements.consent.disabled,true);
 assert.equal(elements.enterDesk.textContent,'Retry');
 assert.equal(createResearchAgreementCache({...account,persistent}).accepted(),false);
});

test('agreement presentation can be deferred by the desk without opening a hidden modal',async t=>{
 const elements=view(t),persistent=memory(),presented=[];
 const request=async(_path,options)=>options?.method==='POST'?receipt:{accepted:false,version:receipt.version,acceptedAt:null};
 await enterResearchWorkspace(null,{id:account.userId},{...account,persistent,request,
  presentDialog:(dialog,visible)=>presented.push({dialog,visible})});
 assert.equal(elements.welcome.opened,0);assert.equal(elements.welcome.open,false);
 assert.equal(presented.length,1);assert.equal(presented[0].dialog,elements.welcome);assert.equal(presented[0].visible,true);
 elements.consent.checked=true;await elements.enterDesk.onclick();
 assert.equal(presented.at(-1).visible,false);assert.equal(elements.welcome.opened,0);
 assert.equal(createResearchAgreementCache({...account,persistent}).accepted(),true);
});
