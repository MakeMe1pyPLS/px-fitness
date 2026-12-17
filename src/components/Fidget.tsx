// Focus & reset: short games that make your brain actually work, plus a breathing reset.
// Recall (memory pattern), Focus (colour/word test), Math (30-second sprint), Breathe.
// Each is about a minute; personal bests are kept on this device.

import React, { useEffect, useRef, useState } from 'react';
import { SlidingPicker } from './motion';
import { buzz } from '../lib/fx';
import { INKS, checkTap, extendPattern, flashMs, getBest, mathProblem, nextLevel, saveBest, stroopCard, type InkId, type Problem } from '../lib/brain';

type Mode = 'recall' | 'focus' | 'math' | 'breathe';
const KEY = 'px:fidget';
const MODES: Mode[] = ['recall', 'focus', 'math', 'breathe'];

export function FidgetPad({ onStart }: { onStart?: () => void }) {
  const [mode, setMode] = useState<Mode>(() => { try { const m = localStorage.getItem(KEY) as Mode; return MODES.includes(m) ? m : 'recall'; } catch { return 'recall'; } });
  const pick = (m: string) => { setMode(m as Mode); try { localStorage.setItem(KEY, m); } catch { /* ignore */ } };
  return (
    <section className="fid focus-keep" aria-labelledby="fid-h" data-testid="fidget">
      <div>
        <h2 id="fid-h" className="eyebrow">Focus & reset</h2>
        <p className="small muted">A one-minute brain warm-up before you train: memory, focus, quick math, or just breathe.</p>
      </div>
      <SlidingPicker label="Brain game" value={mode} onChange={pick} testPrefix="fid" options={[{ id: 'recall', label: 'Recall' }, { id: 'focus', label: 'Focus' }, { id: 'math', label: 'Math' }, { id: 'breathe', label: 'Breathe' }]} />
      <div className="fid-stage">
        {mode === 'recall' && <Recall />}
        {mode === 'focus' && <Focus />}
        {mode === 'math' && <MathSprint />}
        {mode === 'breathe' && <Breathe />}
      </div>
      {onStart && <button className="btn btn-outline btn-block" onClick={onStart} data-testid="fid-start">Ready. Just 5 minutes →</button>}
    </section>
  );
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
      const score = seq.length - 1; if (saveBest('recall', score)) { setBest(score); setFresh(true); }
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
      if (l === 0) { buzz([10, 60, 10]); if (saveBest('focus', scoreRef.current)) { setBest(scoreRef.current); setFresh(true); } }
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
      if (l === 0) { buzz([10, 60, 10]); if (saveBest('math', scoreRef.current)) { setBest(scoreRef.current); setFresh(true); } }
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

/** Rest timer: one quick math question at a time to keep your head in it between sets. */
export function RestBrain() {
  const [lv, setLv] = useState({ level: 2, streak: 0 });
  const [p, setP] = useState<Problem>(() => mathProblem(2));
  const [res, setRes] = useState<'ok' | 'no' | null>(null);
  const answer = (v: number) => {
    if (res) return;
    const ok = v === p.answer; buzz(ok ? 6 : [20, 30, 20]); setRes(ok ? 'ok' : 'no');
    const n = nextLevel(lv.level, lv.streak, ok); setLv(n);
    setTimeout(() => { setRes(null); setP(mathProblem(n.level)); }, ok ? 300 : 900);
  };
  return (
    <div className="rest-brain" data-testid="rest-brain">
      <span className="small muted">Between sets: <b className="tnum" style={{ color: 'var(--ink)' }}>{p.text}</b>{res === 'no' && <> = <b className="tnum">{p.answer}</b></>}</span>
      <div className="rest-brain-opts">{p.choices.map((c) => <button key={c} className="math-opt tnum" data-wrong={(res === 'no' && c !== p.answer) || undefined} data-right={(res && c === p.answer) || undefined} onClick={() => answer(c)}>{c}</button>)}</div>
    </div>
  );
}
