// Focus & reset: short games that make your brain actually work, plus a breathing reset.
// Recall (memory pattern), Focus (colour/word test), Math (30-second sprint), Breathe.
// Each is about a minute; personal bests are kept on this device.

import React, { useEffect, useRef, useState } from 'react';
import { celebrate } from './Moment';
import { buzz } from '../lib/fx';
import { INKS, checkTap, extendPattern, flashMs, getBest, mathProblem, mirrorPuzzle, nbackScore, nbackStream, nextLevel, nextN, pickWord, restItem, sameCells, saveBest, scramble, sequenceProblem, stroopCard, isTarget, type InkId, type Problem, type RestItem, type SeqProblem } from '../lib/brain';

type Mode = 'recall' | 'focus' | 'math' | 'sequence' | 'nback' | 'mirror' | 'unscramble' | 'breathe';
const KEY = 'px:fidget';
const MODES: { id: Mode; label: string; what: string }[] = [
  { id: 'recall', label: 'Recall', what: 'Memory' }, { id: 'focus', label: 'Focus', what: 'Attention' },
  { id: 'math', label: 'Math', what: 'Speed' }, { id: 'sequence', label: 'Sequence', what: 'Logic' },
  { id: 'nback', label: '2-Back', what: 'Working memory' }, { id: 'mirror', label: 'Mirror', what: 'Spatial' },
  { id: 'unscramble', label: 'Unscramble', what: 'Words' }, { id: 'breathe', label: 'Breathe', what: 'Reset' },
];

export function FidgetPad({ onStart }: { onStart?: () => void }) {
  const [mode, setMode] = useState<Mode>(() => { try { const m = localStorage.getItem(KEY) as Mode; return MODES.some((x) => x.id === m) ? m : 'recall'; } catch { return 'recall'; } });
  const pick = (m: string) => { setMode(m as Mode); try { localStorage.setItem(KEY, m); } catch { /* ignore */ } };
  return (
    <section className="fid focus-keep" aria-labelledby="fid-h" data-testid="fidget">
      <div>
        <h2 id="fid-h" className="eyebrow">Focus & reset</h2>
        <p className="small muted">A one-minute brain warm-up before you train. Each game works a different skill, and it gets harder as you get better.</p>
      </div>
      <div className="fid-modes" role="tablist" aria-label="Brain game">
        {MODES.map((x) => <button key={x.id} role="tab" aria-selected={mode === x.id} className="fid-mode" onClick={() => pick(x.id)} data-testid={`fid-${x.id}`}><b>{x.label}</b><span>{x.what}</span></button>)}
      </div>
      <div className="fid-stage">
        {mode === 'recall' && <Recall />}
        {mode === 'focus' && <Focus />}
        {mode === 'math' && <MathSprint />}
        {mode === 'sequence' && <Sequence />}
        {mode === 'nback' && <NBack />}
        {mode === 'mirror' && <Mirror />}
        {mode === 'unscramble' && <Unscramble />}
        {mode === 'breathe' && <Breathe />}
      </div>
      {onStart && <button className="btn btn-outline btn-block" onClick={onStart} data-testid="fid-start">Ready. Just 5 minutes →</button>}
    </section>
  );
}

