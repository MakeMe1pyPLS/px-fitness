# Accounts, sync and PX Plus ($25/month) — payments by Square

## What it does
- **Accounts (free):** email + password. A person's app data is backed up to their
  account and follows them to other devices. Progress photos stay on the device.
- **PX Plus ($25/month):** unlocks the AI check-in coach and the photo calorie scan.
  Billed by Square on PX Fitness's own Square account. Everything else stays free.
- **Who decides "paid":** only the server (`api/plus.ts`, after Square confirms) and the
  Square webhook (`api/square-webhook.ts`) write the `subscriptions` table. The AI endpoints
  check it in Postgres (`use_ai_credit()`) before every reply, with a daily cap (30 by default).
- **Cards:** typed into Square's own card fields (Web Payments SDK) inside the app. PX never
  sees card numbers; the server only gets a one-time token.

## How the pieces fit
| Piece | Where | Secret? |
|---|---|---|
| Sign in, backup, plan status | `src/lib/cloud.ts` (browser → Supabase, row-level security) | No (anon key is public) |
| Card form | `src/components/SquareCard.tsx` + `api/square-config.ts` | No (app ID + location ID are public) |
| PX Plus subscribe / change card / cancel | `api/plus.ts` | Square access token + Supabase service role |
| Trainers connect Square (sign-in) | `api/square-connect.ts`, `api/square-oauth.ts` | Square app secret; trainer tokens stored AES-encrypted |
| Clients pay a coach/trainer | `api/coach-pay.ts` | Trainer's own Square token (server only) |
| Keep everything in sync | `api/square-webhook.ts` (signature-checked) | Webhook signature key |
| AI coach / food photo | `api/checkin.ts`, `api/food-photo.ts` | Anthropic key |
| Database | `supabase/migrations/0001`–`0007` | — |

If `PX_SUPABASE_URL` isn't set at build time, accounts and payments are hidden and
the app runs fully on-device.

## Square setup (PX Fitness does this; nobody shares a password)
1. **Square Developer account:** sign in at developer.squareup.com with PX Fitness's Square
   login. Create an application named "PX-Fitness".
2. **Start in Sandbox** (test mode). In the app's *Credentials* page (Sandbox tab) copy the
   Application ID and Access token. Find the Location ID under *Locations*.
3. **OAuth** (so trainers can connect their own Square): *OAuth* page → Redirect URL =
   `https://<site>/api/square-oauth`. Copy the Application secret.
4. **Webhooks:** *Webhooks* → Add subscription → URL `https://<site>/api/square-webhook`, events:
   `subscription.created`, `subscription.updated`, `invoice.payment_made`,
   `invoice.scheduled_charge_failed`, `refund.created`, `refund.updated`,
   `oauth.authorization.revoked`. Copy its Signature key.
5. **Vercel env vars** (Project → Settings → Environment Variables), added by the owner:
   - `SQUARE_ENVIRONMENT` = `sandbox` (later `production`)
   - `SQUARE_APPLICATION_ID`, `SQUARE_LOCATION_ID` (public)
   - Secret: `SQUARE_ACCESS_TOKEN`, `SQUARE_APPLICATION_SECRET`, `SQUARE_WEBHOOK_SIGNATURE_KEY`
   - Optional: `SQUARE_WEBHOOK_URL` (only if the site URL differs), `PX_PRICE_CENTS` (default 2500)
   - Also: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PX_SUPABASE_URL`,
     `PX_SUPABASE_ANON_KEY`, `ANTHROPIC_API_KEY`
6. Redeploy. Test PX Plus with Square's sandbox card `4111 1111 1111 1111`, any future date,
   any CVV, ZIP `94103`. The PX Plus plan is created in Square's catalog automatically on the
   first subscription. (To change the price later: update `PX_PRICE_CENTS` and clear
   `platform_settings.square_plan_variation_id` so a new plan is made; existing members keep theirs.)
7. **PX's cut from trainers:** only if the owner turns it on. Square must allow PX's app to
   collect application fees (the `PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS` permission, requested
   automatically when trainers connect). Ask Square developer support to confirm it's enabled
   before setting a cut above 0%.
8. **Going live:** switch `SQUARE_ENVIRONMENT` to `production` and replace the IDs, token, secret
   and webhook key with the *Production* ones (webhook subscription created again in Production).
   Trainers connected in sandbox must reconnect.

## Tested
- Unit: Square webhook signature (valid/tampered/wrong URL/wrong key/unset), subscription
  status mapping, OAuth state signing/expiry, token encryption (tamper + key change), card
  error wording, PX cut math, coach payment recording (only COMPLETED payments), redirect safety.
- Database: 186 security checks, incl. trainers can't read their own encrypted tokens, members
  can't read Square customer/card IDs, nobody but the server marks payments or plans.
- Browser suites updated for Square (sample card form); not yet run against real Square.

# Friends tab

Free for anyone with an account. Appears in the menu only when accounts are switched on.

- **Adding friends:** each person gets a private 8-character code (no I/O/0/1). Share it or an
  invite link (`?invite=CODE#friends`). Nobody is searchable. Requests must be accepted;
  if two people send each other requests, they become friends automatically.
