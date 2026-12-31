import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { before, beforeEach, after, test } from 'node:test';
import assert from 'node:assert/strict';

const db = new PGlite();
const user = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const session = '33333333-3333-4333-8333-333333333333';
const call = 'CA' + 'a'.repeat(32);
const otherCall = 'CA' + 'b'.repeat(32);
const query = (sql, params = []) => db.query(sql, params);
const prepare = async (id = user) => (await query('select public.account_deletion_prepare($1) as result', [id])).rows[0].result;
before(async () => {
  // Minimal live-schema fixture, including Auth privileges, storage ownership,
  // and the schedule SET NULL / user CASCADE interaction that cleanup depends on.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users on delete cascade, not_after timestamptz);
    create schema storage;
    create table storage.objects(bucket_id text, name text, owner_id text);
    create table public.portal_accounts(user_id uuid primary key references auth.users on delete cascade, phone text, phone_verified boolean default false, updated_at timestamptz default now());
    create table public.callers(id uuid primary key default gen_random_uuid(), phone text);
    create table public.lesson_schedules(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, active boolean default true, next_run_at timestamptz, paused_at timestamptz);
    create table public.lesson_jobs(id uuid primary key default gen_random_uuid(), schedule_id uuid references public.lesson_schedules on delete cascade, status text, lease_until timestamptz, call_sid text, finished_at timestamptz);
    create table public.phone_booking_drafts(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, schedule_id uuid references lesson_schedules on delete set null, phone text, status text, source_call_sid text, callback_sid text);
    create table public.call_schedules(id uuid primary key default gen_random_uuid(), phone text, active boolean default true);
    create table public.member_memory_settings(user_id uuid primary key references auth.users on delete cascade, enabled boolean default true);
    create table public.member_memory_handoffs(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, call_sid text);
    create table public.calling_access_sessions(call_sid text primary key, user_id uuid references auth.users on delete cascade, status text, expires_at timestamptz, deadline_at timestamptz);
    create table public.calling_guest_passes(call_sid text primary key, phone_hash text, used_at timestamptz default now());
    create table public.calling_security_settings(id boolean primary key default true);insert into public.calling_security_settings values(true);
    create table public.calls(id uuid primary key default gen_random_uuid(), call_sid text unique, caller_id uuid, figure_name text, summary text, created_at timestamptz default now());
    create table public.call_sessions(call_sid text primary key, from_phone text, summary text);
    create table public.elroi_media(storage_path text);
    grant usage on schema public,storage to service_role;
    grant select on storage.objects to service_role;
  `);
  for (const table of ['member_preferences', 'member_memory_notes', 'calling_identities', 'bible_journey_members', 'bible_reading_progress', 'bible_journey_notes', 'elroi_study_progress']) {
    await db.exec(`create table public.${table}(user_id uuid primary key references auth.users on delete cascade, private_data text);`);
  }
  await db.exec('grant all on all tables in schema public to service_role;');
  await db.exec(await readFile(new URL('../migrations/20261231013334_account_deletion.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261231190000_call_privacy_and_guest_budget.sql', import.meta.url), 'utf8'));
});
beforeEach(async () => {
  await db.exec('reset role; truncate auth.users, storage.objects, call_schedules, callers, calls, call_sessions, calling_guest_passes, elroi_media cascade;');
  await query('insert into auth.users values($1),($2)', [user, other]);
  await query('insert into auth.sessions(id,user_id) values($1,$2)', [session, user]);
  await db.exec('update account_deletion_settings set revenuecat_required=true;');
});
after(() => db.close());
async function schedule(owner = user, status = 'ready') {
  const id = (await query('insert into lesson_schedules(user_id,next_run_at) values($1,now()) returning id', [owner])).rows[0].id;
  const job = (await query('insert into lesson_jobs(schedule_id,status,lease_until) values($1,$2,now()+interval \'2 minutes\') returning id', [id, status])).rows[0].id;
  return { id, job };
}

test('public callers cannot access deletion RPCs or markers; service checks live sessions without broad Auth grants', async () => {
  await db.exec('set role authenticated;');
  for (const sql of ['select * from account_deletion_requests', 'select * from account_deletion_settings', `select account_deletion_session('${user}','${session}')`, `select account_deletion_prepare('${user}')`, `select account_deletion_manifest('${user}')`, `select account_deletion_purge('${user}')`]) await assert.rejects(query(sql), /permission denied/);
  await db.exec('reset role; set role service_role;');
  await assert.rejects(query('select * from auth.sessions'), /permission denied/);
  assert.equal((await query('select account_deletion_session($1,$2) as valid', [user, session])).rows[0].valid, true);
  assert.equal((await query('select account_deletion_session($1,$2) as valid', [other, session])).rows[0].valid, false);
  await db.exec('reset role;');
  await query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1", [session]);
  await db.exec('set role service_role;');
  assert.equal((await query('select account_deletion_session($1,$2) as valid', [user, session])).rows[0].valid, false);
  await db.exec('reset role;');
  await query('delete from auth.sessions where id=$1', [session]);
  await db.exec('set role service_role;');
  assert.equal((await query('select account_deletion_session($1,$2) as valid', [user, session])).rows[0].valid, false);
});
test('preparing deletion pauses only owned plans and delivery to the currently verified phone', async () => {
  const mine = await schedule(); const theirs = await schedule(other);
  await query('insert into portal_accounts(user_id,phone,phone_verified) values($1,$2,true),($3,$4,true)', [user, '+12025550123', other, '+12025550999']);
  await query('insert into call_schedules(phone) values($1),($2)', ['+12025550123', '+12025550999']);
  await query("insert into phone_booking_drafts(phone,status) values('+12025550123','queued')");
  await query("insert into calling_access_sessions(call_sid,user_id,status) values($1,$2,'member')", [call, user]);
  await query('insert into member_memory_settings(user_id) values($1)', [user]);
  await db.exec('set role service_role;');
  assert.equal((await prepare()).ready, true);
  const rows = (await query('select id,active from lesson_schedules')).rows;
  assert.equal(rows.find(row => row.id === mine.id).active, false); assert.equal(rows.find(row => row.id === theirs.id).active, true);
  assert.equal((await query('select status from lesson_jobs where id=$1', [mine.job])).rows[0].status, 'cancelled');
  assert.equal((await query('select status from phone_booking_drafts')).rows[0].status, 'cancelled');
  assert.equal((await query('select status from calling_access_sessions')).rows[0].status, 'ended');
  assert.equal((await query('select enabled from member_memory_settings')).rows[0].enabled, false);
  const legacy = (await query('select phone,active from call_schedules')).rows;
  assert.equal(legacy.find(row => row.phone === '+12025550123').active, false); assert.equal(legacy.find(row => row.phone === '+12025550999').active, true);
});
test('unverified phone strings never control another person’s recurring calls', async () => {
  await query('insert into portal_accounts(user_id,phone,phone_verified) values($1,$2,false)', [user, '+12025550123']);
  await query("insert into call_schedules(phone) values('+12025550123')"); await prepare();
  assert.equal((await query('select active from call_schedules')).rows[0].active, true);
});
test('in-flight audio drains once and retries cannot extend the wait or resume calls', async () => {
  await schedule(user, 'preparing');
  const first = await prepare(); assert.equal(first.ready, false); assert.ok(first.retry_after >= 134 && first.retry_after <= 136);
  const before = (await query('select not_before from account_deletion_requests')).rows[0].not_before;
  await prepare(); assert.deepEqual((await query('select not_before from account_deletion_requests')).rows[0].not_before, before);
  await assert.rejects(query('select account_deletion_purge($1)', [user]), /not ready/);
});
test('the marker prevents new personal data and scheduled jobs while preserving other accounts', async () => {
  const mine = await schedule(); await prepare(); await db.exec('set role service_role;');
  for (const sql of [
    `insert into member_preferences(user_id) values('${user}')`,
    `insert into lesson_schedules(user_id) values('${user}')`,
    `update lesson_schedules set active=true where id='${mine.id}'`,
    `insert into lesson_jobs(schedule_id,status) values('${mine.id}','ready')`,
  ]) await assert.rejects(query(sql), /deletion is in progress/);
  await query('insert into member_preferences(user_id) values($1)', [other]);
  assert.equal((await query('select count(*)::int as n from member_preferences')).rows[0].n, 1);
});
test('manifest includes only owned audio namespaces and storage objects, and flags shared publisher assets', async () => {
  const mine = await schedule(); await schedule(other);
  await query("insert into storage.objects values('scheduled-call-audio','previews/marin-v1.mp3',null),('elroi-media','videos/mine.mp4',$1),('elroi-media','videos/theirs.mp4',$2)", [user, other]);
  await db.exec('set role service_role;');
  let manifest = (await query('select account_deletion_manifest($1) as value', [user])).rows[0].value;
  assert.deepEqual(manifest.job_ids, [mine.job]); assert.deepEqual(manifest.objects, [{ bucket: 'elroi-media', name: 'videos/mine.mp4' }]); assert.equal(manifest.revenuecat_required, true);
  await query("insert into elroi_media values('videos/mine.mp4')");
  manifest = (await query('select account_deletion_manifest($1) as value', [user])).rows[0].value;
  assert.equal(manifest.shared_media, true); assert.deepEqual(manifest.objects, []);
});
test('purge deletes proven call-SID ownership while leaving unrelated phone-only history intact', async () => {
  await query("insert into calling_access_sessions(call_sid,user_id,status) values($1,$2,'ended')", [call, user]);
  for (const sid of [call, otherCall]) {
    await query('insert into calls(call_sid,summary) values($1,$2)', [sid, 'private']);
    await query("insert into call_sessions values($1,'+12025550123','private')", [sid]);
  }
  await prepare(); await db.exec('set role service_role;'); await query('select account_deletion_purge($1)', [user]);
  assert.deepEqual((await query('select call_sid from calls')).rows, [{ call_sid: otherCall }]);
  assert.deepEqual((await query('select call_sid from call_sessions')).rows, [{ call_sid: otherCall }]);
});
test('hard Auth deletion cascades sensitive rows and marker without blocking schedule FK cleanup', async () => {
  const mine = await schedule(); const theirs = await schedule(other);
  await query("insert into phone_booking_drafts(user_id,schedule_id,phone,status) values($1,$2,'+12025550123','confirmed')", [user, mine.id]);
  for (const table of ['member_preferences','member_memory_notes','calling_identities','bible_journey_members','bible_reading_progress','bible_journey_notes','elroi_study_progress']) {
    await query(`insert into ${table}(user_id,private_data) values($1,'private'),($2,'other')`, [user, other]);
  }
  await prepare(); await query('delete from auth.users where id=$1', [user]);
  for (const table of ['member_preferences','member_memory_notes','calling_identities','bible_journey_members','bible_reading_progress','bible_journey_notes','elroi_study_progress']) assert.deepEqual((await query(`select user_id from ${table}`)).rows, [{ user_id: other }]);
  assert.equal((await query('select * from account_deletion_requests')).rows.length, 0);
  assert.equal((await query('select * from phone_booking_drafts')).rows.length, 0);
  assert.deepEqual((await query('select id from lesson_schedules')).rows, [{ id: theirs.id }]);
});

test('deletion removes calls the member made on their number, and leaves an earlier holder\'s alone', async () => {
  const phone = '+12025550123';
  const caller = (await query('insert into callers(phone) values($1) returning id', [phone])).rows[0].id;
  await query('insert into portal_accounts(user_id,phone,phone_verified) values($1,$2,true)', [user, phone]);
  await query("insert into calls(call_sid,caller_id,summary,created_at) values($1,$2,'before',now()-interval '1 year'),($3,$2,'mine',now()+interval '1 minute')", [otherCall, caller, call]);
  await query("insert into call_sessions(call_sid,summary) values($1,'before'),($2,'mine')", [otherCall, call]);
  await assert.rejects(query('select account_deletion_purge($1)', [user]), /not ready/);
  await prepare();
  await db.exec('set role service_role;');
  await query('select account_deletion_purge($1)', [user]);
  await db.exec('reset role;');
  assert.deepEqual((await query('select summary from calls')).rows, [{ summary: 'before' }]);
  assert.deepEqual((await query('select summary from call_sessions')).rows, [{ summary: 'before' }]);
});