const GAME_NAME: Record<string, string> = { recall: 'Recall', focus: 'Focus', math: 'Math', sequence: 'Sequence', mirror: 'Mirror', unscramble: 'Unscramble' };
/** Save a score; if it beats a real previous best (not the very first game), celebrate it. */
function newBest(game: Parameters<typeof saveBest>[0], score: number, prev: number): boolean {
  const beat = saveBest(game, score);
  if (beat && prev > 0) celebrate({ kind: 'best', big: String(score), title: 'New personal best', sub: `${GAME_NAME[game] ?? 'Brain game'}: up from ${prev}. Your brain is warmed up.` });
  return beat;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function Best({ n, label, fresh }: { n: number; label: string; fresh?: boolean }) {
  return <span className="small muted tnum" aria-live="polite">{fresh ? <b className="going">New best: {n}</b> : n ? `Best: ${n} ${label}` : ''}</span>;
}

// ── Recall: watch the pattern, repeat it. One more each round. ───────────────
function Recall() {
  const [seq, setSeq] = useState<number[]>([]);
  const [lit, setLit] = useState<number | null>(null);
  const [phase, setPhase] = useState<'idle' | 'watch' | 'you' | 'over'>('idle');
  const [i, setI] = useState(0);
  const [bad, setBad] = useState<number | null>(null);
  const [best, setBest] = useState(() => getBest('recall'));
  const [fresh, setFresh] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const play = async (s: number[]) => {
    setPhase('watch'); setI(0); await sleep(500);
    for (const c of s) { if (!alive.current) return; setLit(c); buzz(6); await sleep(flashMs(s.length)); setLit(null); await sleep(160); }
    if (alive.current) setPhase('you');
  };
  const start = () => { const s = extendPattern(extendPattern(extendPattern([]))); setSeq(s); setFresh(false); setBad(null); play(s); };
  const tap = (c: number) => {
    if (phase !== 'you') return;
    const r = checkTap(seq, i, c);
    setLit(c); setTimeout(() => setLit((x) => (x === c ? null : x)), 160);
    if (r === 'wrong') {
      buzz([30, 40, 30]); setBad(c); setPhase('over');
      const score = seq.length - 1; if (newBest('recall', score, best)) { setBest(score); setFresh(true); }
      return;
    }
    buzz(8);
    if (r === 'next') { setI(i + 1); return; }
    const s = extendPattern(seq); setSeq(s); setTimeout(() => play(s), 450);
  };
  const msg = phase === 'idle' ? 'Watch the squares light up, then tap them in the same order.' : phase === 'watch' ? 'Watch…' : phase === 'you' ? `Your turn: ${i} of ${seq.length}` : `You remembered ${seq.length - 1} in a row.`;
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }} data-testid="recall">
      <div className="recall-grid" data-phase={phase}>
        {Array.from({ length: 9 }, (_, c) => <button key={c} className="recall-cell" data-lit={lit === c || undefined} data-bad={bad === c || undefined} aria-label={`Square ${c + 1}`} disabled={phase !== 'you'} onClick={() => tap(c)} data-testid={`cell-${c}`} />)}
      </div>
      <span className="small" aria-live="polite">{msg}</span>
      {(phase === 'idle' || phase === 'over') && <button className="btn btn-primary btn-sm" onClick={start} data-testid="recall-go">{phase === 'over' ? 'Try again' : 'Start'}</button>}
      <Best n={best} label="in a row" fresh={fresh} />
    </div>
  );
}

// ── Focus: tap the INK colour, not the word. 30 seconds. ─────────────────────
function Focus() {
  const [card, setCard] = useState(() => stroopCard());
  const [left, setLeft] = useState(0);
  const [score, setScore] = useState(0);
  const [miss, setMiss] = useState(0);
  const [flash, setFlash] = useState<'ok' | 'no' | null>(null);
  const [best, setBest] = useState(() => getBest('focus'));
  const [fresh, setFresh] = useState(false);
  const [played, setPlayed] = useState(false);
  const scoreRef = useRef(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => {
      const l = left - 1; setLeft(l);
      if (l === 0) { buzz([10, 60, 10]); if (newBest('focus', scoreRef.current, best)) { setBest(scoreRef.current); setFresh(true); } }
    }, 1000);
    return () => clearTimeout(t);
  }, [left]);
  const start = () => { setScore(0); scoreRef.current = 0; setMiss(0); setFresh(false); setPlayed(true); setCard(stroopCard()); setLeft(30); };
  const answer = (ink: InkId) => {
    if (left <= 0) return;
    const ok = ink === card.ink;
    if (ok) { scoreRef.current += 1; setScore(scoreRef.current); buzz(6); } else { setMiss((m) => m + 1); buzz([20, 30, 20]); }
    setFlash(ok ? 'ok' : 'no'); setTimeout(() => setFlash(null), 180);
    let n = stroopCard(); while (n.word === card.word && n.ink === card.ink) n = stroopCard();
    setCard(n);
  };
  const word = INKS.find((x) => x.id === card.word)!, ink = INKS.find((x) => x.id === card.ink)!;
  const running = left > 0;
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12, width: '100%' }} data-testid="focus">
      {running ? <>
        <div className="row-between" style={{ width: '100%' }}><span className="tnum small">{left}s</span><b className="tnum">{score}</b></div>
        <div className="stroop-word" data-flash={flash || undefined} style={{ color: ink.hex }} data-ink={ink.id} data-testid="stroop-word">{word.label}</div>
        <span className="small muted">Tap the colour of the ink, not the word</span>
        <div className="stroop-opts">{INKS.map((x) => <button key={x.id} className="stroop-opt" style={{ ['--ink' as string]: x.hex }} onClick={() => answer(x.id)} data-testid={`ink-${x.id}`}>{x.id}</button>)}</div>
      </> : <>
        <p className="small" style={{ textAlign: 'center', margin: 0 }}>{played ? `${score} right, ${miss} wrong in 30 seconds.` : 'A word appears in a colour. Tap the INK colour and ignore what the word says. Harder than it sounds.'}</p>
        <button className="btn btn-primary btn-sm" onClick={start} data-testid="focus-go">{played ? 'Again' : 'Start 30 seconds'}</button>
        <Best n={best} label="right" fresh={fresh} />
      </>}
    </div>
  );
}

