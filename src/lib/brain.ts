// Brain games for the "Focus & reset" pad: short, real mental work, not taps for nothing.
//  - Recall: watch a growing pattern light up on a 3×3 grid, then repeat it (working memory).
//  - Focus:  a colour word printed in a different ink; tap the INK colour (Stroop: attention/inhibition).
//  - Math:   30-second mental arithmetic sprint that gets harder as you get answers right.
// Pure functions only (no React), so they are unit-tested.

export type Rand = () => number;
const pick = <T,>(a: readonly T[], r: Rand) => a[Math.floor(r() * a.length)];
const int = (lo: number, hi: number, r: Rand) => lo + Math.floor(r() * (hi - lo + 1));

// ── Recall ────────────────────────────────────────────────────────────────
/** Add one cell (0–8) to the pattern; never the same cell twice in a row. */
export function extendPattern(seq: number[], r: Rand = Math.random): number[] {
  let c = int(0, 8, r);
  if (seq.length && c === seq[seq.length - 1]) c = (c + 1 + int(0, 7, r)) % 9;
  return [...seq, c];
}
/** Check a tap at position i: 'next' (correct, keep going), 'done' (whole pattern right), 'wrong'. */
export function checkTap(seq: number[], i: number, cell: number): 'next' | 'done' | 'wrong' {
  if (seq[i] !== cell) return 'wrong';
  return i === seq.length - 1 ? 'done' : 'next';
}
/** Flash speed gets quicker as the pattern grows (ms per cell), floor 320ms. */
export const flashMs = (len: number) => Math.max(320, 650 - len * 30);

// ── Focus (Stroop) ────────────────────────────────────────────────────────
export const INKS = [
  { id: 'red', label: 'RED', hex: '#ff4d4d' },
  { id: 'blue', label: 'BLUE', hex: '#4d8dff' },
  { id: 'green', label: 'GREEN', hex: '#3ccf6e' },
  { id: 'yellow', label: 'YELLOW', hex: '#ffd23f' },
] as const;
export type InkId = (typeof INKS)[number]['id'];
export interface StroopCard { word: InkId; ink: InkId }
/** Mostly mismatched (that's the hard part); about 1 in 4 match so you can't just avoid the word. */
export function stroopCard(r: Rand = Math.random): StroopCard {
  const word = pick(INKS, r).id;
  if (r() < 0.25) return { word, ink: word };
  const others = INKS.filter((i) => i.id !== word);
  return { word, ink: pick(others, r).id };
}

// ── Math sprint ───────────────────────────────────────────────────────────
export interface Problem { text: string; answer: number; choices: number[] }
/**
 * Level 1: small + and −. Level 2: two-digit + and −. Level 3: times tables.
 * Level 4+: mixed, two-digit × one-digit, division with whole answers.
 * Four choices; the wrong ones are near misses so you actually have to work it out.
 */
export function mathProblem(level: number, r: Rand = Math.random): Problem {
  let text = '', answer = 0;
  const L = Math.max(1, Math.min(6, level));
  const kind = L === 1 ? pick(['+', '-'], r) : L === 2 ? pick(['+', '-'], r) : L === 3 ? '×' : pick(['+', '-', '×', '÷'], r);
  if (kind === '+') { const a = L === 1 ? int(2, 12, r) : int(12, 25 * L, r), b = L === 1 ? int(2, 9, r) : int(11, 20 * L, r); text = `${a} + ${b}`; answer = a + b; }
  else if (kind === '-') { const a = L === 1 ? int(6, 20, r) : int(30, 40 * L, r), b = L === 1 ? int(2, a - 1, r) : int(11, a - 5, r); text = `${a} − ${b}`; answer = a - b; }
  else if (kind === '×') { const a = L >= 5 ? int(12, 25, r) : int(3, 12, r), b = int(3, 9, r); text = `${a} × ${b}`; answer = a * b; }
  else { const b = int(3, 12, r), q = int(3, L >= 5 ? 15 : 12, r); text = `${b * q} ÷ ${b}`; answer = q; }
  const near = new Set<number>([answer]);
  const deltas = [1, -1, 2, -2, 10, -10, 5, -5];
  while (near.size < 4) { const v = answer + pick(deltas, r); if (v >= 0) near.add(v); }
  const choices = [...near].sort(() => r() - 0.5);
  return { text, answer, choices };
}
/** Level goes up every 3 right in a row, down one on a miss (never below 1). */
export function nextLevel(level: number, streak: number, correct: boolean) {
  if (!correct) return { level: Math.max(1, level - 1), streak: 0 };
  const s = streak + 1;
  return s >= 3 ? { level: Math.min(6, level + 1), streak: 0 } : { level, streak: s };
}

