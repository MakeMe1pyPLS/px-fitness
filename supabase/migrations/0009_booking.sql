-- 0009: 1:1 session booking (paid through PX Fitness's Square account).
-- The owner sets weekly hours, days off and session settings. Anyone can see open times.
-- Bookings are only created and cancelled by api/book.ts (service role), which re-checks the
-- slot, charges or refunds through Square, and records the payment in coaching_payments.

create table public.booking_settings (
  id int primary key default 1 check (id = 1),
  open boolean not null default false,
  timezone text not null default 'America/New_York' check (char_length(timezone) between 3 and 64),
  session_minutes int not null default 60 check (session_minutes between 15 and 180),
  price_cents int not null default 5000 check (price_cents between 0 and 100000),
  title text not null default '1:1 session' check (char_length(title) between 1 and 60),
  location text not null default '' check (char_length(location) <= 120),
  min_notice_hours int not null default 12 check (min_notice_hours between 0 and 168),
  max_days_ahead int not null default 28 check (max_days_ahead between 1 and 90),
  cancel_hours int not null default 24 check (cancel_hours between 0 and 168),
  updated_at timestamptz not null default now()
);
insert into public.booking_settings default values;

create table public.booking_hours (
  id uuid primary key default gen_random_uuid(),
  weekday int not null check (weekday between 0 and 6),
  start_min int not null check (start_min between 0 and 1425),
  end_min int not null check (end_min between 15 and 1440),
  check (end_min > start_min)
);

create table public.booking_days_off (
  day date primary key,
  note text check (char_length(note) <= 80)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'held' check (status in ('held', 'confirmed', 'canceled')),
  price_cents int not null check (price_cents >= 0),
  square_payment_id text unique,
  refunded boolean not null default false,
  note text check (char_length(note) <= 300),
  canceled_by text check (canceled_by in ('client', 'owner')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One live booking per start time (a 'held' row reserves the slot while the card is charged).
create unique index bookings_one_per_slot on public.bookings (starts_at) where status in ('held', 'confirmed');
create index bookings_client on public.bookings (client_id, starts_at desc);

alter table public.booking_settings enable row level security;
alter table public.booking_hours enable row level security;
alter table public.booking_days_off enable row level security;
alter table public.bookings enable row level security;

-- Schedule is public (so the booking page works before sign-in); only the owner changes it.
create policy "booking settings: read" on public.booking_settings for select to anon, authenticated using (true);
create policy "booking settings: owner" on public.booking_settings for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "booking hours: read" on public.booking_hours for select to anon, authenticated using (true);
create policy "booking hours: owner" on public.booking_hours for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "days off: read" on public.booking_days_off for select to anon, authenticated using (true);
create policy "days off: owner" on public.booking_days_off for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Clients see their own bookings; the owner sees all. Nobody writes directly (api/book.ts does).
create policy "bookings: own" on public.bookings for select to authenticated using (client_id = (select auth.uid()) or public.is_owner());
revoke insert, update, delete on public.bookings from anon, authenticated;
-- Clients don't need the Square payment id.
revoke select on public.bookings from authenticated;
grant select (id, client_id, starts_at, ends_at, status, price_cents, refunded, note, canceled_by, created_at) on public.bookings to authenticated;

-- Busy times only (no names), for working out open slots. Stale holds (>10 min) don't count.
create or replace function public.booked_slots()
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.starts_at, b.ends_at from public.bookings b
  where b.ends_at > now() and (b.status = 'confirmed' or (b.status = 'held' and b.created_at > now() - interval '10 minutes'));
$$;
revoke all on function public.booked_slots() from public;
grant execute on function public.booked_slots() to anon, authenticated;

-- Owner's list: upcoming (and recent) bookings with the client's name and email so he can reach them.
create or replace function public.owner_bookings(since timestamptz default now() - interval '1 day')
returns table (id uuid, client_id uuid, client_name text, client_email text, starts_at timestamptz, ends_at timestamptz,
               status text, price_cents int, refunded boolean, note text, canceled_by text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.client_id, p.display_name, u.email::text, b.starts_at, b.ends_at, b.status, b.price_cents, b.refunded, b.note, b.canceled_by
  from public.bookings b
  left join public.social_profiles p on p.user_id = b.client_id
  left join auth.users u on u.id = b.client_id
  where public.is_owner() and b.status <> 'held' and b.ends_at >= since
  order by b.starts_at
  limit 200;
$$;
revoke all on function public.owner_bookings(timestamptz) from public, anon;
grant execute on function public.owner_bookings(timestamptz) to authenticated;

-- ── Client progress for the owner's dashboard ───────────────────────────────────
-- Uses what each client already chose to share with PX Fitness (coach_links.client_shared).
create or replace function public.owner_clients()
returns table (client_id uuid, display_name text, share_checkins boolean, client_shared jsonb, linked_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.client_id, p.display_name, l.share_checkins, l.client_shared, l.created_at, l.updated_at
  from public.coach_links l
  left join public.social_profiles p on p.user_id = l.client_id
  where public.is_owner() and l.coach_id = auth.uid() and l.status = 'accepted'
  order by l.updated_at desc;
$$;
revoke all on function public.owner_clients() from public, anon;
grant execute on function public.owner_clients() to authenticated;

-- owner_stats: add upcoming booked sessions.
drop function if exists public.owner_stats();
create or replace function public.owner_stats()
returns table (members bigint, clients bigint, plus_members bigint, plus_ending bigint, coaching_cents bigint, coaching_30d_cents bigint, payments_30d bigint, upcoming_sessions bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from public.social_profiles),
    (select count(*) from public.coach_links l where l.coach_id = auth.uid() and l.status = 'accepted'),
    (select count(*) from public.subscriptions s where s.status in ('active', 'trialing', 'past_due')),
    (select count(*) from public.subscriptions s where s.status in ('active', 'trialing') and s.cancel_at_period_end),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid'),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid' and c.created_at > now() - interval '30 days'),
    (select count(*) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid' and c.created_at > now() - interval '30 days'),
    (select count(*) from public.bookings b where b.status = 'confirmed' and b.starts_at > now())
  where public.is_owner()
$$;
revoke all on function public.owner_stats() from public, anon;
grant execute on function public.owner_stats() to authenticated;

-- Coach sharing: check-in-level details (check-ins, Life Coach summary, upcoming) only when the client turned that on.
create or replace function public.set_coach_share(coach uuid, checkins_on boolean, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare clean jsonb := coalesce(payload, '{}'::jsonb);
begin
  if not checkins_on then clean := clean - 'checkins' - 'life' - 'upcoming'; end if;
  update public.coach_links set share_checkins = checkins_on, client_shared = clean, updated_at = now()
  where client_id = auth.uid() and coach_id = coach and status = 'accepted';
  return found;
end;
$$;