// ── Math: 30-second sprint, gets harder as you get them right. ───────────────
function MathSprint() {
  const [p, setP] = useState<Problem>(() => mathProblem(1));
  const [lv, setLv] = useState({ level: 1, streak: 0 });
  const [left, setLeft] = useState(0);
  const [score, setScore] = useState(0);
  const [played, setPlayed] = useState(false);
  const [wrong, setWrong] = useState<number | null>(null);
  const [best, setBest] = useState(() => getBest('math'));
  const [fresh, setFresh] = useState(false);
  const scoreRef = useRef(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => {
      const l = left - 1; setLeft(l);
      if (l === 0) { buzz([10, 60, 10]); if (newBest('math', scoreRef.current, best)) { setBest(scoreRef.current); setFresh(true); } }
    }, 1000);
    return () => clearTimeout(t);
  }, [left]);
  const start = () => { setScore(0); scoreRef.current = 0; setLv({ level: 1, streak: 0 }); setP(mathProblem(1)); setFresh(false); setPlayed(true); setLeft(30); };
  const answer = (v: number) => {
    if (left <= 0) return;
    const ok = v === p.answer;
    const n = nextLevel(lv.level, lv.streak, ok); setLv(n);
    if (ok) { scoreRef.current += 1; setScore(scoreRef.current); buzz(6); setP(mathProblem(n.level)); }
    else { buzz([20, 30, 20]); setWrong(v); setTimeout(() => { setWrong(null); setP(mathProblem(n.level)); }, 350); }
  };
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12, width: '100%' }} data-testid="math">
      {left > 0 ? <>
        <div className="row-between" style={{ width: '100%' }}><span className="tnum small">{left}s · level {lv.level}</span><b className="tnum">{score}</b></div>
        <div className="math-q tnum" data-testid="math-q">{p.text}</div>
        <div className="math-opts">{p.choices.map((c) => <button key={c} className="math-opt tnum" data-wrong={wrong === c || undefined} onClick={() => answer(c)} data-testid="math-opt">{c}</button>)}</div>
      </> : <>
        <p className="small" style={{ textAlign: 'center', margin: 0 }}>{played ? `${score} right in 30 seconds.` : 'Thirty seconds of mental math. Three right in a row and it gets harder.'}</p>
        <button className="btn btn-primary btn-sm" onClick={start} data-testid="math-go">{played ? 'Again' : 'Start 30 seconds'}</button>
        <Best n={best} label="right" fresh={fresh} />
      </>}
    </div>
  );
}

