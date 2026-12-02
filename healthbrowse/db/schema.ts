import {sql} from 'drizzle-orm';
import {sqliteTable,text,integer,index,uniqueIndex,primaryKey} from 'drizzle-orm/sqlite-core';
// One bounded request counter per account; no prompts, answers or model secrets.
export const modelLimits=sqliteTable('hb_model_limits',{
 userId:text('user_id').primaryKey(),bucket:integer('bucket').notNull(),requests:integer('requests').notNull()
});
export const accounts=sqliteTable('hb_accounts',{
 userId:text('user_id').primaryKey(),displayName:text('display_name').notNull().default(''),
 firstName:text('first_name').notNull().default(''),lastName:text('last_name').notNull().default(''),
 phone:text('phone').notNull().default(''),avatar:text('avatar').notNull().default(''),
 timezone:text('timezone').notNull().default('UTC'),
 buddyIntroSeen:integer('buddy_intro_seen').notNull().default(0),
 saveChats:integer('save_chats').notNull().default(1),saveHistory:integer('save_history').notNull().default(0),
 readingMode:text('reading_mode').notNull().default('General reader'),theme:text('theme').notNull().default('system'),
 historyEpoch:integer('history_epoch').notNull().default(0),createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`)
});
export const chats=sqliteTable('hb_chats',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),
 title:text('title').notNull(),topic:text('topic').notNull(),readingMode:text('reading_mode').notNull(),
 createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()
},t=>[index('hb_chats_owner_time').on(t.userId,t.updatedAt)]);
export const turns=sqliteTable('hb_chat_turns',{
 id:text('id').primaryKey(),chatId:text('chat_id').notNull().references(()=>chats.id,{onDelete:'cascade'}),
 turnJson:text('turn_json').notNull(),createdAt:text('created_at').notNull()
},t=>[index('hb_turns_chat_time').on(t.chatId,t.createdAt)]);
export const activity=sqliteTable('hb_research_history',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),
 topic:text('topic').notNull(),kind:text('kind').notNull(),section:integer('section').notNull(),createdAt:text('created_at').notNull()
},t=>[index('hb_activity_owner_time').on(t.userId,t.createdAt)]);
export const bookmarks=sqliteTable('hb_bookmarks',{
 id:text('id').primaryKey(),userId:text('user_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),
 topic:text('topic').notNull(),kind:text('kind').notNull(),title:text('title').notNull(),url:text('url').notNull().default(''),createdAt:text('created_at').notNull()
},t=>[index('hb_bookmarks_owner_time').on(t.userId,t.createdAt)]);

// Authenticated session identifiers only; no tokens or conversation content.
export const buddySessions=sqliteTable('hb_buddy_sessions',{
 userId:text('user_id').notNull().references(()=>accounts.userId,{onDelete:'cascade'}),
 sessionId:text('session_id').notNull(),
 createdAt:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`)
},t=>[primaryKey({columns:[t.userId,t.sessionId]})]);

// Private support inbox; only server code writes after verifying the account.
export const supportRequests=sqliteTable('hb_support_requests',{
 id:text('id').primaryKey(),userId:text('user_id').notNull(),kind:text('kind').notNull(),
 name:text('name').notNull().default(''),email:text('email').notNull().default(''),message:text('message').notNull(),
 category:text('category').notNull(),sentiment:text('sentiment').notNull(),status:text('status').notNull().default('received'),
 payloadDigest:text('payload_digest').notNull(),createdAt:text('created_at').notNull()
},t=>[index('hb_support_owner_time').on(t.userId,t.createdAt)]);

// Research-access decisions are scoped to the Supabase issuer and staging D1.
export const clinicianAccess=sqliteTable('hb_clinician_access',{
 issuer:text('issuer').notNull(),userId:text('user_id').notNull(),email:text('email').notNull(),
 fullName:text('full_name').notNull().default(''),authority:text('authority').notNull().default(''),
 registration:text('registration').notNull().default(''),status:text('status').notNull(),
 revision:integer('revision').notNull().default(1),reviewerId:text('reviewer_id'),
 updatedAt:text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`)
},t=>[primaryKey({columns:[t.issuer,t.userId]})]);

// The staging notification store contains event types, never clinical text.
export const notifications=sqliteTable('hb_notifications',{
 id:integer('id').primaryKey({autoIncrement:true}),issuer:text('issuer').notNull(),userId:text('user_id').notNull(),
 eventKey:text('event_key').notNull(),kind:text('kind').notNull(),createdAt:text('created_at').notNull(),seen:integer('seen').notNull().default(0)
},t=>[uniqueIndex('hb_notice_event').on(t.issuer,t.userId,t.eventKey),index('hb_notice_owner').on(t.issuer,t.userId,t.id)]);
export const pushKeys=sqliteTable('hb_push_keys',{
 origin:text('origin').primaryKey(),publicKey:text('public_key').notNull(),privateKey:text('private_key').notNull()
});
export const pushDevices=sqliteTable('hb_push_devices',{
 endpoint:text('endpoint').primaryKey(),issuer:text('issuer').notNull(),userId:text('user_id').notNull(),origin:text('origin').notNull(),
 auth:text('auth').notNull(),p256dh:text('p256dh').notNull()
},t=>[index('hb_push_owner').on(t.issuer,t.userId)]);

export const deskAgreements=sqliteTable('hb_desk_agreements',{
 issuer:text('issuer').notNull(),userId:text('user_id').notNull(),version:text('version').notNull(),acceptedAt:text('accepted_at').notNull()
},t=>[primaryKey({columns:[t.issuer,t.userId,t.version]})]);

export const licenseChunks=sqliteTable('hb_license_chunks',{
 issuer:text('issuer').notNull(),userId:text('user_id').notNull(),revision:integer('revision').notNull(),part:integer('part').notNull(),
 mime:text('mime').notNull(),iv:text('iv').notNull(),ciphertext:text('ciphertext').notNull()
},t=>[primaryKey({columns:[t.issuer,t.userId,t.revision,t.part]})]);

export const imagingAudit=sqliteTable('hb_imaging_audit',{
 id:text('id').primaryKey(),issuer:text('issuer').notNull(),userId:text('user_id').notNull(),revision:integer('revision').notNull(),
 status:text('status').notNull(),credentialRef:text('credential_ref').notNull(),createdAt:text('created_at').notNull()
});

export const licenseScanLimits=sqliteTable('hb_license_limits',{
 issuer:text('issuer').notNull(),userId:text('user_id').notNull(),hour:integer('hour').notNull(),requests:integer('requests').notNull()
},t=>[primaryKey({columns:[t.issuer,t.userId]})]);
