-- A verified number proves who holds it now, not who held it before. Record when each
-- account held a number so recycled or shared phones never expose earlier calls.
create table public.portal_phone_ownership (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 phone text not null,
 verified_at timestamptz not null default now(),
 released_at timestamptz
);
create unique index portal_phone_ownership_current on public.portal_phone_ownership(user_id) where released_at is null;
alter table public.portal_phone_ownership enable row level security;
revoke all on public.portal_phone_ownership from public,anon,authenticated;
grant all on public.portal_phone_ownership to service_role;
create policy portal_phone_ownership_service on public.portal_phone_ownership for all to service_role using(true) with check(true);

-- A trigger covers every path that verifies a number, including phone booking.
create function public.portal_track_phone_ownership() returns trigger language plpgsql security invoker set search_path=public as $$
declare held text:=case when new.phone_verified then new.phone end;
begin
 update portal_phone_ownership set released_at=now() where user_id=new.user_id and released_at is null and phone is distinct from held;
 if held is not null then
  insert into portal_phone_ownership(user_id,phone) values(new.user_id,held) on conflict(user_id) where released_at is null do nothing;
 end if;
 return new;
end; $$;
create trigger portal_track_phone_ownership after insert or update of phone,phone_verified on public.portal_accounts
for each row execute function public.portal_track_phone_ownership();
-- The original verification time was not stored. updated_at is never earlier than it,
-- so this can hide some of a member's own older calls but cannot reveal someone else's.
insert into public.portal_phone_ownership(user_id,phone,verified_at)
select user_id,phone,coalesce(updated_at,now()) from public.portal_accounts where phone_verified and phone is not null;

create function public.portal_owned_calls(p_user uuid) returns setof public.calls language sql stable security invoker set search_path=public as $$
 select h.* from calls h where exists(
  select 1 from portal_phone_ownership o join callers c on c.phone=o.phone
  where o.user_id=p_user and c.id=h.caller_id and h.created_at>=o.verified_at and (o.released_at is null or h.created_at<o.released_at));
$$;
create function public.portal_call_history(p_user uuid) returns jsonb language sql stable security invoker set search_path=public as $$
 select jsonb_build_object(
  'total',(select count(*) from portal_owned_calls(p_user)),
  'items',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'figure_name',r.figure_name,'summary',r.summary,'created_at',r.created_at) order by r.created_at desc)
   from (select * from portal_owned_calls(p_user) order by created_at desc limit 50) r),'[]'::jsonb));
$$;

-- Account deletion previously left these summaries behind. They are now provably the
-- member's own. Calls outside an ownership window still belong to nobody we can identify.
alter function public.account_deletion_purge(uuid) rename to account_deletion_purge_linked;
create function public.account_deletion_purge(p_user uuid) returns void language plpgsql security invoker set search_path='' as $$
declare owned_sids text[];
begin
 select array_agg(call_sid) filter(where call_sid is not null) into owned_sids from public.portal_owned_calls(p_user);
 -- Runs first: it holds the account lock and refuses unless deletion was prepared.
 perform public.account_deletion_purge_linked(p_user);
 delete from public.calls where id in (select id from public.portal_owned_calls(p_user));
 delete from public.call_sessions where call_sid=any(owned_sids);
end; $$;

-- The free first call is keyed to caller ID, which can be forged. Bound the daily total.
alter table public.calling_security_settings add column guest_daily_limit integer not null default 100 check(guest_daily_limit>=0);
create index calling_guest_passes_used on public.calling_guest_passes(used_at);
create function public.calling_guest_capacity() returns boolean language sql stable security invoker set search_path=public as $$
 select (select count(*) from calling_guest_passes where used_at>now()-interval '1 day')<coalesce((select guest_daily_limit from calling_security_settings where id),0);
$$;
create function public.calling_guest_budget() returns trigger language plpgsql security invoker set search_path=public as $$
begin
 if tg_table_name='calling_access_sessions' then
  -- Decline before the greeting instead of after the caller has accepted.
  if new.status='pending_guest' and not calling_guest_capacity() then new.status:='blocked'; end if;
 else
  perform pg_advisory_xact_lock(hashtextextended('calling-guest-budget',11));
  if not calling_guest_capacity() then raise exception 'Guest calls are full today'; end if;
 end if;
 return new;
end; $$;
create trigger calling_guest_budget before insert on public.calling_access_sessions for each row execute function public.calling_guest_budget();
create trigger calling_guest_budget before insert on public.calling_guest_passes for each row execute function public.calling_guest_budget();

revoke all on function public.portal_track_phone_ownership(),public.portal_owned_calls(uuid),public.portal_call_history(uuid),public.account_deletion_purge(uuid),public.calling_guest_capacity(),public.calling_guest_budget() from public,anon,authenticated;
grant execute on function public.portal_track_phone_ownership(),public.portal_owned_calls(uuid),public.portal_call_history(uuid),public.account_deletion_purge(uuid),public.calling_guest_capacity(),public.calling_guest_budget() to service_role;
