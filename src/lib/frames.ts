// PX Frames: a tiny timeline engine in the spirit of HyperFrames/GSAP timelines.
// A moment is a list of tweens placed on one timeline ("at 0.2s", "with the previous",
// "0.1s after the previous"), then played with the Web Animations API. Seekable and
// pausable like a HyperFrames composition, but it runs live in the app. Under reduced
// motion every tween jumps straight to its end state.
// schedule() is pure (unit-tested); play() touches the DOM.

export type Pos = number | '<' | '>' | `+=${number}` | `-=${number}` | `<+=${number}`;
export interface Tween { target: string; frames: Keyframe[]; dur: number; at?: Pos; ease?: string; stagger?: number }
export interface Placed extends Tween { start: number; end: number }

export const EASE = {
  out: 'cubic-bezier(.16,1,.3,1)', in: 'cubic-bezier(.7,0,.84,0)', inOut: 'cubic-bezier(.65,0,.35,1)',
  back: 'cubic-bezier(.34,1.56,.64,1)', spring: 'linear(0, .22 8%, .78 22%, 1.06 34%, 1.02 46%, .99 60%, 1)',
};

/** Resolve positions to absolute start times (seconds), GSAP-style. */
export function schedule(tweens: Tween[]): { items: Placed[]; duration: number } {
  const items: Placed[] = [];
  let prevStart = 0, prevEnd = 0, total = 0;
  for (const t of tweens) {
    const at = t.at ?? '>';
    let start: number;
    if (typeof at === 'number') start = at;
    else if (at === '<') start = prevStart;
    else if (at === '>') start = prevEnd;
    else if (at.startsWith('<+=')) start = prevStart + Number(at.slice(3));
    else if (at.startsWith('+=')) start = prevEnd + Number(at.slice(2));
    else start = prevEnd - Number(at.slice(2));
    start = Math.max(0, start);
    const end = start + t.dur;
    items.push({ ...t, start, end });
    prevStart = start; prevEnd = end; total = Math.max(total, end);
  }
  return { items, duration: total };
}

/** Moments worth celebrating on a workout streak. */
export const STREAK_MILESTONES = [3, 5, 7, 10, 14, 21, 30, 50, 75, 100, 150, 200, 365];
export function crossedMilestone(before: number, after: number): number | null {
  const hit = STREAK_MILESTONES.filter((m) => before < m && after >= m);
  return hit.length ? hit[hit.length - 1] : null;
}

export function reducedMotion(): boolean {
  try { return document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export interface Playback { finished: Promise<void>; seek: (s: number) => void; pause: () => void; play: () => void; cancel: () => void; duration: number }

/** Play a timeline inside a root element. Targets are CSS selectors within root. */
export function play(root: HTMLElement, tweens: Tween[]): Playback {
  const { items, duration } = schedule(tweens);
  const anims: Animation[] = [];
  const reduced = reducedMotion();
  for (const it of items) {
    const els = Array.from(root.querySelectorAll<HTMLElement>(it.target));
    els.forEach((el, i) => {
      const delay = (it.start + (it.stagger ?? 0) * i) * 1000;
      if (reduced) { const last = it.frames[it.frames.length - 1]; Object.assign(el.style, last as Record<string, string>); return; }
      anims.push(el.animate(it.frames, { duration: it.dur * 1000, delay, easing: it.ease ?? EASE.out, fill: 'both' }));
    });
  }
  return {
    duration,
    finished: Promise.all(anims.map((a) => a.finished.catch(() => undefined))).then(() => undefined),
    seek: (s) => anims.forEach((a) => { a.currentTime = s * 1000; }),
    pause: () => anims.forEach((a) => a.pause()),
    play: () => anims.forEach((a) => a.play()),
    cancel: () => anims.forEach((a) => a.cancel()),
  };
}

// ── shared keyframe presets ──
export const K = {
  rise: [{ opacity: 0, transform: 'translateY(24px) scale(.96)' }, { opacity: 1, transform: 'none' }],
  pop: [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }],
  fade: [{ opacity: 0 }, { opacity: 1 }],
  fadeOut: [{ opacity: 1 }, { opacity: 0 }],
  slam: [{ opacity: 0, transform: 'scale(2.2)', filter: 'blur(6px)' }, { opacity: 1, transform: 'scale(1)', filter: 'blur(0)' }],
  draw: [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }],
  sweep: [{ transform: 'translateX(-120%) skewX(-20deg)' }, { transform: 'translateX(220%) skewX(-20deg)' }],
} satisfies Record<string, Keyframe[]>;
