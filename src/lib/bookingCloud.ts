// Booking: talking to Supabase and /api/book. The slot maths lives in booking.ts.
import { DEFAULT_SETTINGS, sanitizeSettings, type BookingHours, type BookingSettings, type Busy } from './booking';

type Req = (p: string, i?: RequestInit & { auth?: boolean }) => Promise<unknown>;
interface CloudLike { req: Req; callApi: (p: string, payload?: unknown) => Promise<unknown> }

export interface Schedule { settings: BookingSettings; hours: (BookingHours & { id: string })[]; daysOff: string[]; busy: Busy[] }
export interface MyBooking { id: string; starts_at: string; ends_at: string; status: 'confirmed' | 'canceled'; price_cents: number; refunded: boolean; note: string | null; canceled_by: 'client' | 'owner' | null }
export interface OwnerBooking extends MyBooking { client_id: string; client_name: string | null; client_email: string | null }

const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

/** Public schedule (works signed out). */
export async function loadSchedule(cloud: CloudLike): Promise<Schedule> {
  const gBusy = fetch('/api/busy').then((r) => (r.ok ? r.json() : { busy: [] })).then((j) => (Array.isArray(j?.busy) ? j.busy as Busy[] : [])).catch(() => [] as Busy[]);
  const [s, h, d, b, g] = await Promise.all([
    cloud.req('/rest/v1/booking_settings?select=*&id=eq.1', { auth: false }),
    cloud.req('/rest/v1/booking_hours?select=id,weekday,start_min,end_min&order=weekday,start_min', { auth: false }),
    cloud.req('/rest/v1/booking_days_off?select=day&order=day', { auth: false }),
    cloud.req('/rest/v1/rpc/booked_slots', { method: 'POST', body: '{}', auth: false }),
    gBusy,
  ]);
  return { settings: sanitizeSettings(arr<Partial<BookingSettings>>(s)[0] ?? DEFAULT_SETTINGS), hours: arr(h), daysOff: arr<{ day: string }>(d).map((x) => x.day), busy: [...arr<Busy>(b), ...g] };
}

export async function myBookings(cloud: CloudLike): Promise<MyBooking[]> {
  return arr<MyBooking>(await cloud.req('/rest/v1/bookings?select=id,starts_at,ends_at,status,price_cents,refunded,note,canceled_by&order=starts_at.desc&limit=30'))
    .filter((b) => b.status !== ('held' as string));
}

export const book = (cloud: CloudLike, startsAt: string, sourceId: string | null, note: string) =>
  cloud.callApi('/api/book', { action: 'book', startsAt, sourceId, note }) as Promise<{ ok: boolean; booking: MyBooking; receiptUrl: string | null }>;
export const cancelBooking = (cloud: CloudLike, id: string) =>
  cloud.callApi('/api/book', { action: 'cancel', id }) as Promise<{ ok: boolean; refunded: boolean }>;

// ── owner ──
export async function ownerBookings(cloud: CloudLike): Promise<OwnerBooking[]> {
  return arr<OwnerBooking>(await cloud.req('/rest/v1/rpc/owner_bookings', { method: 'POST', body: '{}' }));
}
export async function saveSettings(cloud: CloudLike, s: BookingSettings) {
  const { open, timezone, session_minutes, price_cents, title, location, min_notice_hours, max_days_ahead, cancel_hours } = sanitizeSettings(s);
  await cloud.req('/rest/v1/booking_settings?id=eq.1', { method: 'PATCH', body: JSON.stringify({ open, timezone, session_minutes, price_cents, title, location, min_notice_hours, max_days_ahead, cancel_hours, updated_at: new Date().toISOString() }) });
}
/** Replace the whole weekly schedule. */
export async function saveHours(cloud: CloudLike, hours: BookingHours[]) {
  const clean = hours.filter((h) => h.end_min > h.start_min).map(({ weekday, start_min, end_min }) => ({ weekday, start_min, end_min }));
  await cloud.req('/rest/v1/booking_hours?id=not.is.null', { method: 'DELETE' });
  if (clean.length) await cloud.req('/rest/v1/booking_hours', { method: 'POST', body: JSON.stringify(clean) });
}
export const addDayOff = (cloud: CloudLike, day: string) =>
  cloud.req('/rest/v1/booking_days_off', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ day }) });
export const removeDayOff = (cloud: CloudLike, day: string) => cloud.req(`/rest/v1/booking_days_off?day=eq.${day}`, { method: 'DELETE' });

export const money = (c: number) => (c % 100 ? `$${(c / 100).toFixed(2)}` : `$${c / 100}`);

// ── owner: calendar integrations ──
export interface CalStatus { feed_token: string; block_busy: boolean; google_email: string | null; google_connected: boolean; google_connected_at: string | null }
export async function calendarStatus(cloud: CloudLike): Promise<CalStatus | null> {
  return arr<CalStatus>(await cloud.req('/rest/v1/rpc/owner_calendar_status', { method: 'POST', body: '{}' }))[0] ?? null;
}
export const rotateFeed = async (cloud: CloudLike) => String(await cloud.req('/rest/v1/rpc/rotate_calendar_feed', { method: 'POST', body: '{}' }));
export const setBlockBusy = (cloud: CloudLike, on: boolean) => cloud.req('/rest/v1/rpc/set_calendar_block_busy', { method: 'POST', body: JSON.stringify({ on_: on }) });
export const googleStart = (cloud: CloudLike) => cloud.callApi('/api/google-calendar', { action: 'start' }) as Promise<{ url: string }>;
export const googleDisconnect = (cloud: CloudLike) => cloud.callApi('/api/google-calendar', { action: 'disconnect' });
export const feedUrl = (token: string, origin = (typeof location !== 'undefined' ? location.origin : '')) => `${origin}/api/calendar?t=${token}`;

// ── owner: dashboard data ──
export interface WeekRevenue { week_start: string; cents: number; payments: number }
export async function ownerRevenue(cloud: CloudLike, weeks = 12): Promise<WeekRevenue[]> {
  return arr<WeekRevenue>(await cloud.req('/rest/v1/rpc/owner_revenue', { method: 'POST', body: JSON.stringify({ weeks }) })).map((w) => ({ ...w, cents: Number(w.cents), payments: Number(w.payments) }));
}
export async function ownerNewMembers(cloud: CloudLike, days = 7): Promise<number> {
  return Number(await cloud.req('/rest/v1/rpc/owner_new_members', { method: 'POST', body: JSON.stringify({ days }) })) || 0;
}
