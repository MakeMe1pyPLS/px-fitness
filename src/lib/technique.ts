// Technique player helpers (pure, unit-tested): which step a video time is in,
// and favourite moves saved on this phone.

/** Index of the step playing at time t, given each step's start second. */
export function stepAt(t: number, starts: number[]): number {
  let k = 0;
  for (let i = 0; i < starts.length; i++) if (t + 0.05 >= starts[i]) k = i;
  return k;
}
export const SPEEDS = [1, 0.5, 0.25] as const;
export const speedLabel = (s: number) => (s === 1 ? '1×' : s === 0.5 ? '½×' : '¼×');

const FAV = 'px:fav-moves';
export function favourites(): string[] { try { const v = JSON.parse(localStorage.getItem(FAV) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }
export function toggleFavourite(id: string): boolean {
  const f = favourites(); const on = !f.includes(id);
  try { localStorage.setItem(FAV, JSON.stringify(on ? [...f, id] : f.filter((x) => x !== id))); } catch { /* ignore */ }
  window.dispatchEvent(new Event('px:favs'));
  return on;
}
