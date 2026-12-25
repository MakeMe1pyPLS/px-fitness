import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, escapeText, fold, googleCalendarUrl } from '../src/lib/ics';

const E = { uid: 'abc', start: '2026-12-29T00:00:00Z', end: '2026-12-29T01:00:00Z', title: '1:1 session, PX Fitness', description: 'Bring water;\nbands', location: 'Riverfront Park' };
test('ics: valid calendar with escaped text, CRLF, reminder', () => {
  const s = buildIcs([E], { name: 'PX Fitness bookings', now: '2026-12-25T12:00:00Z', refreshMinutes: 15 });
  assert.ok(s.startsWith('BEGIN:VCALENDAR\r\n') && s.endsWith('END:VCALENDAR\r\n'));
  assert.match(s, /DTSTART:20261229T000000Z\r\nDTEND:20261229T010000Z/);
  assert.match(s, /SUMMARY:1:1 session\\, PX Fitness/);
  assert.match(s, /DESCRIPTION:Bring water\\;\\nbands/);
  assert.match(s, /UID:abc@px-fitness/); assert.match(s, /TRIGGER:-PT1H/); assert.match(s, /REFRESH-INTERVAL;VALUE=DURATION:PT15M/);
  assert.ok(s.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
  const c = buildIcs([{ ...E, status: 'CANCELLED' }]); assert.match(c, /STATUS:CANCELLED/); assert.doesNotMatch(c, /VALARM/);
});
test('ics: folding and escaping', () => {
  assert.equal(escapeText('a,b;c\\d'), 'a\\,b\\;c\\\\d');
  const long = 'DESCRIPTION:' + 'x'.repeat(200);
  const f = fold(long); assert.ok(f.split('\r\n').every((l) => l.length <= 75)); assert.equal(f.replace(/\r\n /g, ''), long);
  assert.ok(fold('SUMMARY:' + 'é'.repeat(60)).split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
});
test('google calendar link', () => {
  const u = new URL(googleCalendarUrl(E));
  assert.equal(u.searchParams.get('dates'), '20261229T000000Z/20261229T010000Z'); assert.equal(u.searchParams.get('text'), E.title);
});

import { encrypt, decrypt, signState, verifyState, authUrl, SCOPES } from '../api/_google';
const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7 % 256)).toString('base64');
const OTHER = Buffer.from(Array.from({ length: 32 }, (_, i) => 255 - i)).toString('base64');
const OWNER = '11111111-2222-3333-4444-555555555555';
test('google: refresh token encryption round-trips and fails with the wrong key', async () => {
  const c = await encrypt('1//refresh-token-xyz', KEY);
  assert.match(c, /^v1\./); assert.ok(!c.includes('refresh'));
  assert.equal(await decrypt(c, KEY), '1//refresh-token-xyz');
  await assert.rejects(decrypt(c, OTHER));
  assert.notEqual(await encrypt('same', KEY), await encrypt('same', KEY)); // random IV
});
test('google: OAuth state is signed, owner-bound and expires', async () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const st = await signState(OWNER, now, KEY);
  assert.equal(await verifyState(st, now + 60_000, KEY), OWNER);
  assert.equal(await verifyState(st, now + 11 * 60_000, KEY), null);   // expired
  assert.equal(await verifyState(st, now, OTHER), null);               // wrong key
  const [, ts, sig] = st.split('.');
  assert.equal(await verifyState(`99999999-2222-3333-4444-555555555555.${ts}.${sig}`, now, KEY), null); // swapped owner
  assert.equal(await verifyState('garbage', now, KEY), null);
});
test('google: consent URL asks only for calendar events + free/busy, offline', () => {
  process.env.GOOGLE_CLIENT_ID = 'cid.apps.googleusercontent.com';
  const u = new URL(authUrl(new Request('https://px.example/api/google-calendar'), 'S'));
  assert.equal(u.searchParams.get('redirect_uri'), 'https://px.example/api/google-calendar');
  assert.equal(u.searchParams.get('access_type'), 'offline'); assert.equal(u.searchParams.get('state'), 'S');
  assert.deepEqual(u.searchParams.get('scope')!.split(' '), SCOPES);
  assert.ok(!SCOPES.includes('https://www.googleapis.com/auth/calendar'));
});
