// One-time recovery for the staging Preview after Wrangler replaced dashboard
// variables on deployment. Both reads and the update target this same Preview.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const deployments='https://api.cloudflare.com/client/v4/accounts/dfbc58f78995e8196b7500793ec2b9a5/workers/workers/healthbrowse-ai/previews/staging/deployments/';
const previousId='10951f13-8989-4c6d-94b5-250c9ff0f896';
const llamaServiceId='01a24071-af16-75a2-b01c-9e9890c27666';

async function recover(){
  const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
  const credentials=JSON.parse(execFileSync(process.execPath,[wrangler,'auth','token','--json'],{
    encoding:'utf8',stdio:['ignore','pipe','ignore']
  }));
  if(!credentials.token)throw new Error('Use an authenticated Wrangler session for this staging account.');
  const headers={Authorization:'Bearer '+credentials.token};
  async function deployment(id,patch){
    const response=await fetch(deployments+id,{method:patch?'PATCH':'GET',redirect:'error',headers:{
      ...headers,...(patch?{'Content-Type':'application/merge-patch+json'}:{})
    },body:patch?JSON.stringify(patch):undefined});
    if(!response.ok)throw new Error('Cloudflare returned HTTP '+response.status+' for the staging Preview.');
    const data=await response.json();
    if(!data.success||!data.result?.env)throw new Error('Cloudflare did not return a staging deployment.');
    return data.result;
  }
  const previous=await deployment(previousId);
  const current=await deployment('latest');
  if(current.env.LLAMA_SERVICE?.service_id!==llamaServiceId)throw new Error('The current deployment does not have the expected staging Ollama binding.');
  const restore=Object.create(null);
  for(const [name,binding] of Object.entries(previous.env)){
    if(Object.hasOwn(current.env,name)||binding.type!=='plain_text'||typeof binding.text!=='string')continue;
    // Wrangler carries encrypted text forward across subsequent deployments.
    restore[name]={type:'secret_text',text:binding.text};
  }
  const names=Object.keys(restore);
  if(!names.length){console.log('All prior staging text settings are present.');return;}
  console.log('Missing staging settings: '+names.join(', '));
  if(!process.argv.includes('--apply')){console.log('Run again with --apply to restore them.');return;}
  if((await deployment('latest')).id!==current.id)throw new Error('Staging changed during the check. Run again.');
  const updated=await deployment('latest',{env:restore,annotations:{'workers/message':'Restore missing settings from the prior staging Preview'}});
  if(!names.every(name=>updated.env[name]?.type==='secret_text'))throw new Error('Cloudflare did not confirm every restored setting.');
  console.log('Restored '+names.length+' settings to staging.');
}
recover().catch(error=>{
  // CLI diagnostics and API bodies can contain credentials. Print fixed errors only.
  const message=error instanceof Error&&/^(Use an authenticated|Cloudflare |The current deployment|Staging changed)/.test(error.message)
    ?error.message:'Check your network, installed dependencies and Wrangler login.';
  console.error(message);
  process.exitCode=1;
});
