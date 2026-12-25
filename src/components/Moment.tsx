// Full-screen celebration "moments", each played as a PX Frames timeline:
// workout done, streak milestone, session booked, new personal best, PX Plus welcome.
// Trigger from anywhere with celebrate({...}). Tap to dismiss; auto-closes.
// Reduced motion: no movement or confetti, just the end state for a moment.
import React, { useEffect, useRef, useState } from 'react';
import { EASE, K, play, reducedMotion, type Tween } from '../lib/frames';
import { buzz, burst } from '../lib/fx';

export type MomentKind = 'workout' | 'streak' | 'booked' | 'best' | 'plus';
export interface MomentData { kind: MomentKind; big?: string; unit?: string; title: string; sub?: string; month?: string; day?: string }

export function celebrate(m: MomentData) { window.dispatchEvent(new CustomEvent<MomentData>('px:moment', { detail: m })); }

const TIMELINE: Record<MomentKind, Tween[]> = {
  workout: [
    { target: '.mo-scrim', frames: K.fade, dur: 0.25, at: 0 },
    { target: '.mo-ring circle.prog', frames: [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], dur: 0.7, at: 0.1, ease: EASE.inOut },
    { target: '.mo-check', frames: K.pop, dur: 0.45, at: '-=0.15', ease: EASE.back },
    { target: '.mo-big', frames: K.slam, dur: 0.45, at: '+=0.05', ease: EASE.out },
    { target: '.mo-title', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-sub', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-shine', frames: K.sweep, dur: 0.8, at: '<', ease: EASE.inOut },
  ],
  streak: [
    { target: '.mo-scrim', frames: K.fade, dur: 0.25, at: 0 },
    { target: '.mo-flame', frames: [{ opacity: 0, transform: 'translateY(30px) scale(.5)' }, { opacity: 1, transform: 'translateY(-6px) scale(1.08)' }, { opacity: 1, transform: 'none' }], dur: 0.6, at: 0.1, ease: EASE.out },
    { target: '.mo-big', frames: K.slam, dur: 0.5, at: '-=0.2' },
    { target: '.mo-title', frames: K.rise, dur: 0.45, at: '<+=0.15' },
    { target: '.mo-sub', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-shine', frames: K.sweep, dur: 0.8, at: '<', ease: EASE.inOut },
  ],
  booked: [
    { target: '.mo-scrim', frames: K.fade, dur: 0.25, at: 0 },
    { target: '.mo-cal', frames: [{ opacity: 0, transform: 'perspective(600px) rotateX(-80deg) translateY(-30px)' }, { opacity: 1, transform: 'none' }], dur: 0.6, at: 0.1, ease: EASE.back },
    { target: '.mo-cal-day', frames: K.slam, dur: 0.4, at: '-=0.15' },
    { target: '.mo-title', frames: K.rise, dur: 0.45, at: '+=0.05' },
    { target: '.mo-sub', frames: K.rise, dur: 0.45, at: '<+=0.1' },
  ],
  best: [
    { target: '.mo-scrim', frames: K.fade, dur: 0.25, at: 0 },
    { target: '.mo-medal', frames: [{ opacity: 0, transform: 'rotate(-160deg) scale(.3)' }, { opacity: 1, transform: 'none' }], dur: 0.6, at: 0.1, ease: EASE.back },
    { target: '.mo-big', frames: K.slam, dur: 0.45, at: '-=0.15' },
    { target: '.mo-title', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-sub', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-shine', frames: K.sweep, dur: 0.8, at: '<', ease: EASE.inOut },
  ],
  plus: [
    { target: '.mo-scrim', frames: K.fade, dur: 0.25, at: 0 },
    { target: '.mo-plus', frames: K.slam, dur: 0.55, at: 0.1 },
    { target: '.mo-title', frames: K.rise, dur: 0.45, at: '-=0.1' },
    { target: '.mo-sub', frames: K.rise, dur: 0.45, at: '<+=0.1' },
    { target: '.mo-shine', frames: K.sweep, dur: 0.9, at: '<', ease: EASE.inOut },
  ],
};

function Art({ m }: { m: MomentData }) {
  if (m.kind === 'workout') return (
    <div className="mo-art">
      <svg className="mo-ring" viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="52" className="track" /><circle cx="60" cy="60" r="52" className="prog" pathLength={1} /></svg>
      <svg className="mo-check" viewBox="0 0 24 24" aria-hidden><path d="M5 12.5l4.2 4.2L19 7" /></svg>
    </div>
  );
  if (m.kind === 'streak') return <div className="mo-art"><svg className="mo-flame" viewBox="0 0 24 24" aria-hidden><path d="M12 2c1 3.5 4.5 5.5 4.5 10a4.5 4.5 0 01-9 0c0-2 .8-3.3 2-4.5.2 1.6 1 2.6 2 3 0-3 .3-5.6.5-8.5z" /></svg></div>;
  if (m.kind === 'booked') return <div className="mo-art"><div className="mo-cal" aria-hidden><span className="mo-cal-mon">{m.month}</span><b className="mo-cal-day">{m.day}</b></div></div>;
  if (m.kind === 'best') return <div className="mo-art"><svg className="mo-medal" viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="14" r="6.5" /><path d="M8.5 2h3l1.5 5M15.5 2h-3" /><path d="M12 11l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z" className="star" /></svg></div>;
  return <div className="mo-art"><b className="mo-plus">PX+</b></div>;
}

export function MomentHost() {
  const [m, setM] = useState<MomentData | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const on = (e: Event) => setM((e as CustomEvent<MomentData>).detail);
    window.addEventListener('px:moment', on);
    return () => window.removeEventListener('px:moment', on);
  }, []);
  useEffect(() => {
    if (!m || !root.current) return;
    const pb = play(root.current, TIMELINE[m.kind]);
    buzz(m.kind === 'booked' ? [12, 40, 12] : [10, 30, 10, 30, 40]);
    const fire = window.setTimeout(() => {
      if (reducedMotion()) return;
      const r = root.current?.querySelector('.mo-art')?.getBoundingClientRect();
      if (r) { burst(r.left + r.width / 2, r.top + r.height / 2, 22); setTimeout(() => burst(r.left + r.width / 2, r.top + r.height / 3, 14, ['#ffffff', '#ff5a1f', '#ffd23f']), 160); }
    }, Math.min(900, pb.duration * 450));
    timer.current = window.setTimeout(close, 2900);
    return () => { pb.cancel(); clearTimeout(fire); clearTimeout(timer.current); };
  }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    const el = root.current; clearTimeout(timer.current);
    if (!el || reducedMotion()) { setM(null); return; }
    el.animate(K.fadeOut, { duration: 220, fill: 'forwards' }).finished.then(() => setM(null)).catch(() => setM(null));
  };
  if (!m) return null;
  return (
    <div ref={root} className={`moment mo-${m.kind}`} role="status" aria-live="polite" onClick={close} data-testid="moment">
      <div className="mo-scrim" />
      <div className="mo-stage">
        <Art m={m} />
        {m.big && <div className="mo-big tnum">{m.big}{m.unit && <span>{m.unit}</span>}<i className="mo-shine" aria-hidden /></div>}
        <h2 className="mo-title">{m.title}</h2>
        {m.sub && <p className="mo-sub">{m.sub}</p>}
        <span className="mo-tap">Tap to continue</span>
      </div>
    </div>
  );
}
