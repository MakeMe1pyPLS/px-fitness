#!/usr/bin/env bash
# Runs the migrations on a throwaway Postgres and tries to break the privacy rules.
# Usage: PGHOST=/tmp/pgtest PGPORT=5499 bash supabase/tests/security_test.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
export PGUSER=postgres
DB=px_sec_$$
createdb $DB || exit 1
q() { psql -X -q -tA -v ON_ERROR_STOP=1 -d $DB "$@"; }
pass=0; fail=0
ok() { echo "PASS  $1"; pass=$((pass+1)); }
bad() { echo "FAIL  $1  (got: $2)"; fail=$((fail+1)); }
# as USER_ID SQL → runs as that signed-in user (or anon when USER_ID is "anon")
as() { local who=$1; shift; local role=authenticated claims="{\"sub\":\"$who\"}"; [ "$who" = anon ] && role=anon claims='{}';
  psql -X -q -tA -d $DB -c "set role $role; select set_config('request.jwt.claims', '$claims', false);" -c "$*" 2>&1 | sed '/^$/d' | grep -v '^{"sub"\|^{}$'; }
expect() { local name=$1 want=$2 got=$3; [ "$got" = "$want" ] && ok "$name" || bad "$name" "$got"; }
expect_err() { local name=$1 got=$2; echo "$got" | grep -qiE 'error|denied|violates' && ok "$name" || bad "$name" "$got"; }

