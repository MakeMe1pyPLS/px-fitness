import test from 'node:test';
import assert from 'node:assert/strict';
import { workoutStreak } from '../src/lib/streak';
const S = (...d: string[]) => d.map((plannedFor) => ({ plannedFor, status: 'completed' as const }));
const MWF = [1, 3, 5]; // Mon, Wed, Fri
// Dec 2026: Mon 7, Wed 9, Fri 11, Mon 14, Wed 16, Fri 18, Sun 20

test('rest days in between never break it', () => {
  const r = workoutStreak(S('2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14', '2026-12-16', '2026-12-18'), MWF, '2026-12-20');
  assert.equal(r.current, 6); assert.equal(r.best, 6); assert.equal(r.todayIsTraining, false); assert.equal(r.atRisk, false);
});
test('missing a scheduled day resets it', () => {
  const r = workoutStreak(S('2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16'), MWF, '2026-12-17'); // skipped Fri 11
  assert.equal(r.current, 2); assert.equal(r.best, 2);
});
test('today does not count against you until it is over', () => {
  const r = workoutStreak(S('2026-12-14', '2026-12-16'), MWF, '2026-12-18'); // Fri, not trained yet
  assert.equal(r.current, 2); assert.equal(r.atRisk, true); assert.equal(r.todayDone, false);
  const r2 = workoutStreak(S('2026-12-14', '2026-12-16', '2026-12-18'), MWF, '2026-12-18');
  assert.equal(r2.current, 3); assert.equal(r2.atRisk, false);
});
test('a bonus workout on a rest day adds +1', () => {
  const r = workoutStreak(S('2026-12-14', '2026-12-15', '2026-12-16'), MWF, '2026-12-16'); // Tue is a rest day
  assert.equal(r.current, 3);
});
test('best keeps the longest run; abandoned and future sessions do not count', () => {
  const r = workoutStreak([...S('2026-12-01', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-16'), { plannedFor: '2026-12-18', status: 'abandoned' as const }, ...S('2026-12-25')], [1, 2, 3, 4, 5], '2026-12-18');
  // Tue1 Wed2 (Thu3 missed → reset) Fri4 Mon7 (Tue8 missed → reset) … Wed16, Thu17 missed → reset; Fri18 abandoned, today
  assert.equal(r.best, 2); assert.equal(r.current, 0);
});
test('no schedule set: breaks only after 3 empty days in a row', () => {
  assert.equal(workoutStreak(S('2026-12-10', '2026-12-12', '2026-12-14'), [], '2026-12-16').current, 3);
  assert.equal(workoutStreak(S('2026-12-10', '2026-12-14'), [], '2026-12-15').current, 1);
  assert.deepEqual(workoutStreak([], MWF, '2026-12-16'), { current: 0, best: 0, todayDone: false, todayIsTraining: true, atRisk: false });
});

import { schedule, crossedMilestone } from '../src/lib/frames';
test('frames: GSAP-style positions resolve to absolute times', () => {
  const t = (at: unknown, dur = 1) => ({ target: 'x', frames: [], dur, at: at as never });
  const { items, duration } = schedule([t(undefined, 0.5), t('>'), t('<'), t('+=0.25', 0.5), t('-=0.2', 0.4), t('<+=0.1', 0.3), t(2, 0.2)]);
  assert.deepEqual(items.map((i) => [i.start, +i.end.toFixed(2)]), [[0, 0.5], [0.5, 1.5], [0.5, 1.5], [1.75, 2.25], [2.05, 2.45], [2.15, 2.45], [2, 2.2]]);
  assert.equal(+duration.toFixed(2), 2.45);
});
test('frames: streak milestones fire once when crossed', () => {
  assert.equal(crossedMilestone(2, 3), 3); assert.equal(crossedMilestone(3, 4), null); assert.equal(crossedMilestone(6, 7), 7);
  assert.equal(crossedMilestone(0, 1), null); assert.equal(crossedMilestone(99, 100), 100);
});

import { stepAt } from '../src/lib/technique';
test('technique: caption follows the step being shown', () => {
  const s = [0, 1.5, 3.2];
  assert.equal(stepAt(0, s), 0); assert.equal(stepAt(1.3, s), 0); assert.equal(stepAt(1.47, s), 1); // small look-ahead so the caption isn't late
  assert.equal(stepAt(2, s), 1); assert.equal(stepAt(3.2, s), 2); assert.equal(stepAt(99, s), 2); assert.equal(stepAt(1, []), 0);
});
