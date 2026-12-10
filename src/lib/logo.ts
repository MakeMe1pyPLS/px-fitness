// PX Fitness's own logo (white on transparent), shared by the bounce background
// and the idle screensaver. Loaded once; callers draw a text fallback until it's ready.
let img: HTMLImageElement | null = null;
export function logoImage(): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!img) { img = new Image(); img.decoding = 'async'; img.src = '/px-logo-white.png'; }
  return img.complete && img.naturalWidth > 0 ? img : null;
}
/** Start loading early so the first frame already has it. */
export const preloadLogo = () => void logoImage();

/** One bouncing logo, like the classic DVD screensaver. Units: px and ms. */
export interface Bouncer { x: number; y: number; vx: number; vy: number; size: number; flash: number; corners: number }
export function bouncer(W: number, H: number, rand: () => number, speed = 0.07, scale = 0.3): Bouncer {
  const size = Math.max(110, Math.min(320, Math.min(W, H) * scale));
  return { x: rand() * Math.max(1, W - size), y: rand() * Math.max(1, H - size), vx: (rand() < 0.5 ? -1 : 1) * speed, vy: (rand() < 0.5 ? -1 : 1) * speed * 0.8, size, flash: 0, corners: 0 };
}
/** Move it; bounce off the edges. Returns 'wall', 'corner' or null for this step. */
export function stepBouncer(b: Bouncer, W: number, H: number, dt: number): 'wall' | 'corner' | null {
  b.x += b.vx * dt; b.y += b.vy * dt;
  let hx = false, hy = false;
  if (b.x <= 0) { b.x = 0; b.vx = Math.abs(b.vx); hx = true; }
  if (b.x + b.size >= W) { b.x = Math.max(0, W - b.size); b.vx = -Math.abs(b.vx); hx = true; }
  if (b.y <= 0) { b.y = 0; b.vy = Math.abs(b.vy); hy = true; }
  if (b.y + b.size >= H) { b.y = Math.max(0, H - b.size); b.vy = -Math.abs(b.vy); hy = true; }
  b.flash = Math.max(0, b.flash - dt / 900);
  if (hx && hy) { b.flash = 1; b.corners++; return 'corner'; }
  if (hx || hy) { b.flash = Math.max(b.flash, 0.45); return 'wall'; }
  return null;
}
/** Draw the logo (or a text fallback while it loads) at the bouncer's position. */
export function drawBouncer(c: CanvasRenderingContext2D, b: Bouncer, alpha: number) {
  const img = logoImage();
  c.save();
  c.globalAlpha = Math.min(1, alpha + b.flash * alpha * 1.2);
  if (img) c.drawImage(img, b.x, b.y, b.size, b.size);
  else { c.fillStyle = '#fff'; c.font = `${Math.round(b.size * 0.45)}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PX', b.x + b.size / 2, b.y + b.size / 2); }
  c.restore();
}
