// Book (and pay for) a 1:1 session with PX Fitness, or cancel one. Payments go to
// PX Fitness's own Square account; cancellations inside the rules are refunded through Square.
//   POST { action: 'book', startsAt, sourceId?, verificationToken?, note? } → { ok, booking, receiptUrl? }
//   POST { action: 'cancel', id }                                          → { ok, refunded }
// The slot is re-checked here against the live schedule before anything is charged, and a
// 'held' row (unique per start time) reserves it while Square processes the card, so two
// people can't book the same time.
import { adminRest, env, fail, getUser, json } from './_shared';
import { idem, money, square, SquareError } from './_square';
import { addEvent, googleBusy, removeEvent } from './_google';
import { canClientCancel, isBookable, sanitizeSettings, type BookingHours, type Busy } from '../src/lib/booking';

export const config = { runtime: 'edge' };

interface Payment { id: string; status: string; receipt_url?: string; amount_money?: { amount: number } }
const rows = async <T,>(path: string): Promise<T[]> => { const r = await adminRest(path); const j = await r.json().catch(() => []); return Array.isArray(j) ? j : []; };

async function ownerId(): Promise<string | null> {
  const s = await rows<{ user_id: string }>('/staff?select=user_id&role=eq.owner&limit=1');
  return s[0]?.user_id ?? null;
}

