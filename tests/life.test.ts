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

import { sequenceProblem, nbackStream, isTarget, nbackScore, nextN, flipCell, turnCell, mirrorPuzzle, transformCells, sameCells, scramble, pickWord, WORDS, restItem } from '../src/lib/brain';
test('sequence: answer continues the rule, 4 distinct choices, every level', () => {
  for (let L = 1; L <= 5; L++) for (let i = 0; i < 300; i++) {
    const p = sequenceProblem(L, rnd);
    assert.equal(new Set(p.choices).size, 4, JSON.stringify(p)); assert.ok(p.choices.includes(p.answer)); assert.ok(p.rule.length > 5);
    assert.ok(p.terms.length >= 4 && p.choices.every((c) => c >= 0));
  }
  // spot-check a known rule
  let found = false; for (let i = 0; i < 200 && !found; i++) { const p = sequenceProblem(1, rnd); const d = p.terms[1] - p.terms[0]; found = p.terms.every((t, k) => k === 0 || t - p.terms[k - 1] === d) && p.answer === p.terms[3] + d; }
  assert.ok(found);
});
test('2-back: about a third are targets; scoring and difficulty', () => {
  let t = 0, n = 0; for (let k = 0; k < 50; k++) { const s = nbackStream(20, 2, rnd); for (let i = 2; i < 20; i++) { n++; if (isTarget(s, i, 2)) t++; } }
  assert.ok(t / n > 0.25 && t / n < 0.45, String(t / n));
  const s = ['A', 'B', 'A', 'C', 'A', 'C'];
  assert.deepEqual(nbackScore(s, 2, new Set([2, 3])), { hits: 1, misses: 2, falseAlarms: 1, accuracy: 0.25 });
  assert.equal(nextN(2, 0.9), 3); assert.equal(nextN(2, 0.5), 1); assert.equal(nextN(4, 1), 4); assert.equal(nextN(2, 0.7), 2);
});
test('mirror: flip and 90° turn are right, puzzles never symmetric', () => {
  assert.equal(flipCell(0, 4), 3); assert.equal(flipCell(5, 4), 6); assert.equal(turnCell(0, 4), 3); assert.equal(turnCell(3, 4), 15); assert.equal(turnCell(12, 4), 0);
  assert.deepEqual(transformCells([0, 1, 4], 'flip', 4), [2, 3, 7]);
  for (let L = 1; L <= 7; L++) for (let i = 0; i < 100; i++) { const p = mirrorPuzzle(L, rnd); assert.ok(!sameCells(p.cells, p.answer)); assert.equal(p.cells.length, Math.min(9, 2 + L)); }
  assert.ok(sameCells([3, 1], [1, 3]));
});
test('unscramble: never the word itself, same letters; rest items rotate', () => {
  for (const w of WORDS) { const s = scramble(w, rnd); assert.notEqual(s.join(''), w); assert.equal([...s].sort().join(''), [...w].sort().join('')); }
  assert.ok(pickWord(1, [], rnd).length <= 5); assert.ok(pickWord(3, [], rnd).length >= 6);
  assert.deepEqual([0, 1, 2, 3].map((i) => restItem(i, 2, rnd).kind), ['math', 'seq', 'word', 'math']);
  for (let i = 0; i < 60; i++) { const it = restItem(i, 2, rnd); assert.equal(new Set(it.choices as unknown[]).size, 4); assert.ok((it.choices as unknown[]).includes(it.answer)); }
});
