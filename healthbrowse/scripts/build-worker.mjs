import {readFile,readdir,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {stagingMigrations} from './staging-schema.mjs';
const mimes={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',webmanifest:'application/manifest+json',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',ico:'image/x-icon',woff2:'font/woff2',txt:'text/plain'};
await build({entryPoints:['client/buddy-deck-worker.mjs'],outfile:'dist/buddy-deck-worker.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true});
const assets={};
for(const entry of await readdir('dist',{withFileTypes:true})){
  const ext=entry.name.split('.').pop(),type=mimes[ext];
  if(entry.isFile()&&type){
    const file=await readFile('dist/'+entry.name);
    const base64=(type.startsWith('image/') && ext!=='svg') || ext==='woff2';
    assets['/'+entry.name]={text:file.toString(base64?'base64':'utf8'),base64,type};
  }
}
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
const source="import {respond} from './worker/routes.mjs';\nconst assets="+JSON.stringify(assets)+";\nexport default {fetch(request,env,ctx){return respond(request,env,assets,ctx)}};";
// Workers Builds supplies the Git branch at build time. Only this public
// identifier is embedded. Credentials and feature switches remain runtime bindings.
const buildBranch=process.env.WORKERS_CI==='1' ? process.env.WORKERS_CI_BRANCH || '' : '';
await build({stdin:{contents:source,resolveDir:process.cwd(),sourcefile:'worker-entry.mjs'},
  define:{HEALTHBROWSE_BUILD_BRANCH:JSON.stringify(buildBranch),
    HEALTHBROWSE_STAGING_MIGRATIONS:JSON.stringify(await stagingMigrations())},
  bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/server/index.js',minify:true});

// Workers Builds deploys from a disposable checkout. Add the private binding
// only for the named staging Preview so sibling Previews cannot reach the PC.
if(process.env.WORKERS_CI==='1'){
  const path='wrangler.jsonc';
  const config=JSON.parse(await readFile(path,'utf8'));
  const existing=config.previews.vpc_services||[];
  const services=existing.filter(service=>service.binding!=='LLAMA_SERVICE');
  if(buildBranch==='staging')services.push({binding:'LLAMA_SERVICE',service_id:'01a24071-af16-75a2-b01c-9e9890c27666'});
  if(JSON.stringify(existing)!==JSON.stringify(services)){
    config.previews.vpc_services=services;
    await writeFile(path,JSON.stringify(config,null,2)+'\n');
  }
}
