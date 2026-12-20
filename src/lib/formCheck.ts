// Form check: a short clip of one exercise → a few still frames → AI coaching feedback.
// The video never leaves the phone; only ~6 small still frames are sent, for this one
// request, and nothing is stored by PX.

export const FORM_EXERCISES = ['Push-up', 'Pull-up', 'Chin-up', 'Dip', 'Squat', 'Pistol squat', 'Lunge', 'Inverted row', 'Pike push-up', 'Handstand', 'Plank', 'L-sit', 'Muscle-up', 'Hollow hold', 'Burpee', 'Other'];

export type Verdict = 'solid' | 'needs_work' | 'unsafe' | 'unclear';
export interface FormFix { issue: string; cue: string }
export interface FormResult { verdict: Verdict; summary: string; good: string[]; fixes: FormFix[]; cue: string; safety: string; filming: string; demo?: boolean }

const str = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

/** Validate and clamp whatever the server returned. */
export function parseForm(raw: unknown): FormResult {
  const o = (raw ?? {}) as Record<string, unknown>;
  const verdict: Verdict = ['solid', 'needs_work', 'unsafe', 'unclear'].includes(String(o.verdict)) ? (o.verdict as Verdict) : 'unclear';
  const good = (Array.isArray(o.good) ? o.good : []).map((x) => str(x, 120)).filter(Boolean).slice(0, 3);
  const fixes = (Array.isArray(o.fixes) ? o.fixes : []).map((x) => { const f = (x ?? {}) as Record<string, unknown>; return { issue: str(f.issue, 120), cue: str(f.cue, 120) }; }).filter((f) => f.issue).slice(0, 3);
  return { verdict, summary: str(o.summary, 220), good, fixes, cue: str(o.cue, 100), safety: str(o.safety, 200), filming: str(o.filming, 160), demo: o.demo === true };
}

export const VERDICT_LABEL: Record<Verdict, string> = { solid: 'Solid reps', needs_work: 'A few things to fix', unsafe: 'Stop and fix this first', unclear: 'Couldn’t judge this clip' };

/** Evenly spaced timestamps (seconds) inside the clip, skipping the very start and end. */
export function frameTimes(duration: number, n = 6, maxSeconds = 30): number[] {
  const d = Math.min(Math.max(0, duration || 0), maxSeconds);
  if (d <= 0) return [0];
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * d * 100) / 100);
}

/** Pull still frames from a video file, downsized to JPEG. Browser only. */
export async function extractFrames(file: Blob, n = 6, max = 640): Promise<{ frames: string[]; previews: string[]; duration: number }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('Couldn’t open that video. Try a different one.')); setTimeout(() => bad(new Error('That video took too long to open.')), 15000); });
    const times = frameTimes(v.duration, n);
    const s = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * s); canvas.height = Math.round(v.videoHeight * s);
    const ctx = canvas.getContext('2d')!;
    const frames: string[] = [], previews: string[] = [];
    for (const t of times) {
      await new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = t; setTimeout(ok, 3000); });
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const d = canvas.toDataURL('image/jpeg', 0.72);
      previews.push(d); frames.push(d.split(',')[1]);
    }
    return { frames, previews, duration: v.duration };
  } finally { URL.revokeObjectURL(url); }
}