async function refund(paymentId: string, cents: number, reason: string) {
  await square('/v2/refunds', { idempotency_key: `refund-${paymentId}`.slice(0, 45), payment_id: paymentId, amount_money: money(cents), reason: reason.slice(0, 192) });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  if (!env('SUPABASE_SERVICE_ROLE_KEY')) return fail('Booking isn’t set up yet.', 503, 'not_configured');
  const user = await getUser(req);
  if (!user) return fail('Sign in to book a session.', 401, 'signed_out');
  const body = await req.json().catch(() => ({}));
  const settings = sanitizeSettings((await rows<Record<string, unknown>>('/booking_settings?select=*&id=eq.1'))[0] ?? {});

  if (body?.action === 'cancel') {
    const id = String(body?.id ?? '');
    if (!/^[0-9a-f-]{36}$/.test(id)) return fail('Pick a booking.', 400, 'bad_id');
    const b = (await rows<{ id: string; client_id: string; starts_at: string; status: string; price_cents: number; square_payment_id: string | null; refunded: boolean; google_event_id: string | null }>(`/bookings?select=*&id=eq.${id}`))[0];
    if (!b || b.status !== 'confirmed') return fail('That booking isn’t active.', 404, 'not_found');
    const isOwner = (await ownerId()) === user.id;
    if (!isOwner && b.client_id !== user.id) return fail('That booking isn’t yours.', 403, 'forbidden');
    if (!isOwner && !canClientCancel(b.starts_at, settings.cancel_hours)) {
      return fail(`It’s less than ${settings.cancel_hours} hours away, so message PX Fitness to cancel.`, 409, 'too_late');
    }
    let refunded = false;
    if (b.square_payment_id && b.price_cents > 0 && !b.refunded) {
      try { await refund(b.square_payment_id, b.price_cents, isOwner ? 'Session cancelled by PX Fitness' : 'Session cancelled by client'); refunded = true; }
      catch (e) { return fail(e instanceof SquareError ? `Refund failed: ${e.message}` : 'Refund failed. Nothing was cancelled; try again.', 502, 'refund_failed'); }
    }
    await adminRest(`/bookings?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'canceled', canceled_by: isOwner ? 'owner' : 'client', refunded, updated_at: new Date().toISOString() }) });
    if (b.google_event_id) await removeEvent(b.google_event_id);
    // The refund webhook also marks the payment refunded; do it now so totals update immediately.
    if (refunded) await adminRest(`/coaching_payments?square_payment_id=eq.${encodeURIComponent(b.square_payment_id!)}`, { method: 'PATCH', body: JSON.stringify({ status: 'refunded' }) });
    return json({ ok: true, refunded });
  }

  // ── book ──
  if (!settings.open) return fail('Booking is closed right now.', 409, 'closed');
  const startsAt = String(body?.startsAt ?? '');
  if (Number.isNaN(Date.parse(startsAt))) return fail('Pick a time.', 400, 'bad_time');
  const [hours, off, busy] = await Promise.all([
    rows<BookingHours>('/booking_hours?select=weekday,start_min,end_min'),
    rows<{ day: string }>('/booking_days_off?select=day'),
    (async () => { const r = await adminRest('/rpc/booked_slots', { method: 'POST', body: '{}' }); const j = await r.json().catch(() => []); return (Array.isArray(j) ? j : []) as Busy[]; })(),
  ]);
  // Also block times he's busy in Google Calendar (if connected), checked right before charging.
  const gBusy = await googleBusy(new Date().toISOString(), new Date(Date.now() + (settings.max_days_ahead + 1) * 864e5).toISOString());
  const slot = isBookable(startsAt, settings, hours, off.map((d) => d.day), [...busy, ...gBusy]);
  if (!slot) return fail('That time was just taken or isn’t available. Pick another.', 409, 'taken');
  const price = settings.price_cents;
  const sourceId = String(body?.sourceId ?? '');
  if (price > 0) {
    if (!env('SQUARE_ACCESS_TOKEN') || !env('SQUARE_LOCATION_ID')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
    if (!sourceId) return fail('Enter your card first.', 400, 'no_card');
  }
  const owner = await ownerId();
  if (!owner) return fail('Booking isn’t set up yet.', 503, 'no_owner');

  // Reserve the slot. Clear any abandoned hold on it first.
  await adminRest(`/bookings?starts_at=eq.${encodeURIComponent(slot.start)}&status=eq.held&created_at=lt.${encodeURIComponent(new Date(Date.now() - 600_000).toISOString())}`, { method: 'DELETE' });
  const note = String(body?.note ?? '').trim().slice(0, 300) || null;
  const ins = await adminRest('/bookings', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ client_id: user.id, starts_at: slot.start, ends_at: slot.end, status: 'held', price_cents: price, note }) });
  if (!ins.ok) return fail('That time was just taken. Pick another.', 409, 'taken');
  const held = (await ins.json())[0] as { id: string };

  let paymentId: string | null = null, receiptUrl: string | null = null;
  if (price > 0) {
    try {
      const r = await square<{ payment: Payment }>('/v2/payments', {
        idempotency_key: held.id, source_id: sourceId, ...(body?.verificationToken ? { verification_token: String(body.verificationToken) } : {}),
        amount_money: money(price), location_id: env('SQUARE_LOCATION_ID'), autocomplete: true,
        buyer_email_address: user.email || undefined, reference_id: `px-book-${held.id.slice(0, 20)}`,
        note: `PX-Fitness: ${settings.title}, ${slot.day} ${slot.label}`.slice(0, 500),
      });
      if (r.payment.status !== 'COMPLETED') throw new SquareError('Square didn’t complete the payment. You weren’t charged.', 402, 'not_completed');
      paymentId = r.payment.id; receiptUrl = r.payment.receipt_url ?? null;
    } catch (e) {
      await adminRest(`/bookings?id=eq.${held.id}`, { method: 'DELETE' });
      if (e instanceof SquareError) return fail(e.message, e.status >= 500 ? 502 : 402, e.code || 'square_error');
      return fail('Payment couldn’t be completed. You weren’t charged.', 502, 'square_error');
    }
  }
  await adminRest(`/bookings?id=eq.${held.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed', square_payment_id: paymentId, updated_at: new Date().toISOString() }) });
  // Add it to his Google Calendar (best effort; the booking stands either way).
  const who = (await rows<{ display_name: string }>(`/social_profiles?select=display_name&user_id=eq.${user.id}`))[0]?.display_name || user.email || 'Member';
  const eventId = await addEvent({ bookingId: held.id, start: slot.start, end: slot.end, location: settings.location || undefined,
    summary: `PX ${settings.title} · ${who}`, description: [price ? `Paid ${'$'}${(price / 100).toFixed(2)} through Square` : 'Free session', note ? `Client note: ${note}` : '', user.email ? `Email: ${user.email}` : ''].filter(Boolean).join('\n') });
  if (eventId) await adminRest(`/bookings?id=eq.${held.id}`, { method: 'PATCH', body: JSON.stringify({ google_event_id: eventId }) });
  if (paymentId) {
    await adminRest('/coaching_payments?on_conflict=square_payment_id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({
      coach_id: owner, client_id: user.id, offer_name: settings.title.slice(0, 60), amount_cents: price, fee_cents: 0, currency: 'usd',
      note: `Booked ${slot.day} ${slot.label}`.slice(0, 200), square_payment_id: paymentId, status: 'paid',
    }) });
  }
  return json({ ok: true, booking: { id: held.id, starts_at: slot.start, ends_at: slot.end, status: 'confirmed', price_cents: price, note }, receiptUrl });
}
