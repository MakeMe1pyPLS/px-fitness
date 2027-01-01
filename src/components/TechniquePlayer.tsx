// Technique player for fight lessons: a cinematic stage (dark studio, glowing grid floor,
// PX logo on the back wall, move name in big type), in PX's own black/white style.
//  • With the coach's .mp4: slow-mo (½×, ¼×), loop, mirror for southpaws, captions per step.
//  • With a YouTube/TikTok/Reel link: plays inside the stage.
//  • Before his clips exist: an animated breakdown of the steps on the same stage.
import React, { useEffect, useRef, useState } from 'react';
import { videoFor } from '../lib/video';
import { SPEEDS, favourites, speedLabel, stepAt, toggleFavourite } from '../lib/technique';
import { EASE, K, play } from '../lib/frames';
import { buzz } from '../lib/fx';
import { FightDiagram } from './FightArt';
import type { Lesson } from '../lib/fightLessons';

// Perspective studio floor: lines converge on a vanishing point under the back wall.
const H0 = 185, W0 = 400, BOT = 520;
const FLOOR_V = Array.from({ length: 19 }, (_, i) => i - 9).map((i) => `M${W0 / 2 + i * 14} ${H0}L${W0 / 2 + i * 150} ${BOT}`).join('');
const FLOOR_H = Array.from({ length: 10 }, (_, k) => H0 + (BOT - H0) * ((k + 1) / 10) ** 1.9).map((y) => `M-400 ${y.toFixed(1)}L800 ${y.toFixed(1)}`).join('');
function Floor() {
  return (
    <svg className="ts-floor" viewBox={`0 0 ${W0} 500`} preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="tsfade" x1="0" y1={H0} x2="0" y2="500" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".25" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="1" /></linearGradient>
        <mask id="tsmask"><rect x="-400" y="0" width="1200" height="520" fill="url(#tsfade)" /></mask>
        <filter id="tsglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <g mask="url(#tsmask)" filter="url(#tsglow)" stroke="#e6eeff" strokeWidth="1.6" fill="none"><path d={FLOOR_V} /><path className="ts-floor-h" d={FLOOR_H} /></g>
    </svg>
  );
}

const short = (s: string) => (s.length > 90 ? s.slice(0, 88).replace(/\s+\S*$/, '') + '…' : s);

export function TechniquePlayer({ lesson: l, southpaw = false }: { lesson: Lesson; southpaw?: boolean }) {
  const found = videoFor(l.id);
  const v = found?.video;
  const [fav, setFav] = useState(() => favourites().includes(l.id));
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [loop, setLoop] = useState(true);
  const [mirror, setMirror] = useState(southpaw);
  const vid = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLDivElement>(null);
  const n = l.steps.length;
  const starts = found?.steps;

  // Intro: title slams in, grid glows (PX Frames timeline).
  useEffect(() => {
    if (!stage.current) return;
    const pb = play(stage.current, [
      { target: '.ts-wall', frames: K.fade, dur: 0.5, at: 0 },
      { target: '.ts-title', frames: K.slam, dur: 0.5, at: 0.15 },
      { target: '.ts-chip', frames: K.rise, dur: 0.4, at: '-=0.2' },
    ]);
    return () => pb.cancel();
  }, [l.id]);

  // Breakdown mode auto-advances through the steps like a reel.
  const breakdown = !v;
  useEffect(() => {
    if (!breakdown || !playing) return;
    const t = setTimeout(() => setStep((k) => (k + 1 < n ? k + 1 : loop ? 0 : k)), 3400);
    if (step === n - 1 && !loop) setPlaying(false);
    return () => clearTimeout(t);
  }, [breakdown, playing, step, n, loop]);
  // Caption animation whenever the step changes.
  useEffect(() => { if (cap.current) play(cap.current, [{ target: '.ts-cap-in', frames: K.rise, dur: 0.35, at: 0, ease: EASE.out }]); }, [step]);

  useEffect(() => { if (vid.current) vid.current.playbackRate = speed; }, [speed]);
  const onTime = () => { const t = vid.current?.currentTime ?? 0; if (starts?.length) setStep(Math.min(n - 1, stepAt(t, starts))); };
  const jump = (k: number) => {
    setStep(k); buzz(4);
    if (vid.current && starts?.[k] != null) { vid.current.currentTime = starts[k]; void vid.current.play(); setPlaying(true); }
  };
  const toggle = () => {
    if (v?.kind === 'file' && vid.current) { if (vid.current.paused) { void vid.current.play(); setPlaying(true); } else { vid.current.pause(); setPlaying(false); } return; }
    setPlaying((p) => !p);
  };
  const isFile = v?.kind === 'file';
  const showCaption = breakdown || (isFile && !!starts?.length);

  return (
    <div className="tplayer" data-testid="technique-player" data-mode={breakdown ? 'breakdown' : v!.kind}>
      <div ref={stage} className={`tstage${v?.vertical ? ' vertical' : ''}`}>
        <Floor />
        <div className="ts-wall" aria-hidden><img src="/px-logo-white.png" alt="" /><span>PX FITNESS</span></div>
        <button className={`ts-fav${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Remove from favourite moves' : 'Add to favourite moves'} onClick={() => { setFav(toggleFavourite(l.id)); buzz(8); }} data-testid="tech-fav">
          <svg viewBox="0 0 24 24" aria-hidden><path d="M12 20.5s-7.5-4.6-9.4-9.2C1.2 7.9 3.4 4.5 6.9 4.5c2 0 3.5 1.1 5.1 3 1.6-1.9 3.1-3 5.1-3 3.5 0 5.7 3.4 4.3 6.8-1.9 4.6-9.4 9.2-9.4 9.2z" /></svg>
        </button>

        <div className="ts-media">
          {isFile && <video ref={vid} src={v!.embed} playsInline muted loop={loop} preload="metadata" onTimeUpdate={onTime} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            style={{ transform: mirror ? 'scaleX(-1)' : undefined }} aria-label={`${l.title} demo`} />}
          {v && !isFile && (playing
            ? <iframe src={v.embed + (v.kind === 'youtube' ? '&autoplay=1' : '')} title={`${l.title} demo`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
            : <button className="ts-poster" onClick={() => setPlaying(true)} style={v.poster ? { backgroundImage: `url(${v.poster})` } : undefined} aria-label={`Play ${l.title} demo`}><span className="ts-playbig" aria-hidden>▶</span></button>)}
          {breakdown && (
            <div className="ts-figure" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
              {l.diagram !== 'none' ? <FightDiagram kind={l.diagram} /> : <div className="ts-num tnum" aria-hidden>{step + 1}</div>}
            </div>
          )}
        </div>

        <div className="ts-lower">
          <span className="ts-chip">{l.unit} · {n} key steps</span>
          <b className="ts-title">{l.title.toUpperCase()}</b>
          {showCaption && <div ref={cap} className="ts-cap" aria-live="polite"><span className="ts-cap-in"><b>{step + 1}</b> {short(l.steps[step])}</span></div>}
        </div>
      </div>

      <div className="tcontrols">
        {(isFile || breakdown) && <button className="tc-btn tc-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} data-testid="tech-play">{playing ? '❚❚' : '▶'}</button>}
        {isFile && SPEEDS.map((s) => <button key={s} className="tc-btn" aria-pressed={speed === s} onClick={() => setSpeed(s)} data-testid={`tech-speed-${s}`}>{speedLabel(s)}</button>)}
        {(isFile || breakdown) && <button className="tc-btn" aria-pressed={loop} onClick={() => setLoop(!loop)} data-testid="tech-loop">Loop</button>}
        {(isFile || breakdown) && <button className="tc-btn" aria-pressed={mirror} onClick={() => setMirror(!mirror)} data-testid="tech-mirror" title="Flip for southpaw (right foot forward)">Mirror</button>}
      </div>
      {(breakdown || starts?.length) ? (
        <div className="tsteps" role="tablist" aria-label="Steps">
          {l.steps.map((s, k) => <button key={k} role="tab" aria-selected={k === step} className="tstep" onClick={() => jump(k)} title={s} data-testid="tech-step"><b>{k + 1}</b></button>)}
        </div>
      ) : null}
      {breakdown && <p className="small muted" style={{ margin: 0 }}>Step-by-step breakdown. The filmed demo from PX Fitness goes here when it’s ready.</p>}
      {v && !isFile && <p className="small muted" style={{ margin: 0 }}>Slow-mo and mirror work on uploaded clips.</p>}
    </div>
  );
}
