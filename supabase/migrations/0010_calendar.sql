-- 0010: calendar integration for the owner's bookings.
--  • Private calendar feed (.ics): a secret link he subscribes to in Google/Apple/Outlook.
--  • Two-way Google Calendar: bookings are added to his Google Calendar, and times he's busy
--    there are blocked from booking. Google tokens are encrypted by the server (api/_google.ts)
--    and never readable from the app.

create table public.owner_calendar (
  id int primary key default 1 check (id = 1),
  feed_token text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  block_busy boolean not null default true,
  google_email text,
  google_refresh_cipher text,
  google_calendar_id text not null default 'primary',
  google_connected_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.owner_calendar default values;
alter table public.owner_calendar enable row level security;
-- No policies: nothing is readable or writable directly from the app. The owner uses the functions below;
-- api/calendar.ts and api/google-calendar.ts use the service role.
revoke all on public.owner_calendar from anon, authenticated;

alter table public.bookings add column google_event_id text;

-- Owner: feed link + Google status (never the token cipher).
create or replace function public.owner_calendar_status()
returns table (feed_token text, block_busy boolean, google_email text, google_connected boolean, google_connected_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.feed_token, c.block_busy, c.google_email, c.google_refresh_cipher is not null, c.google_connected_at
  from public.owner_calendar c where public.is_owner() and c.id = 1;
$$;
revoke all on function public.owner_calendar_status() from public, anon;
grant execute on function public.owner_calendar_status() to authenticated;

-- Owner: make a new feed link (the old one stops working immediately).
create or replace function public.rotate_calendar_feed()
returns text language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not public.is_owner() then raise exception 'Owner only' using errcode = '42501'; end if;
  t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.owner_calendar set feed_token = t, updated_at = now() where id = 1;
  return t;
end;
$$;
revoke all on function public.rotate_calendar_feed() from public, anon;
grant execute on function public.rotate_calendar_feed() to authenticated;

create or replace function public.set_calendar_block_busy(on_ boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'Owner only' using errcode = '42501'; end if;
  update public.owner_calendar set block_busy = on_, updated_at = now() where id = 1;
  return on_;
end;
$$;
revoke all on function public.set_calendar_block_busy(boolean) from public, anon;
grant execute on function public.set_calendar_block_busy(boolean) to authenticated;

-- ── Dashboard additions ─────────────────────────────────────────────────
-- Weekly paid revenue (sessions + coaching) for the revenue chart; owner only.
create or replace function public.owner_revenue(weeks int default 12)
returns table (week_start date, cents bigint, payments bigint)
language sql stable security definer set search_path = '' as $$
  with w as (
    select generate_series(date_trunc('week', now())::date - (greatest(1, least(weeks, 52)) - 1) * 7, date_trunc('week', now())::date, interval '7 days')::date as week_start
  )
  select w.week_start, coalesce(sum(c.amount_cents), 0)::bigint, count(c.*)::bigint
  from w left join public.coaching_payments c
    on c.status = 'paid' and c.coach_id = auth.uid() and date_trunc('week', c.created_at)::date = w.week_start
  where public.is_owner()
  group by w.week_start order by w.week_start;
$$;
revoke all on function public.owner_revenue(int) from public, anon;
grant execute on function public.owner_revenue(int) to authenticated;

-- New members in the last 7 days (count only).
create or replace function public.owner_new_members(days int default 7)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.social_profiles p where public.is_owner() and p.created_at > now() - make_interval(days => greatest(1, least(days, 90)));
$$;
revoke all on function public.owner_new_members(int) from public, anon;
grant execute on function public.owner_new_members(int) to authenticated;