// ── Sequence: what comes next? Ten puzzles; it explains the rule after each. ─────
function Sequence() {
  const [lv, setLv] = useState({ level: 1, streak: 0 });
  const [p, setP] = useState<SeqProblem>(() => sequenceProblem(1));
  const [n, setN] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [best, setBest] = useState(() => getBest('sequence'));
  const [fresh, setFresh] = useState(false);
  const [on, setOn] = useState(false);
  const ROUND = 10;
  const start = () => { setLv({ level: 1, streak: 0 }); setP(sequenceProblem(1)); setN(0); setScore(0); setPicked(null); setFresh(false); setOn(true); };
  const answer = (v: number) => {
    if (picked !== null) return;
    const ok = v === p.answer; setPicked(v); buzz(ok ? 6 : [20, 30, 20]);
    if (ok) setScore((x) => x + 1);
    setLv(nextLevel(lv.level, lv.streak, ok));
  };
  const next = () => {
    const k = n + 1; setPicked(null);
    if (k >= ROUND) { setOn(false); if (newBest('sequence', score, best)) { setBest(score); setFresh(true); } return; }
    setN(k); setP(sequenceProblem(lv.level));
  };
  if (!on) return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }} data-testid="sequence">
      <p className="small" style={{ textAlign: 'center', margin: 0 }}>{n ? `${score} of ${ROUND} right.` : 'Find the rule, pick the next number. No timer: think it through. It explains each one.'}</p>
      <button className="btn btn-primary btn-sm" onClick={start} data-testid="seq-go">{n ? 'Again' : 'Start'}</button>
      <Best n={best} label={`of ${ROUND}`} fresh={fresh} />
    </div>
  );
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12, width: '100%' }} data-testid="sequence">
      <div className="row-between" style={{ width: '100%' }}><span className="tnum small">{n + 1} of {ROUND} · level {lv.level}</span><b className="tnum">{score}</b></div>
      <div className="seq-terms tnum" data-testid="seq-terms">{p.terms.map((t, i) => <span key={i}>{t}</span>)}<span className="seq-q">?</span></div>
      <div className="math-opts">{p.choices.map((c) => <button key={c} className="math-opt tnum" data-right={(picked !== null && c === p.answer) || undefined} data-wrong={(picked === c && c !== p.answer) || undefined} onClick={() => answer(c)} data-testid="seq-opt">{c}</button>)}</div>
      {picked !== null && <><p className="small" style={{ margin: 0, textAlign: 'center' }} aria-live="polite"><b>{picked === p.answer ? 'Yes.' : `It’s ${p.answer}.`}</b> {p.rule}</p><button className="btn btn-outline btn-sm" onClick={next} data-testid="seq-next">{n + 1 >= ROUND ? 'Finish' : 'Next'}</button></>}
    </div>
  );
}

// ── 2-Back: tap when the letter matches the one N steps back. Adapts 1–4 back. ─
const NB_KEY = 'px:nback-n', NB_LEN = 20, NB_SHOW = 1500, NB_GAP = 600;
function NBack() {
  const [n, setN] = useState(() => { try { return Math.min(4, Math.max(1, Number(localStorage.getItem(NB_KEY)) || 2)); } catch { return 2; } });
  const [stream, setStream] = useState<string[]>([]);
  const [i, setI] = useState(-1);
  const [visible, setVisible] = useState(false);
  const [pressed, setPressed] = useState<Set<number>>(new Set());
  const [flash, setFlash] = useState<'ok' | 'no' | null>(null);
  const [result, setResult] = useState<{ acc: number; hits: number; misses: number; fa: number; from: number; to: number } | null>(null);
  const [best, setBest] = useState(() => getBest('nback'));
  const [fresh, setFresh] = useState(false);
  const pressedRef = useRef(pressed); pressedRef.current = pressed;
  useEffect(() => {
    if (i < 0 || !stream.length) return;
    if (i >= stream.length) {
      const sc = nbackScore(stream, n, pressedRef.current), to = nextN(n, sc.accuracy);
      setResult({ acc: Math.round(sc.accuracy * 100), hits: sc.hits, misses: sc.misses, fa: sc.falseAlarms, from: n, to });
      if (sc.accuracy >= 0.85 && saveBest('nback', n)) { setBest(n); setFresh(true); }
      setN(to); try { localStorage.setItem(NB_KEY, String(to)); } catch { /* ignore */ }
      setI(-1); buzz([10, 60, 10]); return;
    }
    setVisible(true);
    const a = setTimeout(() => setVisible(false), NB_SHOW), b = setTimeout(() => setI((x) => x + 1), NB_SHOW + NB_GAP);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [i, stream, n]);
  const start = () => { setStream(nbackStream(NB_LEN, n)); setPressed(new Set()); setResult(null); setFresh(false); setI(0); };
  const press = () => {
    if (i < 0 || i >= stream.length || pressed.has(i)) return;
    const ok = isTarget(stream, i, n); setPressed(new Set(pressed).add(i));
    setFlash(ok ? 'ok' : 'no'); buzz(ok ? 6 : [20, 30, 20]); setTimeout(() => setFlash(null), 250);
  };
  const running = i >= 0;
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12, width: '100%' }} data-testid="nback">
      {running ? <>
        <div className="row-between" style={{ width: '100%' }}><span className="tnum small">{Math.min(i + 1, NB_LEN)} / {NB_LEN}</span><span className="small">{n}-back</span></div>
        <div className="nback-card" data-flash={flash || undefined} aria-live="off" data-testid="nback-letter">{visible ? stream[i] : ''}</div>
        <button className="btn btn-primary btn-block nback-btn" onClick={press} data-testid="nback-match">Match ({n} back)</button>
        <span className="small muted">Tap only when this letter is the same as the one {n === 1 ? 'just before' : `${n} letters ago`}.</span>
      </> : <>
        <p className="small" style={{ textAlign: 'center', margin: 0 }}>{result ? <><b>{result.acc}% right</b> at {result.from}-back: {result.hits} matches caught, {result.misses} missed, {result.fa} false taps. {result.to > result.from ? `Next round: ${result.to}-back.` : result.to < result.from ? `Next round eases to ${result.to}-back.` : 'Same level next round.'}</> : <>Letters flash one at a time. Tap <b>Match</b> when a letter is the same as the one <b>{n === 1 ? 'right before it' : `${n} steps back`}</b>. Hard at first; that’s the point. About 45 seconds.</>}</p>
        <button className="btn btn-primary btn-sm" onClick={start} data-testid="nback-go">{result ? 'Again' : `Start ${n}-back`}</button>
        <Best n={best} label="back cleared (85%+)" fresh={fresh} />
      </>}
    </div>
  );
}

