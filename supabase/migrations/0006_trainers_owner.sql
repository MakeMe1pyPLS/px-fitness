-- 0006 · Open trainer sign-up + owner-only tools.
--
-- Roles (public.staff):
--   owner   = PX Fitness itself (one account, bootstrapped in the SQL editor, see 0005)
--   coach   = PX team coach the owner added
--   trainer = independent personal trainer who signed up through the app
-- All three can take clients and get paid (social_profiles.is_coach stays true for any staff).
--
-- Owner-only: platform settings (approval on/off, PX's cut), approving trainers,
-- earnings overview, "Official PX program" offers, and announcements every user sees.

-- ── roles ───────────────────────────────────────────────────────────────
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('owner', 'coach', 'trainer'));

-- True only for the PX owner. Safe for anyone to call (anon gets false).
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'owner' from public.staff where user_id = auth.uid()), false)
$$;

-- ── platform settings (one row) ─────────────────────────────────────────
create table public.platform_settings (
  id boolean primary key default true check (id),
  require_approval boolean not null default true,
  fee_bps int not null default 0 check (fee_bps between 0 and 3000), -- PX's cut of trainer payments, in basis points (1000 = 10%)
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null
);
insert into public.platform_settings default values;
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;

create or replace function public.get_platform_settings()
returns table (require_approval boolean, fee_bps int)
language sql stable security definer set search_path = '' as $$
  select require_approval, fee_bps from public.platform_settings where id
$$;

create or replace function public.set_platform_settings(approval boolean, bps int)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then return false; end if;
  if bps is null or bps < 0 or bps > 3000 then raise exception 'fee out of range'; end if;
  update public.platform_settings set require_approval = approval, fee_bps = bps, updated_at = now(), updated_by = auth.uid() where id;
  return true;
end $$;

-- ── trainer applications ────────────────────────────────────────────────
create table public.trainer_applications (
  user_id uuid primary key references auth.users on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  bio text check (char_length(bio) <= 500),
  specialties text check (char_length(specialties) <= 120),
  certifications text check (char_length(certifications) <= 200),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users on delete set null
);
alter table public.trainer_applications enable row level security;
revoke all on public.trainer_applications from anon, authenticated;
grant select on public.trainer_applications to authenticated;
create policy "applications: read own" on public.trainer_applications for select to authenticated using (user_id = (select auth.uid()));
-- (no write policies: everything goes through apply_as_trainer / decide_trainer)

create or replace function public.apply_as_trainer(bio text, specialties text, certifications text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); auto boolean;
begin
  if me is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if exists (select 1 from public.staff where user_id = me) then return jsonb_build_object('ok', false, 'reason', 'already_staff'); end if;
  if not exists (select 1 from public.social_profiles where user_id = me) then return jsonb_build_object('ok', false, 'reason', 'no_profile'); end if;
  select not require_approval into auto from public.platform_settings where id;
  insert into public.trainer_applications (user_id, status, bio, specialties, certifications)
    values (me, case when auto then 'approved' else 'pending' end, left(bio, 500), left(specialties, 120), left(certifications, 200))
    on conflict (user_id) do update set status = excluded.status, bio = excluded.bio, specialties = excluded.specialties,
      certifications = excluded.certifications, created_at = now(), decided_at = null, decided_by = null;
  if auto then
    insert into public.staff (user_id, role) values (me, 'trainer') on conflict do nothing;
    return jsonb_build_object('ok', true, 'status', 'approved');
  end if;
  return jsonb_build_object('ok', true, 'status', 'pending');
end $$;

