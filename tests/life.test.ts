import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLife, streak, lifeTips, promptFor, PROMPTS, type LifeData } from '../src/lib/life';

const T = '2026-12-17';
test('streak counts back from today, or yesterday if today is not ticked', () => {
  const l: LifeData = { ...emptyLife(), habits: ['water'], days: { '2026-12-15': { habits: ['water'] }, '2026-12-16': { habits: ['water'] } } };
  assert.equal(streak(l, 'water', T), 2);
  l.days[T] = { habits: ['water'] };
  assert.equal(streak(l, 'water', T), 3);
  assert.equal(streak(l, 'walk10', T), 0);
});
test('tips: high stress and short sleep are noticed, max 3', () => {
  const days: LifeData['days'] = {};
  for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']) days[d] = { habits: [], stress: 4, sleep: 5 };
  const tips = lifeTips({ ...emptyLife(), days, checks: [{ week: '2026-12-07', scores: { sleep: 3 } }, { week: '2026-12-14', scores: { sleep: 3, purpose: 2 } }] }, T);
  assert.ok(tips.length <= 3);
  assert.equal(tips[0].id, 'stress');
  assert.ok(tips.some((t) => t.id === 'sleep'));
});
test('no entries, no tips; prompts rotate weekly', () => {
  assert.deepEqual(lifeTips(emptyLife(), T), []);
  assert.ok(PROMPTS.includes(promptFor('2026-12-14')));
  assert.notEqual(promptFor('2026-12-14'), promptFor('2026-12-21'));
});