// ── Mirror: flip or turn the pattern in your head, then build it. ──────────────
function Mirror() {
  const [level, setLevel] = useState(1);
  const [pz, setPz] = useState(() => mirrorPuzzle(1));
  const [mine, setMine] = useState<number[]>([]);
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [on, setOn] = useState(false);
  const [played, setPlayed] = useState(false);
  const [best, setBest] = useState(() => getBest('mirror'));
  const [fresh, setFresh] = useState(false);
  const start = () => { setLevel(1); setPz(mirrorPuzzle(1)); setMine([]); setLives(3); setScore(0); setReveal(false); setFresh(false); setPlayed(true); setOn(true); };
  const tap = (c: number) => { if (reveal) return; buzz(5); setMine(mine.includes(c) ? mine.filter((x) => x !== c) : [...mine, c]); };
  const check = () => {
    if (sameCells(mine, pz.answer)) { buzz(8); const l = level + 1; setScore(score + 1); setLevel(l); setPz(mirrorPuzzle(l)); setMine([]); return; }
    buzz([30, 40, 30]); setReveal(true);
    setTimeout(() => {
      setReveal(false); const left = lives - 1; setLives(left);
      if (left <= 0) { setOn(false); if (newBest('mirror', score, best)) { setBest(score); setFresh(true); } return; }
      const l = Math.max(1, level - 1); setLevel(l); setPz(mirrorPuzzle(l)); setMine([]);
    }, 1400);
  };
  if (!on) return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }} data-testid="mirror">
      <p className="small" style={{ textAlign: 'center', margin: 0 }}>{played ? `You solved ${score}.` : 'See a pattern, then build its mirror image (or later, the pattern turned 90°) on the empty grid. You have 3 lives.'}</p>
      <button className="btn btn-primary btn-sm" onClick={start} data-testid="mirror-go">{played ? 'Again' : 'Start'}</button>
      <Best n={best} label="solved" fresh={fresh} />
    </div>
  );
  const grid = (cells: number[], interactive: boolean, testid: string) => (
    <div className="mirror-grid" data-testid={testid}>
      {Array.from({ length: 16 }, (_, c) => {
        const on2 = cells.includes(c), ans = reveal && interactive && pz.answer.includes(c);
        return interactive ? <button key={c} className="mirror-cell" data-on={on2 || undefined} data-ans={ans || undefined} aria-label={`Square ${c + 1}${on2 ? ', filled' : ''}`} aria-pressed={on2} onClick={() => tap(c)} data-testid="mirror-cell" />
          : <span key={c} className="mirror-cell" data-on={on2 || undefined} />;
      })}
    </div>
  );
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 10, width: '100%' }}>
      <div className="row-between" style={{ width: '100%' }}><span className="small">{'●'.repeat(lives)}{'○'.repeat(3 - lives)}</span><b className="tnum">{score}</b></div>
      <b className="small">{pz.t === 'flip' ? 'Mirror it left ↔ right' : 'Turn it 90° clockwise ↻'}</b>
      <div className="mirror-pair">{grid(pz.cells, false, 'mirror-src')}<span aria-hidden className="muted">→</span>{grid(mine, true, 'mirror-dst')}</div>
      <button className="btn btn-primary btn-sm" disabled={!mine.length || reveal} onClick={check} data-testid="mirror-check">{reveal ? 'Here’s the answer' : 'Check'}</button>
    </div>
  );
}

