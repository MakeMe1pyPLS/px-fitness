-- 0007 · Square replaces Stripe for all payments.
--
-- PX Plus: a Square subscription on PX Fitness's own Square account (card saved
-- in-app with Square's card form, then subscribed through the Subscriptions API).
-- Trainers & coaches: each connects their own Square account with Square sign-in
-- (OAuth). Clients pay them directly; PX's cut, if any, is a Square application fee.
-- Only the server (service role) writes any of this; webhooks keep it in sync.

-- ── PX Plus subscriptions ──────────────────────────────────────────────
alter table public.subscriptions drop column if exists stripe_customer_id;
alter table public.subscriptions drop column if exists stripe_subscription_id;
alter table public.subscriptions add column square_customer_id text unique;
alter table public.subscriptions add column square_subscription_id text unique;
alter table public.subscriptions add column square_card_id text;
-- Members can see their own status, never Square ids or card ids.
revoke select on public.subscriptions from authenticated;
grant select (user_id, status, current_period_end, cancel_at_period_end, updated_at) on public.subscriptions to authenticated;

-- The PX Plus plan in PX Fitness's Square catalog (the server creates it on first use).
alter table public.platform_settings add column square_plan_variation_id text;

-- ── trainer / coach payouts ────────────────────────────────────────────
alter table public.coach_payouts drop column if exists stripe_account_id;
alter table public.coach_payouts add column square_merchant_id text unique;
alter table public.coach_payouts add column square_location_id text;
alter table public.coach_payouts add column access_cipher text;   -- AES-GCM encrypted OAuth access token
alter table public.coach_payouts add column refresh_cipher text;  -- AES-GCM encrypted OAuth refresh token
alter table public.coach_payouts add column token_expires_at timestamptz;
-- Coaches see whether payouts work; tokens never leave the server.
revoke select on public.coach_payouts from authenticated;
grant select (coach_id, charges_enabled, updated_at) on public.coach_payouts to authenticated;

-- ── payments to coaches ────────────────────────────────────────────────
alter table public.coaching_payments rename column stripe_session_id to square_payment_id;

-- Coaching payment rows are written only by the server after Square confirms the charge.
-- (No insert/update policies exist for members; this is a reminder, not a change.)
