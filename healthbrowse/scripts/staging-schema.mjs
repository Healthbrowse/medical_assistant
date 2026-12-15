// Only the reviewed additive workspace migrations may run during staging bootstrap.
import {readFile} from 'node:fs/promises';
const migrations=['0000_bent_masked_marvel','0001_oval_charles_xavier','0002_mysterious_lizard',
 '0003_motionless_bedlam','0004_silly_firelord','0005_messy_payback','0006_clinician_access','0007_account_notifications','0008_clinician_imaging','0009_license_scan_limit','0010_advisory'];

export async function stagingMigrations(){
 return Promise.all(migrations.map(async tag=>{
  const name=tag+'.sql';
  const source=await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8');
  const statements=source.trim().split('--> statement-breakpoint').map(part=>{
   const sql=part.trim();
   if(/^CREATE (TABLE|UNIQUE INDEX|INDEX) /.test(sql)){
    return {sql:sql.replace(/^CREATE (TABLE|UNIQUE INDEX|INDEX) (?!IF NOT EXISTS )/,'CREATE $1 IF NOT EXISTS ')};
   }
   const addition=sql.match(/^ALTER TABLE `hb_accounts` ADD `(\w+)` /);
   if(addition)return {sql,column:addition[1]};
   throw Error('Unsupported staging schema change in '+name);
  });
  return {name,statements};
 }));
}
