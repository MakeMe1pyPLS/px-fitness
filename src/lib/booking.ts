// 1:1 session booking: open times are worked out from the owner's weekly hours, in the
// owner's time zone (DST-safe), minus days off, minus booked sessions, minus anything
// sooner than the notice period. Shared by the app and api/book.ts so both agree on
// exactly which times are bookable. No React here (unit-tested).

export interface BookingSettings {
  open: boolean;
  timezone: string;          // IANA, e.g. America/New_York
  session_minutes: number;
  price_cents: number;
  title: string;
  location: string;
  min_notice_hours: number;
  max_days_ahead: number;
  cancel_hours: number;
}
export interface BookingHours { weekday: number; start_min: number; end_min: number } // 0 = Sunday
export interface Busy { starts_at: string; ends_at: string }
export interface Slot { start: string; end: string; day: string; label: string } // ISO UTC; day = owner-local date key

export const DEFAULT_SETTINGS: BookingSettings = {
  open: false, timezone: 'America/New_York', session_minutes: 60, price_cents: 5000, title: '1:1 session',
  location: '', min_notice_hours: 12, max_days_ahead: 28, cancel_hours: 24,
};

const parts = (t: number, tz: string) => {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(t))) o[p.type] = p.value;
  return o;
};
/** Offset of tz from UTC at instant t, in ms (e.g. −5h for New York in winter). */
export function tzOffset(t: number, tz: string): number {
  const o = parts(t, tz);
  const asUtc = Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}
/** Wall-clock time (date key + minutes after midnight) in tz → UTC ms. */
export function zonedToUtc(day: string, minutes: number, tz: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - tzOffset(guess, tz);
  t = guess - tzOffset(t, tz); // second pass settles DST edges
  return t;
}
/** Owner-local date key and weekday for an instant. */
export function localDay(t: number, tz: string): { day: string; weekday: number } {
  const o = parts(t, tz);
  return { day: `${o.year}-${o.month}-${o.day}`, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday) };
}
const addDayKey = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export function timeLabel(t: number, tz: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(t));
}
export function dayLabel(day: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(day + 'T12:00:00Z'));
}
export const minutesLabel = (m: number) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** All bookable slots from now through max_days_ahead. */
export function openSlots(s: BookingSettings, hours: BookingHours[], daysOff: string[], busy: Busy[], now = Date.now()): Slot[] {
  if (!s.open || s.session_minutes < 15) return [];
  const tz = s.timezone, len = s.session_minutes * 60_000;
  const earliest = now + s.min_notice_hours * 3_600_000;
  const off = new Set(daysOff);
  const taken = busy.map((b) => [Date.parse(b.starts_at), Date.parse(b.ends_at)] as const);
  const out: Slot[] = [];
  const first = localDay(now, tz).day;
  for (let i = 0; i <= s.max_days_ahead; i++) {
    const day = addDayKey(first, i);
    if (off.has(day)) continue;
    const wd = new Date(day + 'T12:00:00Z').getUTCDay();
    const ranges = hours.filter((h) => h.weekday === wd).sort((a, b) => a.start_min - b.start_min);
    for (const r of ranges) {
      for (let m = r.start_min; m + s.session_minutes <= r.end_min; m += s.session_minutes) {
        const a = zonedToUtc(day, m, tz), b = a + len;
        if (a < earliest) continue;
        if (localDay(a, tz).day !== day) continue; // skipped by a DST jump
        if (taken.some(([x, y]) => a < y && b > x)) continue;
        if (out.some((o) => o.start === new Date(a).toISOString())) continue; // overlapping ranges
        out.push({ start: new Date(a).toISOString(), end: new Date(b).toISOString(), day, label: timeLabel(a, tz) });
      }
    }
  }
  return out.sort((x, y) => x.start.localeCompare(y.start));
}

/** Is this exact start time bookable right now? (Server re-checks before charging.) */
export function isBookable(start: string, s: BookingSettings, hours: BookingHours[], daysOff: string[], busy: Busy[], now = Date.now()): Slot | null {
  return openSlots(s, hours, daysOff, busy, now).find((x) => x.start === new Date(start).toISOString()) ?? null;
}

/** Can the client still cancel (and get refunded) themselves? */
export const canClientCancel = (startsAt: string, cancelHours: number, now = Date.now()) => Date.parse(startsAt) - now >= cancelHours * 3_600_000;

export function sanitizeSettings(raw: Partial<BookingSettings>): BookingSettings {
  const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const D = DEFAULT_SETTINGS;
  let tz = String(raw.timezone ?? D.timezone);
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = D.timezone; }
  return {
    open: raw.open === true, timezone: tz,
    session_minutes: n(raw.session_minutes, 15, 180, D.session_minutes), price_cents: n(raw.price_cents, 0, 100000, D.price_cents),
    title: String(raw.title ?? D.title).trim().slice(0, 60) || D.title, location: String(raw.location ?? '').trim().slice(0, 120),
    min_notice_hours: n(raw.min_notice_hours, 0, 168, D.min_notice_hours), max_days_ahead: n(raw.max_days_ahead, 1, 90, D.max_days_ahead),
    cancel_hours: n(raw.cancel_hours, 0, 168, D.cancel_hours),
  };
}