// ── Unscramble: tap the letters in order. 60 seconds; longer words as you go. ───
function Unscramble() {
  const [left, setLeft] = useState(0);
  const [word, setWord] = useState('');
  const [tiles, setTiles] = useState<string[]>([]);
  const [used, setUsed] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [hint, setHint] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [played, setPlayed] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const [best, setBest] = useState(() => getBest('unscramble'));
  const [fresh, setFresh] = useState(false);
  const scoreRef = useRef(0);
  const level = score < 3 ? 1 : score < 7 ? 2 : 3;
  const deal = (lv: number, rec: string[]) => { const w = pickWord(lv, rec); setWord(w); setTiles(scramble(w)); setUsed([]); setHint(false); setRecent([...rec, w].slice(-8)); };
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => { const l = left - 1; setLeft(l); if (l === 0) { buzz([10, 60, 10]); setLast(word); if (newBest('unscramble', scoreRef.current, best)) { setBest(scoreRef.current); setFresh(true); } } }, 1000);
    return () => clearTimeout(t);
  }, [left, word]);
  useEffect(() => { if (left <= 0 || !word) return; const t = setTimeout(() => setHint(true), 8000); return () => clearTimeout(t); }, [word, left]);
  const start = () => { scoreRef.current = 0; setScore(0); setPlayed(true); setFresh(false); setLast(null); deal(1, []); setLeft(60); };
  const tap = (k: number) => {
    if (used.includes(k)) return;
    const u = [...used, k]; setUsed(u); buzz(4);
    if (u.length === word.length) {
      const guess = u.map((x) => tiles[x]).join('');
      if (guess === word) { scoreRef.current += 1; setScore(scoreRef.current); buzz(10); const s2 = scoreRef.current; deal(s2 < 3 ? 1 : s2 < 7 ? 2 : 3, recent); }
      else { setWrong(true); buzz([20, 30, 20]); setTimeout(() => { setWrong(false); setUsed([]); }, 450); }
    }
  };
  if (left <= 0) return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }} data-testid="unscramble">
      <p className="small" style={{ textAlign: 'center', margin: 0 }}>{played ? <>{score} words in 60 seconds.{last ? <> The last one was <b>{last}</b>.</> : null}</> : 'Fitness and mindset words, scrambled. Tap the letters in the right order. They get longer as you go.'}</p>
      <button className="btn btn-primary btn-sm" onClick={start} data-testid="unscramble-go">{played ? 'Again' : 'Start 60 seconds'}</button>
      <Best n={best} label="words" fresh={fresh} />
    </div>
  );
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12, width: '100%' }} data-testid="unscramble">
      <div className="row-between" style={{ width: '100%' }}><span className="tnum small">{left}s · level {level}</span><b className="tnum">{score}</b></div>
      <div className="word-slots" data-wrong={wrong || undefined} data-testid="word-built">
        {word.split('').map((_, k) => <button key={k} className="word-slot" onClick={() => k < used.length && setUsed(used.slice(0, k))} aria-label={used[k] !== undefined ? `Remove ${tiles[used[k]]}` : 'Empty'}>{used[k] !== undefined ? tiles[used[k]] : k === 0 && hint ? <span className="muted">{word[0]}</span> : ''}</button>)}
      </div>
      <div className="word-tiles">{tiles.map((t, k) => <button key={k} className="word-tile" disabled={used.includes(k)} onClick={() => tap(k)} data-testid="word-tile">{t}</button>)}</div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => setUsed([])}>Clear</button>
        <button className="btn btn-ghost btn-sm" onClick={() => { setLast(word); deal(level, recent); }} data-testid="word-skip">Skip</button>
      </div>
      {last && <span className="small muted">Skipped: {last}</span>}
    </div>
  );
}

