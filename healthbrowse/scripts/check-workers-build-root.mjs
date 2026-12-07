// Guard the monorepo build boundary. Cloudflare Workers Builds stores its
// Root directory setting outside this repository; this checks the checkout
// working directory used by its build command, not the dashboard setting.
import {existsSync, realpathSync} from 'node:fs';
import {dirname, resolve, basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const appRoot=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const required=['package.json','package-lock.json','wrangler.jsonc',
 'client/research-desk.css','scripts/build-worker.mjs'];

export function checkBuildRoot(cwd=process.cwd()){
 const actual=realpathSync(cwd);
 const expected=realpathSync(appRoot);
 if(basename(expected)!=='healthbrowse' || actual!==expected){
  throw Error('Wrong Workers build directory. Set Cloudflare Settings > Build > Root directory to healthbrowse, then run npm run build from healthbrowse/.');
 }
 for(const file of required){
  if(!existsSync(resolve(expected,file)))throw Error('Missing HealthBrowse build input: '+file);
 }
 return expected;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  checkBuildRoot();
  console.info('HealthBrowse build working directory verified: healthbrowse/');
 }catch(error){
  console.error(error.message);
  process.exitCode=1;
 }
}
