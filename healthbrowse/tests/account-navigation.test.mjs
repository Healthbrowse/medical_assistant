import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountNavigation,accountReturnKey,supportReturnKey} from '../dist/account-navigation.js';

const origin='https://health.example';
const memory=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)}};
const open=(path,storage)=>createAccountNavigation(new URL(path,origin),storage);

test('Profile and History survive method switches, a reload, and successful password or code login',()=>{
  for(const section of ['#profile','#chats']){
    const storage=memory();let nav=open('/account.html'+section,storage);
    for(const mode of ['otp','forgot','login']){
      const next=nav.view('/account.html'+(mode==='login'?'':'?view='+mode),section);
      assert.ok(next.endsWith(section));nav=open(next,storage);
    }
    assert.equal(nav.view('/account.html',section),'/account.html'+section);
    assert.equal(nav.section(''),section);
    nav.complete();assert.equal(storage.getItem(accountReturnKey),null);
  }
});

test('OAuth callback restores only this tab’s named destination and consumes it once',()=>{
  const storage=memory();open('/account.html#chats',storage);
  const callback=open('/account.html?code=fixture&sb_flow_id=fixture-flow',storage);
  assert.equal(callback.view('/account.html',''),'/account.html#chats');
  callback.complete();assert.equal(open('/account.html',storage).section(''),'');
  assert.equal(open('/account.html?code=other',memory()).section(''),'');
});

test('explicit account destination supersedes stale callback intent and a plain entry clears it',()=>{
  const storage=memory();open('/account.html#profile',storage);
  assert.equal(open('/account.html?code=fixture#chats',storage).section(''),'#chats');
  assert.equal(open('/account.html',storage).section(''),'');
  assert.equal(storage.getItem(accountReturnKey),null);
});

test('existing support returns survive callback and method switches without arbitrary redirects',()=>{
  for(const path of ['/feedback.html','/contact.html']){
    const storage=memory(),nav=open('/account.html?returnTo='+encodeURIComponent(path),storage);
    assert.equal(new URL(nav.view('/account.html?view=otp',''),origin).searchParams.get('returnTo'),path);
    const callback=open('/account.html?code=fixture',storage);assert.equal(callback.returnTo,path);
    callback.complete();assert.equal(storage.getItem(supportReturnKey),null);
  }
  for(const unsafe of ['https://evil.example','//evil.example','/account.html#chats','/feedback.html/extra','/contact.html?secret=1','/feedback.html/../contact.html','/%66eedback.html']){
    const storage=memory(),nav=open('/account.html?returnTo='+encodeURIComponent(unsafe),storage);
    assert.equal(nav.returnTo,null);assert.equal(nav.view('/account.html',''),'/account.html');
  }
});

test('unknown fragments and tampered stored destinations are never navigation targets',()=>{
  for(const unsafe of ['https://evil.example','//evil.example','#unknown','#%70rofile','#profile?next=https://evil.example']){
    const storage=memory();storage.setItem(accountReturnKey,unsafe);
    const nav=open('/account.html?code=fixture',storage);assert.equal(nav.section(''), '');
    assert.equal(nav.view('/account.html',unsafe),'/account.html');
    assert.throws(()=>nav.view('https://evil.example/account.html',''),/Invalid/);
  }
});

test('blocked destination storage does not prevent the current page returning to Profile',()=>{
  const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
  const nav=open('/account.html#profile',blocked);
  assert.equal(nav.view('/account.html?view=otp',''),'/account.html?view=otp#profile');
});
