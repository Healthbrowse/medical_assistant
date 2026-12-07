import test from 'node:test';
import assert from 'node:assert/strict';
import {settingsSection,settingsSections,passwordCriteria,setupAccountSettings} from '../dist/settings-ui.js';
import {readFileSync} from 'node:fs';
test('old account links and mobile navigation resolve to the correct settings section',()=>{
 for(const name of settingsSections)assert.equal(settingsSection('#'+name),name);
 for(const [old,next] of [['workspace','profile'],['history','chats'],['contact','help'],['feedback','help'],['deleteHistory','privacy'],['unknown','profile']])assert.equal(settingsSection('#'+old),next);
});
test('inline password criteria account for unicode byte limits and confirmation',()=>{
 assert.deepEqual(passwordCriteria('',''),{length:false,bytes:false,match:false});
 assert.deepEqual(passwordCriteria('a long unique passphrase','a long unique passphrase'),{length:true,bytes:true,match:true});
 assert.equal(passwordCriteria('😀'.repeat(20),'😀'.repeat(20)).bytes,false);
 assert.equal(passwordCriteria('a long unique passphrase','different').match,false);
});
test('settings markup keeps one ID per control and preserves every referenced account control',()=>{
 const html=readFileSync('dist/account.html','utf8');const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);
 for(const file of ['dist/account.js','dist/settings-ui.js'])for(const [,id] of readFileSync(file,'utf8').matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),file+' references '+id);
 for(const section of settingsSections)assert.ok(html.includes('data-settings-panel="'+section+'"'));
 assert.match(html,/id="profileEmail"[^>]*disabled/);assert.match(html,/id="confirmDeleteChats"[^>]*disabled/);
});
test('switching account owner clears displayed identity before the next profile loads',async t=>{
 const formFields={
  nameForm:['firstName','lastName','displayName','profilePhone','phoneCountry','profileRole','avatarUpload'],
  emailForm:['profileEmail'],changePasswordForm:['currentPassword','newPassword','confirmPassword'],
  settingsForm:['readingMode','savedTheme','settingsTimezone'],privacyForm:['saveChats','saveHistory'],
 };
 const elements=new Map([...readFileSync('dist/account.html','utf8').matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,{
  value:'',textContent:'',hidden:false,disabled:false,children:[],attributes:new Map(),
  classList:{toggle(){}},addEventListener(){},focus(){},
  append(child){this.children.push(child)},
  setAttribute(name,value){this.attributes.set(name,value)},
  removeAttribute(name){this.attributes.delete(name);if(name==='src')delete this.src},
  querySelector(){return this.button??=( {disabled:false} )},
  reset(){for(const field of formFields[id]||[])elements.get(field).value=''},
 }]));
 const globals={
  document:{getElementById:id=>elements.get(id),querySelectorAll:()=>[]},
  window:{addEventListener(){}},location:{hash:'#profile'},
  Option:function(text,value){this.text=text;this.value=value},
 };
 for(const [key,value] of Object.entries(globals)){
  const previous=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]});
 }
 let session={user:{id:'owner-a',last_sign_in_at:'2026-12-01T10:00:00Z'}};
 const settings=setupAccountSettings({
  getSession:()=>session,
  getClient:()=>({auth:{mfa:{listFactors:async()=>({data:{all:[{status:'verified'}]}})}}}),
 });
 settings.activate(true);
 settings.profile({name:'Alice Example',email:'alice@example.test',pendingEmail:'new-alice@example.test',phone:'+15555550123',avatar:'fixture-avatar',readingMode:'General'});
 settings.preferences({timezone:'Asia/Kolkata'});
 await settings.security();
 assert.match(elements.get('currentEmail').textContent,/alice@example.test/);
 assert.equal(elements.get('mfaStatus').textContent,'Enabled with provider');
 elements.get('sessionsStatus').textContent='Owner A sessions changed';
 elements.get('settingsToast').textContent='Owner A profile updated';

 settings.activate(false);
 session={user:{id:'owner-b'}};
 settings.activate(true); // The new owner's profile request has not returned yet.
 for(const id of ['currentEmail','emailStatus','sessionsStatus','sessionDetail','settingsToast'])assert.equal(elements.get(id).textContent,'',id);
 for(const id of ['firstName','lastName','profileEmail','profilePhone'])assert.equal(elements.get(id).value,'',id);
 assert.equal(elements.get('avatarPreview').src,undefined);
 assert.equal(elements.get('avatarPreview').hidden,true);
 assert.equal(elements.get('avatarInitials').textContent,'HB');
 assert.equal(elements.get('mfaStatus').textContent,'Checking status');
 assert.equal(elements.get('settingsTimezone').value,'UTC');
 elements.get('cancelEmailEdit').onclick();
 assert.equal(elements.get('profileEmail').value,'','the previous email must not remain in closure state');
 settings.profile({name:'Bob Example',email:'bob@example.test',readingMode:'General'});
 assert.equal(elements.get('currentEmail').textContent,'Current email: bob@example.test');
 assert.equal(elements.get('emailStatus').textContent,'');
});