// ── Sequence: what comes next? (pattern reasoning) ─────────────────────────
export interface SeqProblem { terms: number[]; answer: number; choices: number[]; rule: string }
/** Level 1: add a constant. 2: growing gaps / doubling. 3+: squares, two interleaved series, add-the-last-two. */
export function sequenceProblem(level: number, r: Rand = Math.random): SeqProblem {
  const L = Math.max(1, Math.min(5, level));
  const kinds = L === 1 ? ['add'] : L === 2 ? ['add', 'grow', 'times'] : L === 3 ? ['grow', 'times', 'squares', 'sub'] : ['grow', 'squares', 'alt', 'fib', 'times', 'mixed'];
  const k = pick(kinds, r);
  let all: number[] = [], rule = '', shown = 4;
  if (k === 'add') { const a = int(1, 20, r), d = int(2, 9, r); all = [0, 1, 2, 3, 4].map((i) => a + d * i); rule = `Add ${d} each time.`; }
  else if (k === 'sub') { const d = int(3, 9, r), a = d * 5 + int(5, 40, r); all = [0, 1, 2, 3, 4].map((i) => a - d * i); rule = `Take away ${d} each time.`; }
  else if (k === 'grow') { const a = int(1, 10, r), d0 = int(1, 4, r), step = pick([1, 2], r); all = [a]; for (let i = 0; i < 4; i++) all.push(all[i] + d0 + step * i); rule = `The gap grows by ${step} each time (+${d0}, +${d0 + step}, +${d0 + 2 * step}…).`; }
  else if (k === 'times') { const a = int(1, 5, r), m = L <= 2 ? 2 : pick([2, 3], r); all = [0, 1, 2, 3, 4].map((i) => a * m ** i); rule = `Multiply by ${m} each time.`; }
  else if (k === 'squares') { const o = int(1, 5, r), add = pick([0, 0, 1, -1], r); all = [0, 1, 2, 3, 4].map((i) => (o + i) ** 2 + add); rule = add ? `Square numbers ${add > 0 ? 'plus' : 'minus'} 1 (${o}², ${o + 1}², ${o + 2}²…).` : `Square numbers: ${o}², ${o + 1}², ${o + 2}²…`; }
  else if (k === 'fib') { const a = int(1, 5, r), b = int(a, a + 5, r); all = [a, b]; for (let i = 2; i < 6; i++) all.push(all[i - 1] + all[i - 2]); rule = 'Each number is the last two added together.'; shown = 5; }
  else if (k === 'alt') { const a = int(1, 9, r), b = int(20, 40, r), d = int(2, 5, r), e = int(1, 4, r); all = [a, b, a + d, b - e, a + 2 * d, b - 2 * e]; rule = `Two series taking turns: one adds ${d}, the other takes away ${e}.`; shown = 5; }
  else { const a = int(2, 6, r); all = [a]; for (let i = 0; i < 4; i++) all.push(i % 2 === 0 ? all[i] * 2 : all[i] + 3); rule = 'Alternate: ×2, then +3.'; }
  const terms = all.slice(0, shown), answer = all[shown];
  const last = terms[terms.length - 1], gap = last - terms[terms.length - 2];
  const near = new Set<number>([answer]);
  for (const v of [last + gap, answer + 1, answer - 1, answer + 2, answer - 2, answer + 10, answer - gap]) { if (near.size >= 4) break; if (v >= 0 && v !== answer) near.add(v); }
  while (near.size < 4) near.add(answer + int(3, 12, r));
  return { terms, answer, choices: [...near].sort(() => r() - 0.5), rule };
}

// ── 2-Back: does this match the one N steps ago? (working memory) ────────────
export const NBACK_LETTERS = ['P', 'X', 'K', 'R', 'T', 'M', 'S', 'H'];
/** A stream where about 1 in 3 items is a target (matches the item n back). */
export function nbackStream(len: number, n: number, r: Rand = Math.random): string[] {
  const out: string[] = [];
  for (let i = 0; i < len; i++) {
    if (i >= n && r() < 0.33) out.push(out[i - n]);
    else { let c = pick(NBACK_LETTERS, r); let guard = 0; while (i >= n && c === out[i - n] && guard++ < 10) c = pick(NBACK_LETTERS, r); out.push(c); }
  }
  return out;
}
export const isTarget = (s: string[], i: number, n: number) => i >= n && s[i] === s[i - n];
/** Score a round: hits and correct rejections count; misses and false alarms don't. */
export function nbackScore(s: string[], n: number, pressed: Set<number>) {
  let hits = 0, misses = 0, falseAlarms = 0;
  for (let i = n; i < s.length; i++) { const t = isTarget(s, i, n), p = pressed.has(i); if (t && p) hits++; else if (t) misses++; else if (p) falseAlarms++; }
  const judged = s.length - n, correct = judged - misses - falseAlarms;
  return { hits, misses, falseAlarms, accuracy: judged ? correct / judged : 0 };
}
/** 85%+ → one step harder, under 60% → one step easier (1–4 back). */
export const nextN = (n: number, accuracy: number) => (accuracy >= 0.85 ? Math.min(4, n + 1) : accuracy < 0.6 ? Math.max(1, n - 1) : n);

