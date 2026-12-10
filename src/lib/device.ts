// Which kind of screen the app is on. CSS handles the layout (media queries);
// this is for the few places where words or timing differ (e.g. "tap" vs "press a key").
export type Device = 'phone' | 'tablet' | 'desktop';

export function deviceKind(w = typeof window === 'undefined' ? 390 : window.innerWidth, finePointer = typeof matchMedia === 'undefined' ? false : matchMedia('(pointer: fine)').matches): Device {
  if (w >= 1024) return finePointer || w >= 1280 ? 'desktop' : 'tablet';
  if (w >= 700) return 'tablet';
  return 'phone';
}
