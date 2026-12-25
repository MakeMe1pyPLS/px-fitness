// The owner's private calendar feed: GET /api/calendar?t=<feed token> → text/calendar.
// He subscribes to this link in Google, Apple or Outlook Calendar; bookings show up and update
// on their own. Anyone with the link can read it, so the dashboard lets him make a new one.
import { adminRest, env } from './_shared';
import { buildIcs, type CalEvent } from '../src/lib/ics';

export const config = { runtime: 'edge' };

export default async function handler(req: Request): Promise<Response> {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  const nope = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!/^[0-9a-f]{64}$/.test(t) || !env('SUPABASE_SERVICE_ROLE_KEY')) return nope();
  const cal = await (await adminRest(`/owner_calendar?select=id&feed_token=eq.${t}`)).json().catch(() => []);
  if (!Array.isArray(cal) || !cal.length) return nope();
  const [settingsRows, rows] = await Promise.all([
    adminRest('/booking_settings?select=title,location&id=eq.1').then((r) => r.json()).catch(() => []),
    adminRest(`/bookings?select=id,client_id,starts_at,ends_at,status,note,price_cents&status=in.(confirmed,canceled)&ends_at=gte.${encodeURIComponent(new Date(Date.now() - 60 * 864e5).toISOString())}&order=starts_at&limit=500`).then((r) => r.json()).catch(() => []),
  ]);
  const s = (Array.isArray(settingsRows) && settingsRows[0]) || { title: '1:1 session', location: '' };
  const list = Array.isArray(rows) ? rows as { id: string; client_id: string; starts_at: string; ends_at: string; status: string; note: string | null; price_cents: number }[] : [];
  const ids = [...new Set(list.map((b) => b.client_id))];
  const names: Record<string, string> = {};
  if (ids.length) {
    const p = await adminRest(`/social_profiles?select=user_id,display_name&user_id=in.(${ids.join(',')})`).then((r) => r.json()).catch(() => []);
    for (const x of Array.isArray(p) ? p : []) names[x.user_id] = x.display_name;
  }
  const events: CalEvent[] = list.map((b) => ({
    uid: b.id, start: b.starts_at, end: b.ends_at, status: b.status === 'canceled' ? 'CANCELLED' : 'CONFIRMED',
    title: `${b.status === 'canceled' ? 'Cancelled: ' : ''}PX ${s.title} · ${names[b.client_id] || 'Member'}`, location: s.location || undefined,
    description: [b.price_cents ? `Paid $${(b.price_cents / 100).toFixed(2)} through Square` : 'Free session', b.note ? `Client note: ${b.note}` : ''].filter(Boolean).join('\n'),
  }));
  return new Response(buildIcs(events, { name: 'PX Fitness bookings', refreshMinutes: 15 }), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'content-disposition': 'inline; filename="px-fitness-bookings.ics"' },
  });
}