- **Sharing (all off by default):** plan (workout names and exercises, no weights), recent
  workouts (last 12 finished: name, date, minutes, exercises, sets), and photos picked one at
  a time. Check-ins, mood, sleep, notes, effort, meals and coaching are never shared.
- **Cheers:** friends can cheer each other's workouts and photos.
- **Ending it:** removing a friend, unsharing a photo, or deleting it on the phone ends access
  immediately. New friend codes stop old ones from working.
- **Where the rules live:** `supabase/migrations/0002_friends.sql` (row-level security, private
  `friend-photos` storage bucket, friends-only reads).

## Tested
- `supabase/tests/security_test.sh` runs both migrations on a real Postgres 16 with a Supabase
  stand-in and tries 43 things that should be blocked or allowed (strangers reading profiles or
  photos, uploading into someone else's folder, accepting your own request, marking yourself
  paid, beating the AI cap, access after unfriending). All pass.
- `e2e/friends.mjs`: two people go through setup, invite link, request, accept, feed, cheers,
  profile, unshare, unfriend. 14/14 pass.
- Not yet run against the real Supabase project.

# Collaboration add-ons (Friends tab)

All free with an account; rules in `supabase/migrations/0003_collab.sql`.

- **Train together:** invite a friend to a workout on a day/time. When they accept it shows on
  both Today screens. Either side can cancel; unfriending cancels open sessions.
- **Challenges:** group goal (e.g. 12 finished workouts by a date). Owner invites friends; each
  person's app reports its own count of finished workouts in the date range. Members see each
  other's names and progress (even members who aren't directly friends).
- **Coach & clients:** turn on "I'm a coach"; clients connect with the coach's code and the coach
  accepts. Coaches see the client's recent workouts. Check-in numbers (mood, energy, stress,
  sleep, soreness, last 2 weeks) only if the client switches them on, never notes. Coaches can
  leave notes that only that client sees.
- **Combat sports:** pick a sport, height, weight and next fight. Shared only if switched on.
  Friends in the same sport within 8 cm and 10% body weight show as "Similar size". Upcoming
  fights appear in friends' feeds to cheer.

Tested: 35 more database security checks (78 total), 4 more unit tests, 5 more two-person
browser steps (19 total). Not yet run against the real Supabase project.

# Coaching payments, PX Saturdays, skill levels, "coming up"

Rules in `supabase/migrations/0004_payments_events.sql`.

- **Coaching payments (Square, on the coach's own account):** the coach taps "Connect Square" and
  signs in on Square's page (OAuth). Clients connected to that coach see the coach's prices and pay
  with Square's card form; the charge is made on the coach's Square account. Money lands with the
  coach, Square's fee comes from the coach's side, plus PX's cut for independent trainers if the
  owner set one. Only the server records payments, and only after Square completes them.
- **PX Saturdays:** coaches post free sessions (time, place, spots). Friends and clients see them
  in Friends; anyone with the share link can sign up, even without adding friends. Capacity is
  enforced in the database. The coach sees who's coming.
- **PX Boot Camp levels:** 5 calisthenics ladders (push-up, pull-up, handstand, pistol squat,
  L-sit), each level with a clear test. Default levels: **the coach should review them before
  launch**. Level-ups show to friends if workouts are shared, and always to a linked coach.
- **Coming up:** fights/competitions, travel and busy stretches, added on Today, in the check-in
  ("anything coming up this week?") or picked up by the AI coach. Today tapers 1–2 days before a
  competition, rests on the day, and suggests short bodyweight sessions while travelling.
  Shared with a coach only if check-ins are shared.

Tested: 110 database security checks, 95 unit tests, 24/24 two-person browser steps (twice),
all earlier suites. Not yet run against real Supabase or Square.

## Coaches are staff (0005)

Coach status isn't a switch members can flip. `supabase/migrations/0005_staff_roles.sql` adds a `staff` table that only the owner controls; `social_profiles.is_coach` mirrors it automatically.

1. After the client signs up in the app and opens Friends once (so he has a profile), make him the owner in the Supabase SQL editor:
   `insert into public.staff (user_id, role) values ('<his user id from Authentication → Users>', 'owner');`
2. From then on he adds coaches himself: Friends → Coach → Your coaching team → their friend code. He can remove them there too.
3. Members connect from Friends → Coach → Connect my coach, which lists PX coaches.

## Trainers & owner tools (0006)
- **Roles:** `owner` (PX Fitness), `coach` (PX team, added by the owner), `trainer` (independent, signs up in the app).
  All three can take clients, post sessions, set prices and get paid via their own Square account.
- **Trainer sign-up:** Friends → Coach → *Become a trainer*. With **Approve trainers first** on (default) they wait
  in the owner's queue; with it off they're trainers immediately.
- **PX's cut:** owner sets 0–30% (default 0). Charged as a Square *application fee* (`app_fee_money`) on trainers' payments only, paid to
  PX's own Square account. Owner and PX-team coaches never pay it. Recorded per payment in `coaching_payments.fee_cents`.
- **Owner only (database-enforced):** Owner dashboard on Home (approve/decline/remove trainers, earnings, PX cut),
  *Official PX program* offers, PX events shown to every member (`px_events`), and announcements:
  a marquee banner on every screen or a Home card, visible signed in or not.
- **Bootstrap the owner** once, after he signs up: `insert into public.staff (user_id, role) values ('<id>', 'owner');`
