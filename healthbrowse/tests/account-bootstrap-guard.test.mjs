import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../dist/account-bootstrap-guard.js', import.meta.url), 'utf8');
const markup = readFileSync(new URL('../dist/account.html', import.meta.url), 'utf8');
const account = readFileSync(new URL('../dist/account.js', import.meta.url), 'utf8');

function fixture() {
  const ids = ['accountLoading','accountStartupNotice','accountStartupStatus','authRetry','authReload','authPanel','settingsShell'];
  const elements = Object.fromEntries(ids.map(id => {
    const attributes = new Map();
    const events = new Map();
    return [id, {hidden:true, textContent:'', attributes, events,
      getAttribute: key => attributes.get(key),
      setAttribute: (key,value) => attributes.set(key,value),
      addEventListener: (key,callback) => events.set(key,callback)}];
  }));
  elements.accountLoading.setAttribute('aria-busy','true');
  elements.accountStartupNotice.hidden = false;
  const events = new Map();
  let callback, delay, reloads = 0;
  runInNewContext(script, {
    document:{getElementById:id=>elements[id]},
    window:{addEventListener:(key,fn)=>events.set(key,fn)},
    location:{reload:()=>reloads++},
    setTimeout:(fn,ms)=>{callback=fn;delay=ms;return 1},
    clearTimeout:()=>{callback=undefined}
  });
  return {elements,events,fire:()=>callback(),get delay(){return delay},get reloads(){return reloads}};
}

test('static HTML provides a recovery link and hides the placeholder before any script runs', () => {
  assert.match(markup, /<section id="accountStartupNotice"[^>]*>/);
  assert.doesNotMatch(markup, /<section id="accountStartupNotice"[^>]*\bhidden\b/);
  assert.match(markup, /<a id="authReload" href="\/account.html">Reload page<\/a>/);
  assert.match(markup, /<div id="accountLoading"[^>]*\bhidden>/);
  assert.match(markup, /<noscript>/);
  assert.ok(markup.indexOf('src="account-bootstrap-guard.js"') >= 0);
  assert.ok(markup.indexOf('src="account-bootstrap-guard.js"') < markup.indexOf('src="account.js"'));
});

test('failed or missing account module has an independent bounded recovery', () => {
  const f=fixture(), e=f.elements;
  e.accountLoading.hidden=false;
  assert.equal(f.delay,12000);
  f.fire();
  assert.equal(e.accountLoading.hidden,true);
  assert.equal(e.accountLoading.getAttribute('aria-busy'),'false');
  assert.equal(e.accountStartupNotice.hidden,false);
  assert.match(e.accountStartupStatus.textContent,/reload/i);
  assert.equal(e.authRetry.hidden,true);
  assert.equal(e.authPanel.hidden,true);
  assert.equal(e.settingsShell.hidden,true);
  assert.equal(f.reloads,0);
  let prevented=false;
  e.authReload.events.get('click')({preventDefault:()=>{prevented=true}});
  assert.equal(prevented,true);
  assert.equal(f.reloads,1);
});

test('normal signed-out and signed-in views are never overwritten', () => {
  for(const id of ['authPanel','settingsShell']){
    const f=fixture(),e=f.elements;
    e.accountLoading.setAttribute('aria-busy','false');
    e.accountStartupNotice.hidden=true;
    e[id].hidden=false;
    f.fire();
    assert.equal(e.accountStartupNotice.hidden,true);
    assert.equal(e[id].hidden,false);
  }
});

test('main account timeout message and in-place retry remain intact', () => {
  const f=fixture(),e=f.elements;
  e.accountLoading.setAttribute('aria-busy','false');
  e.accountStartupStatus.textContent='Main account error';
  e.authRetry.hidden=false;
  f.fire();
  assert.equal(e.accountStartupStatus.textContent,'Main account error');
  assert.equal(e.authRetry.hidden,false);
  assert.match(account, /show\('accountLoading',!error\)/);
});

test('guard covers a blank page after restoration or a restored back-forward page', () => {
  const f=fixture(),e=f.elements;
  e.accountLoading.setAttribute('aria-busy','false');
  e.accountStartupNotice.hidden=true;
  f.fire();
  assert.equal(e.accountStartupNotice.hidden,false);
  e.accountLoading.setAttribute('aria-busy','true');
  e.accountStartupNotice.hidden=true;
  f.events.get('pageshow')({persisted:true});
  f.fire();
  assert.equal(e.accountStartupNotice.hidden,false);
  assert.equal(e.accountLoading.hidden,true);
});
