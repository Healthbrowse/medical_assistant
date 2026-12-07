import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {checkBuildRoot} from '../scripts/check-workers-build-root.mjs';

const appRoot=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot=resolve(appRoot, '..');
const guard=resolve(appRoot,'scripts/check-workers-build-root.mjs');

test('Workers build guard accepts the healthbrowse project root',()=>{
 assert.equal(checkBuildRoot(appRoot),appRoot);
 const result=spawnSync(process.execPath,[guard],{cwd:appRoot,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout,/working directory verified: healthbrowse/);
});

test('Workers build guard rejects the monorepo root without any deployment',()=>{
 assert.throws(()=>checkBuildRoot(repoRoot),/Root directory to healthbrowse/);
 const result=spawnSync(process.execPath,[guard],{cwd:repoRoot,encoding:'utf8'});
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/Root directory to healthbrowse/);
});

test('npm prebuild verifies the root before the build; Wrangler lives beneath healthbrowse',()=>{
 const pkg=JSON.parse(readFileSync(resolve(appRoot,'package.json'),'utf8'));
 const wrangler=JSON.parse(readFileSync(resolve(appRoot,'wrangler.jsonc'),'utf8'));
 assert.equal(pkg.scripts.prebuild,'node scripts/check-workers-build-root.mjs');
 assert.equal(pkg.scripts.build.startsWith('npm run build:desk'),true);
 assert.equal(wrangler.main,'dist/server/index.js');
 assert.equal(wrangler.name,'healthbrowse-ai');
 assert.equal(wrangler.env.staging.name,'staging-healthbrowse-ai');
});
