// A client pays PX Fitness for coaching sessions, on PX Fitness's own Square account.
// PX Fitness is the only coach, so every coaching payment goes to the owner.
//   POST { offerId, sourceId, verificationToken?, note? } → { ok, amountCents, receiptUrl? }
// sourceId = card token from Square's card form in the app (the card never touches PX).
import { adminRest, env, fail, getUser, json } from './_shared';
import { idem, money, square, SquareError } from './_square';

export const config = { runtime: 'edge' };

interface Payment { id: string; status: string; receipt_url?: string; amount_money?: { amount: number } }

export function paymentRow(p: Payment, a: { coachId: string; clientId: string; offerName: string; note: string }) {
  if (p.status !== 'COMPLETED') return null;
  return {
    coach_id: a.coachId, client_id: a.clientId, offer_name: a.offerName.slice(0, 60), amount_cents: Number(p.amount_money?.amount) || 0,
    fee_cents: 0, currency: 'usd', note: a.note ? a.note.slice(0, 200) : null, square_payment_id: p.id, status: 'paid',
  };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  if (!env('SQUARE_ACCESS_TOKEN') || !env('SQUARE_LOCATION_ID') || !env('SUPABASE_SERVICE_ROLE_KEY')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  const user = await getUser(req);
  if (!user) return fail('Sign in first.', 401, 'signed_out');
  const body = await req.json().catch(() => ({}));
  const offerId = String(body?.offerId ?? '');
  const sourceId = String(body?.sourceId ?? '');
  if (!/^[0-9a-f-]{36}$/.test(offerId)) return fail('Pick a session to pay for.', 400, 'bad_offer');
  if (!sourceId) return fail('Enter your card first.', 400, 'no_card');

  const offers = await (await adminRest(`/coach_offers?select=*&id=eq.${offerId}&active=eq.true`)).json();
  const offer = Array.isArray(offers) ? offers[0] : null;
  if (!offer) return fail('That option isn’t available anymore.', 404, 'no_offer');
  // Only PX Fitness (the owner) sells sessions; money always goes to its Square account.
  const staff = await (await adminRest(`/staff?select=role&user_id=eq.${offer.coach_id}`)).json();
  if (!Array.isArray(staff) || staff[0]?.role !== 'owner') return fail('That option isn’t available anymore.', 404, 'no_offer');
  const links = await (await adminRest(`/coach_links?select=status&client_id=eq.${user.id}&coach_id=eq.${offer.coach_id}`)).json();
  if (!Array.isArray(links) || links[0]?.status !== 'accepted') return fail('Connect with PX Fitness first.', 403, 'not_linked');

  const note = String(body?.note ?? '').slice(0, 200);
  try {
    const r = await square<{ payment: Payment }>('/v2/payments', {
      idempotency_key: idem(), source_id: sourceId, ...(body?.verificationToken ? { verification_token: String(body.verificationToken) } : {}),
      amount_money: money(offer.price_cents), location_id: env('SQUARE_LOCATION_ID'), autocomplete: true,
      buyer_email_address: user.email || undefined, note: `PX-Fitness: ${offer.name}`.slice(0, 500), reference_id: `px-${offer.id.slice(0, 30)}`,
    });
    const row = paymentRow(r.payment, { coachId: offer.coach_id, clientId: user.id, offerName: offer.name, note });
    if (!row) return fail('Square didn’t complete the payment. You weren’t charged.', 402, 'not_completed');
    await adminRest('/coaching_payments?on_conflict=square_payment_id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify(row) });
    return json({ ok: true, amountCents: row.amount_cents, receiptUrl: r.payment.receipt_url ?? null });
  } catch (e) {
    if (e instanceof SquareError) return fail(e.message, e.status >= 500 ? 502 : 402, e.code || 'square_error');
    return fail('Payment couldn’t be completed. You weren’t charged.', 502, 'square_error');
  }
}
