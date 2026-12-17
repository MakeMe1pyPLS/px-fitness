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

// ── Personal bests (on this device) ─────────────────────────────────────────
const BEST = 'px:brain-best';
export type Game = 'recall' | 'focus' | 'math';
export function getBest(g: Game): number { try { return (JSON.parse(localStorage.getItem(BEST) || '{}') as Record<string, number>)[g] ?? 0; } catch { return 0; } }
/** Saves if higher; returns true when it's a new best. */
export function saveBest(g: Game, score: number): boolean {
  try { const all = JSON.parse(localStorage.getItem(BEST) || '{}') as Record<string, number>; if (score <= (all[g] ?? 0)) return false; all[g] = score; localStorage.setItem(BEST, JSON.stringify(all)); return true; } catch { return false; }
}
