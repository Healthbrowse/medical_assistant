import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync('dist/'+name,'utf8');
const desk=read('index.html'), account=read('account.html'), css=read('startup-splash.css');

test('both entry documents load the same first-paint brand splash with the existing identity',()=>{
  for(const page of [desk,account]){
    assert.match(page,/<link rel="stylesheet" href="\/startup-splash\.css">/);
    assert.match(page,/<img class="startup-mark" src="\/brand-mark\.svg" width="96" height="96" alt="">/);
    assert.match(page,/class="startup-wordmark"[^>]*>HealthBrowse <b>AI<\/b>/);
  }
  assert.match(desk,/<html[^>]*class="checking-session"/);
  assert.match(desk,/<section id="deskSessionStatus" class="startup-splash"[^>]*aria-busy="true">/);
  assert.match(account,/<body class="account-loading">/);
  assert.match(account,/<section id="accountStartupNotice" class="account-startup-notice startup-splash"/);
  assert.match(account,/<div id="accountLoading" class="startup-splash"[^>]*hidden>/);
  assert.match(account,/<section class="panel" id="authPanel"[^>]*hidden>/);
  assert.match(account,/id="signupLink"[^>]*>Create an account/);
});

test('shared splash masks private shell, uses theme tokens, safe areas and reduced motion',()=>{
  assert.match(css,/\.checking-session :is\(#workspaceRail,\.desk-utilities\)/);
  assert.match(css,/\.account-loading main > :not\(#accountStartupNotice\):not\(#accountLoading\)/);
  assert.match(css,/position: fixed;\s*inset: 0;/);
  assert.match(css,/env\(safe-area-inset-top\)/);
  assert.match(css,/background: var\(--paper\)/);
  assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css,/\.startup-splash\[hidden\] \{ display: none !important; \}/);
});
