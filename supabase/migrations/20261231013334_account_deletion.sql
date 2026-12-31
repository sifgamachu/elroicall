-- Only the authenticated account-deletion Edge Function may execute these RPCs.
-- A durable marker makes storage/provider failures retryable without resuming calls.
create table public.account_deletion_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  not_before timestamptz not null default now()
);
alter table public.account_deletion_requests enable row level security;
revoke all on public.account_deletion_requests from public, anon, authenticated;
grant all on public.account_deletion_requests to service_role;
create policy account_deletion_service on public.account_deletion_requests for all to service_role using (true) with check (true);

create table public.account_deletion_settings (
  id boolean primary key default true check(id),
  revenuecat_required boolean not null default true
);
insert into public.account_deletion_settings(id) values(true);
alter table public.account_deletion_settings enable row level security;
revoke all on public.account_deletion_settings from public, anon, authenticated;
grant all on public.account_deletion_settings to service_role;
create policy account_deletion_settings_service on public.account_deletion_settings for all to service_role using(true) with check(true);
-- Set revenuecat_required=false only after verifying purchases have never been
-- enabled and there is no subscriber data. Enable it before enabling purchases.

-- The JWT is verified by Auth first. Checking its session separately rejects a
-- signed-out but otherwise unexpired token for this destructive operation.
create function public.account_deletion_session(p_user uuid, p_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.sessions where id = p_session and user_id = p_user and (not_after is null or not_after > now()));
$$;

-- These guards also apply to direct browser writes protected by existing RLS.
-- SECURITY DEFINER is needed only to read the service-only deletion marker.
create function public.account_deletion_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid;
begin
  -- ON DELETE SET NULL for a removed schedule is cleanup, not a new write.
  if tg_table_name = 'phone_booking_drafts' and tg_op = 'UPDATE' then
    if new.schedule_id is null and old.schedule_id is not null and
       (to_jsonb(new) - 'schedule_id') = (to_jsonb(old) - 'schedule_id') then
      return new;
    end if;
  end if;
  if tg_table_name = 'lesson_jobs' then
    select user_id into owner_id from public.lesson_schedules where id = new.schedule_id;
  else
    owner_id := new.user_id;
    if tg_table_name = 'phone_booking_drafts' and owner_id is null then
      select user_id into owner_id from public.portal_accounts where phone = new.phone and phone_verified;
    end if;
  end if;
  if owner_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 0));
    if exists(select 1 from public.account_deletion_requests where user_id = owner_id) then
      raise exception 'Account deletion is in progress. Return to Delete account to finish.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.account_deletion_guard() from public, anon, authenticated;

do $$
declare target text;
begin
  foreach target in array array[
    'portal_accounts','member_preferences','lesson_schedules','phone_booking_drafts',
    'member_memory_settings','member_memory_notes','member_memory_handoffs',
    'calling_identities','calling_access_sessions','bible_journey_members',
    'bible_reading_progress','bible_journey_notes','elroi_study_progress'
  ] loop
    if to_regclass('public.' || target) is not null then
      execute format('create trigger account_deletion_guard before insert or update on public.%I for each row execute function public.account_deletion_guard()', target);
    end if;
  end loop;
end;
$$;
-- Existing workers may still record their provider result; new jobs are blocked.
create trigger account_deletion_guard before insert on public.lesson_jobs
for each row execute function public.account_deletion_guard();

