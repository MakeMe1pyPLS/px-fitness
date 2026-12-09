-- 0008 · PX Fitness is the only coach.
-- The owner (PX Fitness) is the only account that coaches, sells sessions and gets paid.
-- Trainer sign-up and adding other coaches are switched off at the database, so there's
-- no path for anyone else to become a coach. Payments go to PX Fitness's own Square account.

create or replace function public.add_coach(code text)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('ok', false, 'reason', 'closed')
$$;

create or replace function public.apply_as_trainer(bio text, specialties text, certifications text)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('ok', false, 'reason', 'closed')
$$;

create or replace function public.decide_trainer(u uuid, approve boolean)
returns boolean language sql security definer set search_path = '' as $$ select false $$;

-- No cut: all coaching money is PX Fitness's.
update public.platform_settings set require_approval = true, fee_bps = 0 where id;

-- The owner's business at a glance.
create or replace function public.owner_stats()
returns table (members bigint, clients bigint, plus_members bigint, plus_ending bigint, coaching_cents bigint, coaching_30d_cents bigint, payments_30d bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from public.social_profiles),
    (select count(*) from public.coach_links l where l.coach_id = auth.uid() and l.status = 'accepted'),
    (select count(*) from public.subscriptions s where s.status in ('active', 'trialing', 'past_due')),
    (select count(*) from public.subscriptions s where s.status in ('active', 'trialing') and s.cancel_at_period_end),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid'),
    (select coalesce(sum(amount_cents), 0) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid' and c.created_at > now() - interval '30 days'),
    (select count(*) from public.coaching_payments c where c.coach_id = auth.uid() and c.status = 'paid' and c.created_at > now() - interval '30 days')
  where public.is_owner()
$$;
revoke all on function public.owner_stats() from public, anon;
grant execute on function public.owner_stats() to authenticated;
