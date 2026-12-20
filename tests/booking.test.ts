import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, canClientCancel, isBookable, openSlots, sanitizeSettings, zonedToUtc, localDay } from '../src/lib/booking';
import { clientStatus, sortClients } from '../src/lib/clientProgress';
import { frameTimes, parseForm } from '../src/lib/formCheck';

const S = { ...DEFAULT_SETTINGS, open: true, timezone: 'America/New_York', session_minutes: 60, min_notice_hours: 12, max_days_ahead: 7 };
const NOW = Date.parse('2026-12-20T09:00:00Z'); // Sun 4 AM New York

test('wall clock → UTC across time zones and DST', () => {
  assert.equal(new Date(zonedToUtc('2026-12-21', 18 * 60, 'America/New_York')).toISOString(), '2026-12-21T23:00:00.000Z'); // EST
  assert.equal(new Date(zonedToUtc('2026-07-06', 18 * 60, 'America/New_York')).toISOString(), '2026-07-06T22:00:00.000Z'); // EDT
  assert.equal(new Date(zonedToUtc('2026-12-21', 9 * 60, 'America/Los_Angeles')).toISOString(), '2026-12-21T17:00:00.000Z');
  // US DST 2027 starts Mar 14: 1:30 AM is EST, 3:30 AM is EDT
  assert.equal(new Date(zonedToUtc('2027-03-14', 90, 'America/New_York')).toISOString(), '2027-03-14T06:30:00.000Z');
  assert.equal(new Date(zonedToUtc('2027-03-14', 210, 'America/New_York')).toISOString(), '2027-03-14T07:30:00.000Z');
  assert.equal(localDay(Date.parse('2026-12-21T03:00:00Z'), 'America/New_York').day, '2026-12-20');
});

test('open slots: weekly hours, notice, days off, busy, days ahead', () => {
  const hours = [{ weekday: 1, start_min: 18 * 60, end_min: 21 * 60 }, { weekday: 0, start_min: 9 * 60, end_min: 12 * 60 }];
  const all = openSlots(S, hours, [], [], NOW);
  // Today (Sun) 9–12 is within 12h notice except none (9 AM NY = 14:00Z, now+12h = 21:00Z) → excluded. Mon 6/7/8 PM. Next Sun 9/10/11.
  assert.deepEqual(all.map((s) => s.start), ['2026-12-21T23:00:00.000Z', '2026-12-22T00:00:00.000Z', '2026-12-22T01:00:00.000Z', '2026-12-27T14:00:00.000Z', '2026-12-27T15:00:00.000Z', '2026-12-27T16:00:00.000Z']);
  assert.equal(all[0].day, '2026-12-21'); assert.equal(all[0].label, '6:00 PM');
  const off = openSlots(S, hours, ['2026-12-21'], [], NOW);
  assert.equal(off.length, 3);
  const busy = openSlots(S, hours, [], [{ starts_at: '2026-12-21T23:30:00Z', ends_at: '2026-12-22T00:30:00Z' }], NOW);
  assert.equal(busy.length, 4); // overlaps 6 PM and 7 PM
  assert.deepEqual(openSlots({ ...S, open: false }, hours, [], [], NOW), []);
  assert.ok(isBookable('2026-12-21T23:00:00Z', S, hours, [], [], NOW));
  assert.equal(isBookable('2026-12-21T23:15:00Z', S, hours, [], [], NOW), null);
  assert.equal(isBookable('2026-12-21T23:00:00Z', S, hours, [], [{ starts_at: '2026-12-21T23:00:00Z', ends_at: '2026-12-22T00:00:00Z' }], NOW), null);
});

test('cancel window and settings clamping', () => {
  assert.equal(canClientCancel('2026-12-22T00:00:00Z', 24, Date.parse('2026-12-20T23:00:00Z')), true);
  assert.equal(canClientCancel('2026-12-22T00:00:00Z', 24, Date.parse('2026-12-21T01:00:00Z')), false);
  const s = sanitizeSettings({ session_minutes: 5, price_cents: -4, timezone: 'Mars/Base', title: '  ', open: 'yes' as unknown as boolean });
  assert.equal(s.session_minutes, 15); assert.equal(s.price_cents, 0); assert.equal(s.timezone, 'America/New_York'); assert.equal(s.title, '1:1 session'); assert.equal(s.open, false);
});

test('client progress: quiet, slipping, on track, new; sorted by need', () => {
  const T = '2026-12-20';
  assert.equal(clientStatus({}, T).state, 'new');
  assert.equal(clientStatus({ stats: { w7: 3, w28: 12, last: '2026-12-19' } }, T).state, 'on-track');
  const q = clientStatus({ stats: { w7: 0, w28: 0, last: '2026-12-01' } }, T); assert.equal(q.state, 'quiet'); assert.match(q.reasons[0], /19 days/);
  assert.equal(clientStatus({ stats: { w7: 0, w28: 8, last: '2026-12-12' } }, T).state, 'slipping');
  const st = clientStatus({ stats: { w7: 2, w28: 8, last: '2026-12-19' }, checkins: [{ date: '2026-12-19', stress: 5 }, { date: '2026-12-18', stress: 4 }] }, T);
  assert.equal(st.state, 'slipping'); assert.match(st.reasons[0], /stress/i);
  const h = clientStatus({ stats: { w7: 2, w28: 8, last: '2026-12-19' }, life: { habits7: 0.1, habitsSet: 3, stress7: 2 } }, T);
  assert.match(h.reasons[0], /Habits: 10%/);
  const sorted = sortClients([{ n: 'a', status: clientStatus({ stats: { w7: 3, w28: 9, last: '2026-12-19' } }, T) }, { n: 'b', status: q }, { n: 'c', status: clientStatus({}, T) }]);
  assert.deepEqual(sorted.map((x) => x.n), ['b', 'c', 'a']);
});

test('form check: frames spread through the clip; server output is clamped', () => {
  assert.deepEqual(frameTimes(12, 6), [1, 3, 5, 7, 9, 11]);
  assert.equal(Math.max(...frameTimes(300, 6)), 27.5);
  const r = parseForm({ verdict: 'hacked', good: ['a', 'b', 'c', 'd'], fixes: [{ issue: 'x'.repeat(500), cue: 'y' }, { cue: 'no issue' }] });
  assert.equal(r.verdict, 'unclear'); assert.equal(r.good.length, 3); assert.equal(r.fixes.length, 1); assert.equal(r.fixes[0].issue.length, 120);
});
