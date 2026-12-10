// Idle screensaver: after a few minutes without touching the app, PX Fitness's logo
// bounces around a black screen (the classic DVD-style screensaver). Tap, click, move
// the mouse or press a key to come back. Never shows mid-workout or in Kids Zone.
import React, { useEffect, useRef, useState } from 'react';
import { useData } from './core';
import { bouncer, drawBouncer, preloadLogo, stepBouncer } from '../lib/logo';
import { prefersReduced } from '../lib/motion';
import { useDevice } from '../lib/useDevice';

const KEY = 'px:saver';
export type SaverMinutes = 0 | 1 | 2 | 5;
export function saverMinutes(): SaverMinutes { try { const v = Number(localStorage.getItem(KEY) ?? 2); return ([0, 1, 2, 5].includes(v) ? v : 2) as SaverMinutes; } catch { return 2; } }
export function setSaverMinutes(m: SaverMinutes) { try { localStorage.setItem(KEY, String(m)); } catch { /* ignore */ } window.dispatchEvent(new Event('px:saver')); }
/** Show it right now (the Preview button in Look & feel). */
export const previewScreensaver = () => window.dispatchEvent(new Event('px:saver-now'));

export function IdleScreensaver() {
  const data = useData();
  const device = useDevice();
  const [mins, setMins] = useState<SaverMinutes>(saverMinutes);
  const [on, setOn] = useState(false);
  const busy = data.sessions.some((s) => s.status === 'in_progress');

  useEffect(() => { preloadLogo(); const f = () => setMins(saverMinutes()); window.addEventListener('px:saver', f); return () => window.removeEventListener('px:saver', f); }, []);
  useEffect(() => { const f = () => setOn(true); window.addEventListener('px:saver-now', f); return () => window.removeEventListener('px:saver-now', f); }, []);

  // Idle timer: any input resets it.
  useEffect(() => {
    if (!mins || busy || on) return;
    let t = 0, lx = -1, ly = -1;
    const arm = () => { clearTimeout(t); t = window.setTimeout(() => { if (!document.querySelector('[data-testid="kids-zone"]') && !document.hidden) setOn(true); else arm(); }, mins * 60_000); };
    const move = (e: PointerEvent) => { if (Math.abs(e.clientX - lx) + Math.abs(e.clientY - ly) > 6) { lx = e.clientX; ly = e.clientY; arm(); } };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    evs.forEach((ev) => window.addEventListener(ev, arm, { passive: true, capture: true }));
    window.addEventListener('pointermove', move, { passive: true });
    arm();
    return () => { clearTimeout(t); evs.forEach((ev) => window.removeEventListener(ev, arm, { capture: true })); window.removeEventListener('pointermove', move); };
  }, [mins, busy, on]);

  if (!on) return null;
  return <Saver onDone={() => setOn(false)} desktop={device === 'desktop'} />;
}

function Saver({ onDone, desktop }: { onDone: () => void; desktop: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [corners, setCorners] = useState(0);

  useEffect(() => {
    const cv = ref.current; const c = cv?.getContext('2d'); if (!cv || !c) return;
    const still = prefersReduced();
    let W = 0, H = 0, raf = 0, last = 0;
    let b = bouncer(1, 1, Math.random);
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2); W = window.innerWidth; H = window.innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; c.setTransform(dpr, 0, 0, dpr, 0, 0);
      b = bouncer(W, H, Math.random, desktop ? 0.16 : 0.11, desktop ? 0.22 : 0.42);
      if (still) { b.x = (W - b.size) / 2; b.y = (H - b.size) / 2; }
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(48, now - (last || now)); last = now;
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      if (!still && stepBouncer(b, W, H, dt) === 'corner') setCorners((n) => n + 1);
      drawBouncer(c, b, still ? 0.85 : 0.82);
    };
    size(); raf = requestAnimationFrame(frame);
    window.addEventListener('resize', size);
    // Come back on any input. Dismiss on click (not pointerdown) so the tap doesn't land on the app behind.
    let sx = -1, sy = -1;
    const key = (e: KeyboardEvent) => { e.preventDefault(); onDone(); };
    const mouse = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; if (sx < 0) { sx = e.clientX; sy = e.clientY; return; } if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 24) onDone(); };
    window.addEventListener('keydown', key, { capture: true });
    window.addEventListener('pointermove', mouse, { passive: true });
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', size); window.removeEventListener('keydown', key, { capture: true }); window.removeEventListener('pointermove', mouse); };
  }, [onDone, desktop]);

  return (
    <div className="saver" role="dialog" aria-modal="true" aria-label="Screensaver. Tap or press any key to return." onClick={onDone} data-testid="screensaver">
      <canvas ref={ref} aria-hidden />
      <p className="saver-hint">{desktop ? 'Move the mouse or press any key to come back' : 'Tap anywhere to come back'}{corners > 0 ? ` · corner hits: ${corners}` : ''}</p>
    </div>
  );
}