// ── Breathe: 4 in · 4 hold · 6 out, four rounds (~1 minute) ───────────────
const PHASES = [{ id: 'in', label: 'Breathe in', s: 4 }, { id: 'hold', label: 'Hold', s: 4 }, { id: 'out', label: 'Breathe out', s: 6 }] as const;
function Breathe() {
  const [on, setOn] = useState(false);
  const [ph, setPh] = useState(0);
  const [round, setRound] = useState(0);
  const [left, setLeft] = useState<number>(PHASES[0].s);
  useEffect(() => {
    if (!on) return;
    let p = 0, r = 0, l: number = PHASES[0].s;
    setPh(0); setRound(0); setLeft(l); buzz(12);
    const id = setInterval(() => {
      l -= 1;
      if (l <= 0) {
        p = (p + 1) % PHASES.length;
        if (p === 0) r += 1;
        if (r >= 4) { setOn(false); buzz([10, 60, 10]); return; }
        l = PHASES[p].s; setPh(p); setRound(r); buzz(p === 2 ? [6, 40, 6] : 12);
      }
      setLeft(l);
    }, 1000);
    return () => clearInterval(id);
  }, [on]);
  const phase = PHASES[ph];
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 12 }}>
      <button className="orb" data-phase={on ? phase.id : 'idle'} style={{ ['--orb-ms' as string]: `${on ? phase.s * 1000 : 600}ms` }} onClick={() => setOn((x) => !x)} aria-pressed={on} data-testid="orb">
        <span>{on ? <>{phase.label}<br /><span className="tnum" style={{ fontSize: 28 }}>{left}</span></> : 'Tap to start'}</span>
      </button>
      <span className="small muted" aria-live="polite">{on ? `Round ${round + 1} of 4 · tap to stop` : 'One minute to reset before you train.'}</span>
    </div>
  );
}

/** Rest timer: one quick question at a time between sets, rotating math, patterns and words. */
export function RestBrain() {
  const [k, setK] = useState(() => Math.floor(Math.random() * 3));
  const [lv, setLv] = useState({ level: 2, streak: 0 });
  const [it, setIt] = useState<RestItem>(() => restItem(k, 2));
  const [res, setRes] = useState<'ok' | 'no' | null>(null);
  const answer = (v: number | string) => {
    if (res) return;
    const ok = v === it.answer; buzz(ok ? 6 : [20, 30, 20]); setRes(ok ? 'ok' : 'no');
    const n = nextLevel(lv.level, lv.streak, ok); setLv(n);
    setTimeout(() => { setRes(null); const nk = k + 1; setK(nk); setIt(restItem(nk, n.level)); }, ok ? 450 : 1600);
  };
  const label = it.kind === 'math' ? 'Quick math' : it.kind === 'seq' ? 'What comes next?' : 'Unscramble';
  return (
    <div className="rest-brain" data-testid="rest-brain" data-kind={it.kind}>
      <span className="small muted">Between sets · {label}</span>
      <b className="tnum rest-q">{it.text}</b>
      {res === 'no' && <span className="small">Answer: <b>{String(it.answer)}</b>{it.kind === 'seq' ? ` · ${it.rule}` : ''}</span>}
      <div className="rest-brain-opts">{(it.choices as (number | string)[]).map((c) => <button key={String(c)} className={`math-opt tnum${it.kind === 'word' ? ' word-opt' : ''}`} data-wrong={(res === 'no' && c !== it.answer) || undefined} data-right={(res && c === it.answer) || undefined} onClick={() => answer(c)}>{c}</button>)}</div>
    </div>
  );
}