create or replace function public.list_trainer_applications()
returns table (user_id uuid, display_name text, status text, bio text, specialties text, certifications text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.user_id, p.display_name, a.status, a.bio, a.specialties, a.certifications, a.created_at
  from public.trainer_applications a left join public.social_profiles p on p.user_id = a.user_id
  where public.is_owner() and a.status = 'pending'
  order by a.created_at
$$;

create or replace function public.decide_trainer(u uuid, approve boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then return false; end if;
  update public.trainer_applications set status = case when approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = auth.uid()
    where user_id = u and status = 'pending';
  if not found then return false; end if;
  if approve then insert into public.staff (user_id, role, added_by) values (u, 'trainer', auth.uid()) on conflict do nothing; end if;
  return true;
end $$;

-- The owner can remove PX coaches and trainers (never the owner).
create or replace function public.remove_coach(coach uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then return false; end if;
  delete from public.staff where user_id = coach and role in ('coach', 'trainer');
  return found;
end $$;

-- ── money: PX's cut on trainer payments ─────────────────────────────────
alter table public.coaching_payments add column fee_cents int not null default 0 check (fee_cents >= 0);

-- Owner overview: every coach/trainer with clients and earnings.
create or replace function public.owner_overview()
returns table (user_id uuid, display_name text, role text, clients bigint, payments bigint, gross_cents bigint, fee_cents bigint, gross_30d_cents bigint, payouts_ready boolean)
language sql stable security definer set search_path = '' as $$
  select s.user_id, p.display_name, s.role,
    (select count(*) from public.coach_links l where l.coach_id = s.user_id and l.status = 'accepted'),
    (select count(*) from public.coaching_payments c where c.coach_id = s.user_id and c.status = 'paid'),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = s.user_id and c.status = 'paid'),
    (select coalesce(sum(c.fee_cents), 0) from public.coaching_payments c where c.coach_id = s.user_id and c.status = 'paid'),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = s.user_id and c.status = 'paid' and c.created_at > now() - interval '30 days'),
    coalesce((select charges_enabled from public.coach_payouts o where o.coach_id = s.user_id), false)
  from public.staff s left join public.social_profiles p on p.user_id = s.user_id
  where public.is_owner()
  order by (s.role = 'owner') desc, s.created_at
$$;

-- ── Official PX programs: only the owner can sell them ──────────────────
alter table public.coach_offers add column px_program boolean not null default false;
create policy "offers: only the owner sells PX programs" on public.coach_offers as restrictive for insert to authenticated
  with check (not px_program or public.is_owner());
create policy "offers: only the owner keeps PX programs" on public.coach_offers as restrictive for update to authenticated
  with check (not px_program or public.is_owner());

-- ── PX events everyone sees ─────────────────────────────────────────────
-- Upcoming sessions posted by the owner or PX team coaches, for every signed-in member.
create or replace function public.px_events()
returns setof json language sql stable security definer set search_path = '' as $$
  select public.event_view(e) from public.coach_events e
  join public.staff s on s.user_id = e.coach_id and s.role in ('owner', 'coach')
  where auth.uid() is not null and not e.cancelled and e.starts_at > now() - interval '2 hours'
  order by e.starts_at limit 20
$$;

-- ── announcements (marquee banner + cards) ──────────────────────────────
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 140),
  link_url text check (link_url is null or (char_length(link_url) <= 300 and link_url ~ '^(https://|#)')),
  style text not null default 'marquee' check (style in ('marquee', 'card')),
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index announcements_live on public.announcements (active, starts_at);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;
-- Everyone (signed in or not) sees live announcements; the owner also sees drafts and past ones.
create policy "announcements: everyone reads live ones" on public.announcements for select to anon, authenticated
  using ((active and starts_at <= now() and (ends_at is null or ends_at > now())) or public.is_owner());
create policy "announcements: owner posts" on public.announcements for insert to authenticated with check (public.is_owner());
create policy "announcements: owner edits" on public.announcements for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "announcements: owner deletes" on public.announcements for delete to authenticated using (public.is_owner());

-- ── grants ──────────────────────────────────────────────────────────────
revoke all on function public.is_owner(), public.get_platform_settings(), public.set_platform_settings(boolean, int),
  public.apply_as_trainer(text, text, text), public.list_trainer_applications(), public.decide_trainer(uuid, boolean),
  public.remove_coach(uuid), public.owner_overview(), public.px_events() from public, anon;
grant execute on function public.is_owner() to anon, authenticated;
grant execute on function public.get_platform_settings(), public.set_platform_settings(boolean, int),
  public.apply_as_trainer(text, text, text), public.list_trainer_applications(), public.decide_trainer(uuid, boolean),
  public.remove_coach(uuid), public.owner_overview(), public.px_events() to authenticated;
