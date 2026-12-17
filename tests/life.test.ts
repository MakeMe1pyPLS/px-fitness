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

import { extendPattern, checkTap, stroopCard, mathProblem, nextLevel, flashMs } from '../src/lib/brain';
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
test('recall: pattern grows, no immediate repeats, taps checked in order', () => {
  let s: number[] = []; for (let i = 0; i < 40; i++) s = extendPattern(s, rnd);
  assert.equal(s.length, 40);
  for (let i = 1; i < s.length; i++) { assert.notEqual(s[i], s[i - 1]); assert.ok(s[i] >= 0 && s[i] <= 8); }
  assert.equal(checkTap([1, 4], 0, 1), 'next'); assert.equal(checkTap([1, 4], 1, 4), 'done'); assert.equal(checkTap([1, 4], 1, 2), 'wrong');
  assert.ok(flashMs(30) >= 320);
});
test('focus: mostly mismatched cards', () => {
  let mismatch = 0; for (let i = 0; i < 400; i++) { const c = stroopCard(rnd); if (c.word !== c.ink) mismatch++; }
  assert.ok(mismatch > 250 && mismatch < 360, String(mismatch));
});
test('math: answer is correct and among 4 distinct non-negative choices at every level', () => {
  for (let L = 1; L <= 6; L++) for (let i = 0; i < 200; i++) {
    const p = mathProblem(L, rnd);
    const [a, op, b] = p.text.split(' '); const x = +a, y = +b;
    const real = op === '+' ? x + y : op === '−' ? x - y : op === '×' ? x * y : x / y;
    assert.equal(p.answer, real, p.text); assert.ok(Number.isInteger(real) && real >= 0, p.text);
    assert.equal(new Set(p.choices).size, 4); assert.ok(p.choices.includes(p.answer)); assert.ok(p.choices.every((c) => c >= 0));
  }
  assert.deepEqual(nextLevel(1, 2, true), { level: 2, streak: 0 });
  assert.deepEqual(nextLevel(3, 1, false), { level: 2, streak: 0 });
  assert.deepEqual(nextLevel(1, 0, false), { level: 1, streak: 0 });
});