create function public.account_deletion_prepare(p_user uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare pending public.account_deletion_requests; phone_number text; drain_until timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  select * into pending from public.account_deletion_requests where user_id = p_user;
  if not found then
    -- Wait for already leased speech work to settle before deleting its files.
    -- Delivery has a 15-second provider deadline; a ringing call can still arrive.
    select greatest(now(),
      coalesce(max(case when j.status = 'preparing' then greatest(j.lease_until, now() + interval '2 minutes') + interval '15 seconds'
                        when j.status = 'dialing' then now() + interval '30 seconds' end), now()))
    into drain_until from public.lesson_jobs j join public.lesson_schedules s on s.id = j.schedule_id where s.user_id = p_user;
    select phone into phone_number from public.portal_accounts where user_id = p_user and phone_verified;
    update public.lesson_schedules set active = false, next_run_at = null, paused_at = now() where user_id = p_user;
    update public.lesson_jobs j set status = 'cancelled', finished_at = now()
      from public.lesson_schedules s where j.schedule_id = s.id and s.user_id = p_user and j.status in ('queued','preparing','ready');
    -- Current verified phone controls delivery, not ownership of older history.
    if phone_number is not null then
      update public.call_schedules set active = false where phone = phone_number and active;
      update public.phone_booking_drafts set status = 'cancelled' where phone = phone_number and status in ('draft','queued','dialing','submitted','uncertain');
    end if;
    update public.phone_booking_drafts set status = 'cancelled' where user_id = p_user and status in ('draft','queued','dialing','submitted','uncertain');
    update public.calling_access_sessions set status = 'ended', expires_at = now(), deadline_at = now() where user_id = p_user;
    update public.member_memory_settings set enabled = false where user_id = p_user;
    insert into public.account_deletion_requests(user_id,not_before) values(p_user,drain_until) returning * into pending;
  end if;
  return jsonb_build_object('ready', pending.not_before <= now(), 'retry_after', greatest(0,ceil(extract(epoch from pending.not_before - now())))::integer);
end;
$$;

create function public.account_deletion_manifest(p_user uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'revenuecat_required', coalesce((select revenuecat_required from public.account_deletion_settings where id), true),
    'job_ids', coalesce((select jsonb_agg(j.id) from public.lesson_jobs j join public.lesson_schedules s on s.id = j.schedule_id where s.user_id = p_user), '[]'::jsonb),
    'shared_media', exists(select 1 from storage.objects o join public.elroi_media m on m.storage_path = o.name where o.bucket_id = 'elroi-media' and o.owner_id = p_user::text),
    'objects', coalesce((select jsonb_agg(jsonb_build_object('bucket',o.bucket_id,'name',o.name)) from storage.objects o
      where o.owner_id = p_user::text and not exists(select 1 from public.elroi_media m where o.bucket_id = 'elroi-media' and m.storage_path = o.name)), '[]'::jsonb)
  );
$$;

create function public.account_deletion_purge(p_user uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare owned_calls text[];
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists(select 1 from public.account_deletion_requests where user_id = p_user and not_before <= now()) then
    raise exception 'Account cleanup is not ready';
  end if;
  -- A phone number alone cannot establish historical ownership. These are exact
  -- call IDs explicitly linked to this account, including linked booking callbacks.
  select array_agg(distinct call_sid) into owned_calls from (
    select call_sid from public.calling_access_sessions where user_id = p_user
    union all select call_sid from public.member_memory_handoffs where user_id = p_user
    union all select j.call_sid from public.lesson_jobs j join public.lesson_schedules s on s.id = j.schedule_id where s.user_id = p_user
    union all select source_call_sid from public.phone_booking_drafts where user_id = p_user
    union all select callback_sid from public.phone_booking_drafts where user_id = p_user
  ) linked where call_sid is not null;
  delete from public.calls where call_sid = any(owned_calls);
  delete from public.call_sessions where call_sid = any(owned_calls);
  delete from public.calling_guest_passes where call_sid = any(owned_calls);
  -- Remaining owned rows (including PIN salts/digests) cascade with Auth deletion.
  -- Do not delete phone-only callers, gifts, intakes or shared publisher content.
end;
$$;

revoke all on function public.account_deletion_session(uuid,uuid), public.account_deletion_prepare(uuid), public.account_deletion_manifest(uuid), public.account_deletion_purge(uuid) from public, anon, authenticated;
grant execute on function public.account_deletion_session(uuid,uuid), public.account_deletion_prepare(uuid), public.account_deletion_manifest(uuid), public.account_deletion_purge(uuid) to service_role;