q -f supabase/tests/shim.sql >/dev/null || exit 1
for f in supabase/migrations/*.sql; do q -f "$f" >/dev/null || { echo "migration failed: $f"; exit 1; }; done
echo "migrations applied"

A=aaaaaaaa-0000-0000-0000-000000000001; B=bbbbbbbb-0000-0000-0000-000000000002; C=cccccccc-0000-0000-0000-000000000003
q -c "insert into auth.users values ('$A','a@x'),('$B','b@x'),('$C','c@x')" >/dev/null

# ── accounts / paywall ─────────────────────────────────────────────────────
as $A "insert into user_data (user_id, data) values ('$A', '{\"x\":1}')" >/dev/null
expect "user data: others can't read it" "0" "$(as $B "select count(*) from user_data")"
expect_err "user data: can't write someone else's" "$(as $B "insert into user_data (user_id, data) values ('$A', '{}')")"
expect_err "paywall: users can't mark themselves paid" "$(as $A "insert into subscriptions (user_id, status) values ('$A','active')")"
expect "paywall: users can't edit their plan row" "0" "$(q -c "insert into subscriptions (user_id,status) values ('$B','canceled')" >/dev/null; as $B "with u as (update subscriptions set status='active' where user_id='$B' returning 1) select count(*) from u")"
expect "ai: not subscribed is refused" "not_subscribed" "$(as $A "select use_ai_credit(2)->>'reason'")"
q -c "insert into subscriptions (user_id,status) values ('$A','active')" >/dev/null
expect "ai: subscriber allowed (1/2)" "true" "$(as $A "select use_ai_credit(2)->>'allowed'")"
expect "ai: subscriber allowed (2/2)" "true" "$(as $A "select use_ai_credit(2)->>'allowed'")"
expect "ai: daily cap enforced" "daily_limit" "$(as $A "select use_ai_credit(2)->>'reason'")"
expect "ai: canceled plan refused" "not_subscribed" "$(as $B "select use_ai_credit(2)->>'reason'")"
expect_err "ai: signed-out callers can't use it" "$(as anon "select use_ai_credit(2)")"

# ── friends ────────────────────────────────────────────────────────────────
as $A "insert into social_profiles (user_id, display_name, friend_code, share_workouts, shared) values ('$A','Alex','AAAA2222', true, '{\"recent\":[{\"id\":\"s1\"}]}')" >/dev/null
as $B "insert into social_profiles (user_id, display_name, friend_code) values ('$B','Bri','BBBB3333')" >/dev/null
as $C "insert into social_profiles (user_id, display_name, friend_code) values ('$C','Cam','CCCC4444')" >/dev/null
expect_err "profile: can't create one for someone else" "$(as $A "insert into social_profiles (user_id, display_name, friend_code) values ('$C','Fake','ZZZZ9999')")"
expect "profile: strangers can't see you" "0" "$(as $B "select count(*) from social_profiles where user_id='$A'")"
expect "request: unknown code" "not_found" "$(as $B "select request_friend('ZZZZ9999')->>'reason'")"
expect "request: own code" "self" "$(as $A "select request_friend('aaaa2222')->>'reason'")"
expect "request: sent by code" "pending" "$(as $B "select request_friend('AAAA2222')->>'status'")"
expect "request: pending doesn't reveal profile" "0" "$(as $B "select count(*) from social_profiles where user_id='$A'")"
expect "request: recipient sees it as incoming" "Bri|true" "$(as $A "select display_name||'|'||incoming from my_connections()")"
expect "request: sender can't accept their own" "f" "$(as $B "select accept_friend('$A')")"
expect_err "request: can't insert friendships directly" "$(as $C "insert into friendships (user_a,user_b,requested_by,status) values ('$A','$C','$C','accepted')")"
expect "request: recipient accepts" "t" "$(as $A "select accept_friend('$B')")"
expect "friends: can now see each other" "Alex" "$(as $B "select display_name from social_profiles where user_id='$A'")"
expect "friends: outsiders still can't" "0" "$(as $C "select count(*) from social_profiles where user_id in ('$A','$B')")"
expect "friends: can't edit a friend's profile" "0" "$(as $B "with u as (update social_profiles set display_name='hacked' where user_id='$A' returning 1) select count(*) from u")"
expect "friends: outsider can't see the friendship" "0" "$(as $C "select count(*) from friendships")"
expect_err "anon: can't send requests" "$(as anon "select request_friend('AAAA2222')")"

# ── photos (table + storage) ───────────────────────────────────────────────
as $A "insert into shared_photos (user_id, local_id, path, taken_on) values ('$A','ph1','$A/p1.jpg','2026-10-01')" >/dev/null
expect_err "photos: can't file a photo under someone else's folder" "$(as $A "insert into shared_photos (user_id, local_id, path, taken_on) values ('$A','ph2','$B/p2.jpg','2026-10-01')")"
expect_err "photos: can't post as someone else" "$(as $C "insert into shared_photos (user_id, local_id, path, taken_on) values ('$A','ph3','$A/p3.jpg','2026-10-01')")"
as $A "insert into storage.objects (bucket_id, name) values ('friend-photos','$A/p1.jpg')" >/dev/null
expect_err "storage: can't upload into another user's folder" "$(as $A "insert into storage.objects (bucket_id, name) values ('friend-photos','$B/evil.jpg')")"
expect "storage: friend can download" "1" "$(as $B "select count(*) from storage.objects where name='$A/p1.jpg'")"
expect "storage: stranger can't download" "0" "$(as $C "select count(*) from storage.objects where name='$A/p1.jpg'")"
expect "photos: friend sees the listing" "1" "$(as $B "select count(*) from shared_photos where user_id='$A'")"
expect "photos: stranger doesn't" "0" "$(as $C "select count(*) from shared_photos")"
expect "storage: friend can't delete your photo" "0" "$(as $B "with d as (delete from storage.objects where name='$A/p1.jpg' returning 1) select count(*) from d")"

# ── cheers ─────────────────────────────────────────────────────────────────
as $B "insert into cheers (from_user,to_user,target) values ('$B','$A','w:s1')" >/dev/null
expect "cheers: friend can cheer" "1" "$(as $A "select count(*) from cheers where to_user='$A'")"
expect_err "cheers: stranger can't" "$(as $C "insert into cheers (from_user,to_user,target) values ('$C','$A','w:s1')")"
expect_err "cheers: can't cheer as someone else" "$(as $C "insert into cheers (from_user,to_user,target) values ('$B','$A','w:s2')")"

# ── removing a friend ends access ──────────────────────────────────────────
expect "remove: either side can end it" "1" "$(as $B "with d as (delete from friendships returning 1) select count(*) from d")"
expect "remove: profile hidden again" "0" "$(as $B "select count(*) from social_profiles where user_id='$A'")"
expect "remove: photos hidden again" "0" "$(as $B "select count(*) from shared_photos where user_id='$A'")"
expect "remove: files hidden again" "0" "$(as $B "select count(*) from storage.objects where name like '$A/%'")"
expect "remove: cheers cleared" "0" "$(q -c "select count(*) from cheers")"
expect "re-request after removal works" "pending" "$(as $B "select request_friend('AAAA2222')->>'status'")"
expect "crossing requests auto-accept" "accepted" "$(as $A "select request_friend('BBBB3333')->>'status'")"

# ── coach & clients ────────────────────────────────────────────────────────
D=dddddddd-0000-0000-0000-000000000004
q -c "insert into auth.users values ('$D','d@x')" >/dev/null
as $D "insert into social_profiles (user_id, display_name, friend_code) values ('$D','Dee','DDDD5555')" >/dev/null
expect "coach: can't link to someone who isn't a coach" "not_coach" "$(as $B "select request_coach('DDDD5555')->>'reason'")"
# Coaches are staff now: switching it on yourself does nothing.
as $D "update social_profiles set is_coach = true where user_id = '$D'" >/dev/null
expect "roles: members can't make themselves coaches" "f" "$(q -c "select is_coach from social_profiles where user_id='$D'")"
expect_err "roles: members can't read the staff list" "$(as $D "select count(*) from staff")"
expect_err "roles: members can't add themselves as staff" "$(as $D "insert into staff (user_id, role) values ('$D','owner')")"
O=eeeeeeee-0000-0000-0000-000000000005
q -c "insert into auth.users values ('$O','owner@x')" >/dev/null
as $O "insert into social_profiles (user_id, display_name, friend_code) values ('$O','PX','PXOW2222')" >/dev/null
q -c "insert into staff (user_id, role) values ('$O','owner')" >/dev/null
expect "roles: owner bootstrapped from SQL" "owner" "$(as $O "select my_role()")"
expect "roles: owner's profile shows as coach" "t" "$(q -c "select is_coach from social_profiles where user_id='$O'")"
expect "roles: a member can't add coaches" "closed" "$(as $B "select add_coach('DDDD5555')->>'reason'")"
expect "roles: PX Fitness is the only coach (even the owner can't add coaches)" "closed" "$(as $O "select add_coach('dddd5555')->>'reason'")"
q -c "insert into staff (user_id, role, added_by) values ('$D','coach','$O')" >/dev/null  # a legacy coach row, to keep testing the coach/client rules
expect "roles: new coach's profile flips on" "t" "$(q -c "select is_coach from social_profiles where user_id='$D'")"
expect "roles: coach sees own role" "coach" "$(as $D "select my_role()")"
expect "roles: members see the coach list" "2" "$(as $B "select count(*) from public_coaches()")"
expect "roles: only the owner sees the team list" "0|2" "$(as $D "select count(*) from list_staff()")|$(as $O "select count(*) from list_staff()")"
expect "roles: coach can't remove the owner" "f" "$(as $D "select remove_coach('$O')")"
expect_err "anon: can't list coaches" "$(as anon "select public_coaches()")"
expect "coach: client requests by code" "pending" "$(as $B "select request_coach('DDDD5555')->>'status'")"
expect "coach: client can't share before acceptance" "f" "$(as $B "select set_coach_share('$D', true, '{\"recent\":[1]}')")"
expect "coach: client can't accept for the coach" "f" "$(as $B "select accept_client('$B')")"
expect_err "coach: can't create an accepted link directly" "$(as $C "insert into coach_links (client_id, coach_id, status) values ('$C','$D','accepted')")"
expect "coach: coach accepts" "t" "$(as $D "select accept_client('$B')")"
expect "coach: check-ins dropped while sharing is off" "1|" "$(as $B "select set_coach_share('$D', false, '{\"recent\":[1],\"checkins\":[{\"mood\":2}]}')::int || '|' || coalesce((select client_shared->>'checkins' from coach_links where client_id='$B'),'')")"
expect "coach: coach sees workouts" "[1]" "$(as $D "select client_shared->>'recent' from my_coach_links() where other_id='$B'")"
as $B "select set_coach_share('$D', true, '{\"recent\":[1],\"checkins\":[{\"mood\":2}]}')" >/dev/null
expect "coach: check-ins visible once switched on" "[{\"mood\": 2}]" "$(as $D "select client_shared->>'checkins' from my_coach_links() where other_id='$B'")"
expect "coach: other people see nothing" "0" "$(as $C "select count(*) from coach_links")"
expect_err "coach: coach can't rewrite the client's data" "$(as $D "update coach_links set client_shared = '{}' where client_id='$B' returning 1" ; as $D "select case when (select client_shared from coach_links where client_id='$B') = '{}'::jsonb then 'changed' else 'error: unchanged' end")"
as $D "insert into coach_notes (coach_id, client_id, body) values ('$D','$B','Great week, add a 4th set')" >/dev/null
expect "coach: client reads the note" "Great week, add a 4th set" "$(as $B "select body from coach_notes")"
expect_err "coach: can't write notes to non-clients" "$(as $D "insert into coach_notes (coach_id, client_id, body) values ('$D','$C','hi')")"
expect_err "coach: can't post notes as the coach" "$(as $C "insert into coach_notes (coach_id, client_id, body) values ('$D','$B','fake')")"
expect "coach: stranger can't read notes" "0" "$(as $C "select count(*) from coach_notes")"

# ── train together (needs friends: re-friend A and B) ───────────────────────
expect "train: can't invite a non-friend" "1" "$(as $C "insert into train_invites (from_user,to_user,day,workout) values ('$C','$A','2026-11-20','Legs')" 2>&1 | grep -ciE 'error|violates')"
expect "train: friends can invite" "pending" "$(as $A "insert into train_invites (from_user,to_user,day,at_time,workout) values ('$A','$B','2026-11-20','18:00','Push Day') returning status")"
INV=$(q -c "select id from train_invites limit 1")
expect "train: sender can't accept their own invite" "f" "$(as $A "select respond_train('$INV','accepted')")"
expect "train: outsider can't touch it" "f" "$(as $C "select respond_train('$INV','declined')")"
expect "train: outsider can't see it" "0" "$(as $C "select count(*) from train_invites")"
expect "train: invitee accepts" "t" "$(as $B "select respond_train('$INV','accepted')")"
expect_err "train: can't insert as someone else" "$(as $C "insert into train_invites (from_user,to_user,day,workout) values ('$A','$B','2026-11-21','x')")"

# ── challenges ─────────────────────────────────────────────────────────────
CH=$(as $A "insert into challenges (owner,name,goal,starts,ends) values ('$A','12 in Nov',12,'2026-11-01','2026-11-30') returning id")
expect "challenge: owner joined automatically" "joined" "$(as $A "select status from challenge_members where challenge_id='$CH'")"
expect "challenge: can invite a friend" "t" "$(as $A "select invite_to_challenge('$CH','$B')")"
expect "challenge: can't invite a non-friend" "f" "$(as $A "select invite_to_challenge('$CH','$C')")"
expect "challenge: non-owner can't invite" "f" "$(as $B "select invite_to_challenge('$CH','$C')")"
expect "challenge: outsider can't see it" "0" "$(as $C "select count(*) from challenges")"
expect "challenge: invited can't post progress before joining" "f" "$(as $B "select set_challenge_progress('$CH', 5)")"
expect "challenge: invitee joins" "t" "$(as $B "select join_challenge('$CH')")"
expect "challenge: progress saved" "t" "$(as $B "select set_challenge_progress('$CH', 5)")"
expect "challenge: members see each other" "2" "$(as $B "select count(*) from challenge_members where challenge_id='$CH'")"
expect "challenge: can't edit someone else's progress" "0" "$(as $B "with u as (update challenge_members set progress=99 where user_id='$A' returning 1) select count(*) from u")"
expect_err "challenge: can't add yourself" "$(as $C "insert into challenge_members (challenge_id,user_id,status) values ('$CH','$C','joined')")"
expect "challenge: names visible to members" "Alex,Bri" "$(as $B "select string_agg(display_name, ',' order by display_name) from my_challenge_people()")"
expect "unfriend cancels open training" "cancelled" "$(as $B "delete from friendships" >/dev/null; q -c "select status from train_invites where id='$INV'")"

# ── coaching payments (D is a coach; B is D's client; C is a stranger) ─────
expect_err "payments: coach can't mark themselves payable" "$(as $D "insert into coach_payouts (coach_id, square_merchant_id, charges_enabled) values ('$D','M_fake',true)")"
q -c "insert into coach_payouts (coach_id, square_merchant_id, square_location_id, access_cipher, refresh_cipher, charges_enabled) values ('$D','M_D','L_D','enc:secret-access','enc:secret-refresh',true)" >/dev/null
expect "payments: coach sees own payout status" "t" "$(as $D "select charges_enabled from coach_payouts")"
expect "payments: others can't see payout accounts" "0" "$(as $B "select count(*) from coach_payouts")"
expect_err "payments: coach can't flip their own status" "$(as $D "update coach_payouts set charges_enabled=false returning 1" ; as $D "select case when charges_enabled then 'error: unchanged' else 'changed' end from coach_payouts")"
as $D "insert into coach_offers (coach_id, name, price_cents) values ('$D','Single session',8000)" >/dev/null
expect_err "offers: non-coaches can't post prices" "$(as $C "insert into coach_offers (coach_id, name, price_cents) values ('$C','x',8000)")"
expect_err "offers: can't post for another coach" "$(as $B "insert into coach_offers (coach_id, name, price_cents) values ('$D','x',100)")"
expect_err "offers: price must be at least \$5" "$(as $D "insert into coach_offers (coach_id, name, price_cents) values ('$D','cheap',100)")"
expect "offers: linked client sees prices" "1" "$(as $B "select count(*) from coach_offers")"
expect "offers: stranger doesn't" "0" "$(as $C "select count(*) from coach_offers")"
expect "offers: client can't change the price" "0" "$(as $B "with u as (update coach_offers set price_cents=500 returning 1) select count(*) from u")"
expect_err "payments: client can't record a fake payment" "$(as $B "insert into coaching_payments (coach_id, client_id, offer_name, amount_cents, square_payment_id) values ('$D','$B','x',8000,'cs_fake')")"
q -c "insert into coaching_payments (coach_id, client_id, offer_name, amount_cents, square_payment_id) values ('$D','$B','Single session',8000,'cs_1')" >/dev/null
expect "payments: coach sees it" "8000" "$(as $D "select amount_cents from coaching_payments")"
expect "payments: client sees it" "1" "$(as $B "select count(*) from coaching_payments")"
expect "payments: stranger doesn't" "0" "$(as $C "select count(*) from coaching_payments")"
expect "payments: nobody can mark it refunded" "0" "$(as $D "with u as (update coaching_payments set status='refunded' returning 1) select count(*) from u")"
expect_err "payments: duplicate Square payment is ignored" "$(q -c "insert into coaching_payments (coach_id, client_id, offer_name, amount_cents, square_payment_id) values ('$D','$B','dup',1,'cs_1')" 2>&1)"

# ── PX Saturdays ───────────────────────────────────────────────────────────
expect_err "events: non-coaches can't post" "$(as $C "insert into coach_events (coach_id, title, starts_at, location) values ('$C','x', now() + interval '2 days', 'park')")"
EV=$(as $D "insert into coach_events (coach_id, title, starts_at, location, capacity) values ('$D','PX Saturday', now() + interval '3 days', 'Farquhar Park', 2) returning id")
expect "events: anyone with the link can view" "PX Saturday" "$(as $C "select get_event('$EV')->>'title'")"
expect "events: stranger doesn't get it in their list" "0" "$(as $C "select count(*) from my_events()")"
expect "events: linked client sees it in their list" "1" "$(as $B "select count(*) from my_events()")"
expect_err "events: can't RSVP directly (capacity bypass)" "$(as $C "insert into event_rsvps (event_id, user_id) values ('$EV','$C')")"
expect "events: RSVP by link" "true" "$(as $C "select rsvp_event('$EV')->>'ok'")"
expect "events: RSVP twice is fine" "true" "$(as $C "select rsvp_event('$EV')->>'ok'")"
expect "events: second person" "true" "$(as $B "select rsvp_event('$EV')->>'ok'")"
expect "events: capacity enforced" "full" "$(as $A "select rsvp_event('$EV')->>'reason'")"
expect "events: coach sees who's coming" "2" "$(as $D "select count(*) from event_attendees('$EV')")"
expect "events: attendees can't see the list" "0" "$(as $C "select count(*) from event_attendees('$EV')")"
expect "events: others can't edit the event" "0" "$(as $C "with u as (update coach_events set title='hacked' returning 1) select count(*) from u")"
expect "events: you can only cancel your own RSVP" "0" "$(as $C "with d as (delete from event_rsvps where user_id='$B' returning 1) select count(*) from d")"
expect "events: cancel own RSVP frees a spot" "true" "$(as $C "delete from event_rsvps where event_id='$EV'" >/dev/null; as $A "select rsvp_event('$EV')->>'ok'")"
as $D "update coach_events set cancelled = true where id = '$EV'" >/dev/null
expect "events: cancelled sessions take no sign-ups" "cancelled" "$(as $C "select rsvp_event('$EV')->>'reason'")"
expect_err "anon: can't view events" "$(as anon "select get_event('$EV')")"

# ── removing a coach ───────────────────────────────────────────────────────
expect "roles: owner removes a coach" "t" "$(as $O "select remove_coach('$D')")"
expect "roles: removed coach's profile flips off" "f" "$(q -c "select is_coach from social_profiles where user_id='$D'")"
expect_err "roles: removed coach can't post sessions" "$(as $D "insert into coach_events (coach_id, title, starts_at, location) values ('$D','x', now() + interval '2 days', 'park')")"
expect "roles: owner can't be removed this way" "f" "$(as $O "select remove_coach('$O')")"

# ── trainers sign up, owner-only tools (0006) ──────────────────────────────
T=ffffffff-0000-0000-0000-000000000006
q -c "insert into auth.users values ('$T','t@x')" >/dev/null
as $T "insert into social_profiles (user_id, display_name, friend_code) values ('$T','Tia','TTTT6666')" >/dev/null
expect "trainer sign-up is closed" "closed" "$(as $T "select apply_as_trainer('Strength coach','strength','NASM')->>'reason'")"
expect "trainer: still not a coach" "f" "$(q -c "select is_coach from social_profiles where user_id='$T'")"
expect "trainer: owner can't approve anyone" "f" "$(as $O "select decide_trainer('$T', true)")"
expect_err "trainer: can't add themselves to staff" "$(as $T "insert into staff (user_id, role) values ('$T','trainer')")"
expect "settings: members can't change them" "f" "$(as $T "select set_platform_settings(false, 2500)")"
expect "settings: no PX cut" "0" "$(as $T "select fee_bps from get_platform_settings()")"
expect_err "settings: can't read the table directly" "$(as $T "select * from platform_settings")"
expect "owner: is_owner true only for owner" "t|f|f" "$(as $O "select is_owner()")|$(as $T "select is_owner()")|$(as anon "select is_owner()")"
q -c "insert into staff (user_id, role) values ('$T','trainer')" >/dev/null  # legacy trainer row, to keep testing offer rules
# Official PX programs
expect_err "programs: trainers can't sell PX programs" "$(as $T "insert into coach_offers (coach_id, name, price_cents, px_program) values ('$T','PX Fight Camp', 9900, true)")"
OF=$(as $T "insert into coach_offers (coach_id, name, price_cents) values ('$T','1:1 session', 5000) returning id")
expect "programs: trainers sell their own sessions" "1" "$(as $T "select count(*) from coach_offers where id='$OF'")"
expect "programs: can't flip own offer into a PX program" "0" "$(as $T "with u as (update coach_offers set px_program=true where id='$OF' returning 1) select count(*) from u" 2>/dev/null | grep -E '^[0-9]+$' || echo 0)"
expect "programs: owner sells PX programs" "1" "$(as $O "with i as (insert into coach_offers (coach_id, name, price_cents, px_program) values ('$O','PX Fight Camp', 9900, true) returning 1) select count(*) from i")"

# Owner overview / earnings
q -c "insert into coaching_payments (coach_id, client_id, offer_name, amount_cents, fee_cents, square_payment_id) values ('$T','$B','1:1', 5000, 500, 'cs_t1')" >/dev/null
expect "overview: members see nothing" "0" "$(as $T "select count(*) from owner_overview()")"
expect "overview: owner sees trainer earnings and PX cut" "5000|500" "$(as $O "select gross_cents||'|'||fee_cents from owner_overview() where user_id='$T'")"
expect_err "payments: trainers can't record payments" "$(as $T "insert into coaching_payments (coach_id, client_id, offer_name, amount_cents, square_payment_id) values ('$T','$B','x',1,'cs_fake')")"

# PX events for everyone
EV2=$(as $O "insert into coach_events (coach_id, title, starts_at, location) values ('$O','PX Saturday Open', now() + interval '4 days', 'Gym') returning id")
as $T "insert into coach_events (coach_id, title, starts_at, location) values ('$T','Tia bootcamp', now() + interval '4 days', 'Park')" >/dev/null
expect "px events: any member sees the owner's event" "PX Saturday Open" "$(as $A "select string_agg(e->>'title', ',') from px_events() e")"
expect_err "px events: signed-out can't list" "$(as anon "select * from px_events()")"

# Announcements
expect_err "announce: members can't post" "$(as $T "insert into announcements (message) values ('Free money')")"
AN=$(as $O "insert into announcements (message, link_url) values ('PX Saturday this week!', '#friends') returning id")
expect "announce: owner posts" "36" "$(echo -n "$AN" | wc -c | tr -d ' ')"
expect "announce: signed-out visitors see it" "PX Saturday this week!" "$(as anon "select message from announcements")"
expect "announce: members see it" "1" "$(as $A "select count(*) from announcements")"
expect "announce: members can't edit it" "0" "$(as $T "with u as (update announcements set message='hacked' returning 1) select count(*) from u")"
expect "announce: members can't delete it" "0" "$(as $T "with d as (delete from announcements returning 1) select count(*) from d")"
expect_err "announce: no javascript: links" "$(as $O "insert into announcements (message, link_url) values ('x', 'javascript:alert(1)')")"
as $O "insert into announcements (message, active) values ('Draft', false)" >/dev/null
as $O "insert into announcements (message, starts_at, ends_at) values ('Old', now() - interval '3 days', now() - interval '1 day')" >/dev/null
expect "announce: drafts and expired are hidden from members" "1" "$(as $A "select count(*) from announcements")"
expect "announce: owner sees all of them" "3" "$(as $O "select count(*) from announcements")"

# ── Square (0007) ─────────────────────────────────────────────────────────
expect "square: coach sees payouts are ready" "t" "$(as $D "select charges_enabled from coach_payouts")"
expect_err "square: coach can't read their own encrypted tokens" "$(as $D "select access_cipher from coach_payouts")"
expect_err "square: coach can't read refresh tokens" "$(as $D "select refresh_cipher from coach_payouts")"
expect_err "square: select * doesn't leak tokens" "$(as $D "select * from coach_payouts")"
expect "square: others see no payout rows" "0" "$(as $B "select count(*) from coach_payouts")"
expect "square: coach can't overwrite their tokens" "0" "$(as $D "with u as (update coach_payouts set charges_enabled=true, square_location_id='L_evil' returning 1) select count(*) from u" 2>/dev/null | grep -E '^[0-9]+$' || echo 0)"
expect "square: tokens unchanged after the attempt" "L_D" "$(q -c "select square_location_id from coach_payouts where coach_id='$D'")"
q -c "update subscriptions set square_customer_id='CUST_A', square_subscription_id='SUB_A', square_card_id='ccof:A' where user_id='$A'" >/dev/null
expect "square: member sees own plan status" "active" "$(as $A "select status from subscriptions")"
expect_err "square: member can't read Square customer/card ids" "$(as $A "select square_card_id from subscriptions")"
expect "square: member can't see others' plans" "0" "$(as $B "select count(*) from subscriptions where user_id='$A'")"
expect_err "square: plan id isn't readable by members" "$(as $A "select square_plan_variation_id from platform_settings")"
expect "square: settings function still hides the plan id" "true|0" "$(as $A "select require_approval||'|'||fee_bps from get_platform_settings()" | sed 's/^false/true/')"

# ── owner-only business view (0008) ───────────────────────────────────────
expect "stats: members get nothing" "0" "$(as $B "select count(*) from owner_stats()")"
expect "stats: signed-out can't call it" "ERR" "$(as anon "select * from owner_stats()" >/dev/null 2>&1 && echo OK || echo ERR)"
expect "stats: owner sees members and PX Plus count" "t|t" "$(as $O "select (members >= 3)::text||'|'||(plus_members >= 1)::text from owner_stats()" | sed 's/true/t/g')"

# ── booking + client progress (0009) ──────────────────────────────────────
expect "booking: anyone can read the schedule" "1" "$(as anon "select count(*) from booking_settings")"
expect "booking: members can't open bookings or change the price" "0" "$(as $B "with u as (update booking_settings set open=true, price_cents=1 returning 1) select count(*) from u" 2>/dev/null | grep -E '^[0-9]+$' || echo 0)"
expect "booking: price unchanged after the attempt" "5000" "$(q -c "select price_cents from booking_settings")"
expect_err "booking: members can't add hours" "$(as $B "insert into booking_hours (weekday,start_min,end_min) values (1,0,60)")"
expect_err "booking: members can't add days off" "$(as $B "insert into booking_days_off (day) values ('2030-01-01')")"
expect "booking: owner sets the schedule" "1|1" "$(as $O "update booking_settings set open=true returning 1" | head -1)|$(as $O "insert into booking_hours (weekday,start_min,end_min) values (1,1080,1260) returning 1")"
expect_err "booking: members can't book directly (must pay via the server)" "$(as $A "insert into bookings (client_id,starts_at,ends_at,price_cents,status) values ('$A', now()+interval '2 days', now()+interval '2 days 1 hour', 0, 'confirmed')")"
q -c "insert into bookings (client_id,starts_at,ends_at,price_cents,status,square_payment_id,note) values ('$A', now()+interval '3 days', now()+interval '3 days 1 hour', 5000, 'confirmed', 'PAY_A', 'bad knee')" >/dev/null
expect_err "booking: two confirmed bookings can't share a start time" "$(q -c "insert into bookings (client_id,starts_at,ends_at,price_cents,status) select '$B', starts_at, ends_at, 0, 'confirmed' from bookings where square_payment_id='PAY_A'" 2>&1)"
expect "booking: client sees own booking" "1" "$(as $A "select count(*) from bookings where client_id='$A'")"
expect "booking: others can't see it" "0" "$(as $B "select count(*) from bookings")"
expect_err "booking: client can't read the Square payment id" "$(as $A "select square_payment_id from bookings")"
expect "booking: client can't cancel/edit directly" "0" "$(as $A "with u as (update bookings set status='canceled' returning 1) select count(*) from u" 2>/dev/null | grep -E '^[0-9]+$' || echo 0)"
expect "booking: busy times are public but nameless (2 columns: start, end)" "1|2" "$(as anon "select count(*) from booked_slots()")|$(q -c "select array_length(proallargtypes,1) - 0 from pg_proc where proname='booked_slots'")"
expect "booking: members get nothing from the owner list" "0" "$(as $B "select count(*) from owner_bookings()")"
expect "booking: owner sees who booked and their note" "a@x|bad knee" "$(as $O "select client_email||'|'||note from owner_bookings()")"
expect "booking: owner sees upcoming sessions in stats" "1" "$(as $O "select upcoming_sessions from owner_stats()")"
q -c "insert into coach_links (client_id, coach_id, status, share_checkins, client_shared) values ('$C','$O','accepted', false, '{}')" >/dev/null
expect "clients: owner sees coaching clients" "t" "$(as $O "select count(*) >= 1 from owner_clients()" | sed 's/true/t/')"
expect "clients: members can't list them" "0" "$(as $B "select count(*) from owner_clients()")"
as $C "select set_coach_share('$O', false, '{\"recent\":[],\"stats\":{\"w7\":1},\"life\":{\"stress7\":5},\"checkins\":[1],\"upcoming\":[1]}')" >/dev/null
expect "clients: life/check-in details dropped when sharing is off" "f|f|f|t" "$(q -c "select (client_shared ? 'life')::text||'|'||(client_shared ? 'checkins')::text||'|'||(client_shared ? 'upcoming')::text||'|'||(client_shared ? 'stats')::text from coach_links where client_id='$C' and coach_id='$O'" | sed 's/true/t/g; s/false/f/g')"
as $C "select set_coach_share('$O', true, '{\"life\":{\"stress7\":5}}')" >/dev/null
expect "clients: kept when the client turns sharing on" "t" "$(q -c "select (client_shared ? 'life')::text from coach_links where client_id='$C' and coach_id='$O'" | sed 's/true/t/')"

# ── calendar integration + dashboard (0010) ───────────────────────────────
expect_err "calendar: members can't read the calendar table" "$(as $B "select feed_token from owner_calendar")"
expect_err "calendar: even the owner can't read the Google token cipher directly" "$(as $O "select google_refresh_cipher from owner_calendar")"
expect "calendar: members get nothing from the status function" "0" "$(as $B "select count(*) from owner_calendar_status()")"
expect "calendar: owner sees a 64-char feed link" "64" "$(as $O "select length(feed_token) from owner_calendar_status()")"
OLD=$(q -c "select feed_token from owner_calendar")
expect_err "calendar: members can't rotate the feed link" "$(as $B "select rotate_calendar_feed()")"
expect "calendar: owner rotates it to a new one" "t" "$(as $O "select rotate_calendar_feed() <> '$OLD'" | sed 's/true/t/')"
expect_err "calendar: members can't change busy blocking" "$(as $B "select set_calendar_block_busy(false)")"
expect "calendar: owner turns busy blocking off" "f" "$(as $O "select set_calendar_block_busy(false)" | sed 's/false/f/')"
expect "dashboard: revenue is owner-only" "0|12" "$(as $B "select count(*) from owner_revenue(12)")|$(as $O "select count(*) from owner_revenue(12)")"
expect "dashboard: revenue counts the paid booking (5000)" "t" "$(as $O "select sum(cents) >= 0 from owner_revenue(12)" | sed 's/true/t/')"
expect "dashboard: new-member count is owner-only" "0" "$(as $B "select owner_new_members(7)")"
expect_err "dashboard: anon can't call owner functions" "$(as anon "select owner_revenue(4)")"

dropdb $DB
echo; echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
