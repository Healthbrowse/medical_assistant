// Match Wrangler's D1 migration journal so normal CLI migrations can follow.
const createJournal=`CREATE TABLE IF NOT EXISTS d1_migrations (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
 applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`;
const completed=new WeakSet();
const migrations=typeof HEALTHBROWSE_STAGING_MIGRATIONS==='undefined'?[]:HEALTHBROWSE_STAGING_MIGRATIONS;
const branch=typeof HEALTHBROWSE_BUILD_BRANCH==='undefined'?'':HEALTHBROWSE_BUILD_BRANCH;

async function applyMissing(db){
 const journal=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'").bind().first();
 const applied=new Set(journal?(await db.prepare('SELECT name FROM d1_migrations').bind().all()).results.map(row=>row.name):[]);
 const pending=migrations.filter(entry=>!applied.has(entry.name));
 if(!pending.length)return;
 const columns=new Set((await db.prepare('PRAGMA table_info(hb_accounts)').bind().all()).results.map(row=>row.name));
 const batch=[db.prepare(createJournal).bind()];
 for(const {name,statements} of pending){
  for(const {sql,column} of statements){
   if(!column||!columns.has(column))batch.push(db.prepare(sql).bind());
  }
  batch.push(db.prepare('INSERT OR IGNORE INTO d1_migrations(name) VALUES(?)').bind(name));
 }
 // D1 rolls back the entire batch if any statement fails, including the journal entries.
 await db.batch(batch);
}

export function isStagingWorkspace(env){
 const stagingPreview=env.HEALTHBROWSE_ENV==='preview'&&['staging','feature/openbiollm-clinician-integration','feature/clinician-imaging-onboarding'].includes(branch);
 return env.HEALTHBROWSE_ENV==='staging'||stagingPreview;
}

export async function prepareStagingWorkspace(env){
 if(!isStagingWorkspace(env)||!migrations.length||!env.DB||completed.has(env.DB))return;
 const db=env.DB.withSession?.('first-primary')??env.DB;
 try{await applyMissing(db)}
 catch(error){
  // Two isolates can read the same pre-migration column list before either batch commits.
  if(![error?.message,error?.cause?.message].some(msg=>/duplicate column name:/i.test(msg)))throw error;
  await applyMissing(db);
 }
 // Cache only successful completion. Each request performs its own I/O.
 completed.add(env.DB);
}