// ── Mirror: flip or turn a pattern in your head (spatial reasoning) ──────────
export type Transform = 'flip' | 'turn';
export const flipCell = (c: number, size: number) => Math.floor(c / size) * size + (size - 1 - (c % size));
export const turnCell = (c: number, size: number) => { const row = Math.floor(c / size), col = c % size; return col * size + (size - 1 - row); }; // 90° clockwise
export function transformCells(cells: number[], t: Transform, size: number) { return cells.map((c) => (t === 'flip' ? flipCell(c, size) : turnCell(c, size))).sort((a, b) => a - b); }
/** More squares as you level up; from level 4 it's sometimes a 90° turn instead of a mirror. Never symmetric (that would be free). */
export function mirrorPuzzle(level: number, r: Rand = Math.random, size = 4): { cells: number[]; t: Transform; answer: number[] } {
  const k = Math.min(9, 2 + level);
  const t: Transform = level >= 4 && r() < 0.5 ? 'turn' : 'flip';
  for (let tries = 0; tries < 50; tries++) {
    const set = new Set<number>(); while (set.size < k) set.add(int(0, size * size - 1, r));
    const cells = [...set].sort((a, b) => a - b), answer = transformCells(cells, t, size);
    if (answer.join() !== cells.join()) return { cells, t, answer };
  }
  const cells = [0, 1, 4].slice(0, k); return { cells, t: 'flip', answer: transformCells(cells, 'flip', size) };
}
export const sameCells = (a: number[], b: number[]) => [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join();

// ── Unscramble: fitness & mindset words (verbal recall) ─────────────────────
export const WORDS = ['SQUAT', 'PLANK', 'LUNGE', 'TEMPO', 'GRIP', 'CORE', 'REPS', 'SWEAT', 'FOCUS', 'POWER', 'CARDIO', 'STRONG', 'GRIND', 'DRIVE', 'STEADY', 'BREATH', 'MUSCLE', 'RECOVER', 'BALANCE', 'PROGRESS', 'PULLUP', 'HABIT', 'SPRINT', 'STRETCH', 'TRAIN', 'LEGEND', 'HUSTLE', 'MINDSET', 'GLUTES', 'TRICEP'];
export function scramble(word: string, r: Rand = Math.random): string[] {
  const a = word.split('');
  for (let t = 0; t < 20; t++) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (a.join('') !== word) return a;
  }
  return [...a.slice(1), a[0]];
}
/** Pick a word that fits the level (longer words later), avoiding recent ones. */
export function pickWord(level: number, recent: string[], r: Rand = Math.random): string {
  const max = level <= 1 ? 5 : level === 2 ? 6 : 8, min = level >= 3 ? 6 : 4;
  const pool = WORDS.filter((w) => w.length >= min && w.length <= max && !recent.includes(w));
  return pick(pool.length ? pool : WORDS, r);
}

// ── Rest timer: one quick item, rotating types ────────────────────────────────
export type RestItem = { kind: 'math'; text: string; answer: number; choices: number[] } | { kind: 'seq'; text: string; answer: number; choices: number[]; rule: string } | { kind: 'word'; text: string; answer: string; choices: string[] };
export function restItem(i: number, level: number, r: Rand = Math.random): RestItem {
  const k = i % 3;
  if (k === 0) { const p = mathProblem(level, r); return { kind: 'math', text: `${p.text} = ?`, answer: p.answer, choices: p.choices }; }
  if (k === 1) { const p = sequenceProblem(Math.min(level, 3), r); return { kind: 'seq', text: `${p.terms.join(', ')}, ?`, answer: p.answer, choices: p.choices, rule: p.rule }; }
  const w = pickWord(Math.min(level, 2), [], r), others = WORDS.filter((x) => x !== w && x.length === w.length).sort(() => r() - 0.5).slice(0, 3);
  while (others.length < 3) { const x = pick(WORDS, r); if (x !== w && !others.includes(x)) others.push(x); }
  return { kind: 'word', text: `${scramble(w, r).join('')} unscrambles to?`, answer: w, choices: [w, ...others].sort(() => r() - 0.5) };
}

// ── Personal bests (on this device) ─────────────────────────────────────────
const BEST = 'px:brain-best';
export type Game = 'recall' | 'focus' | 'math' | 'sequence' | 'nback' | 'mirror' | 'unscramble';
export function getBest(g: Game): number { try { return (JSON.parse(localStorage.getItem(BEST) || '{}') as Record<string, number>)[g] ?? 0; } catch { return 0; } }
/** Saves if higher; returns true when it's a new best. */
export function saveBest(g: Game, score: number): boolean {
  try { const all = JSON.parse(localStorage.getItem(BEST) || '{}') as Record<string, number>; if (score <= (all[g] ?? 0)) return false; all[g] = score; localStorage.setItem(BEST, JSON.stringify(all)); return true; } catch { return false; }
}
