// PX Plus membership on PX Fitness's own Square account.
//   POST { action: 'subscribe', sourceId, verificationToken? } → { status }
//        sourceId = card token from Square's card form in the app (the card never touches PX).
//   POST { action: 'card', sourceId, verificationToken? }      → { ok }   (replace the saved card)
//   POST { action: 'cancel' }                                   → { status, cancelAtPeriodEnd }
// The webhook (api/square-webhook.ts) keeps the status in sync after this.
import { adminRest, env, fail, getUser, json } from './_shared';
import { idem, planStatus, planVariationId, square, SquareError } from './_square';

export const config = { runtime: 'edge' };

interface SubRow { status: string; square_customer_id: string | null; square_subscription_id: string | null; square_card_id: string | null }

async function save(userId: string, row: Record<string, unknown>) {
  const res = await adminRest('/subscriptions?on_conflict=user_id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ user_id: userId, ...row, updated_at: new Date().toISOString() }) });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
}

/** Find or create this member's customer record in PX Fitness's Square directory. */
async function customerFor(user: { id: string; email: string }, existing: string | null): Promise<string> {
  if (existing) return existing;
  const found = await square<{ customers?: { id: string }[] }>('/v2/customers/search', { query: { filter: { reference_id: { exact: user.id } } }, limit: 1 });
  if (found.customers?.[0]) return found.customers[0].id;
  const c = await square<{ customer: { id: string } }>('/v2/customers', { idempotency_key: idem(), reference_id: user.id, email_address: user.email || undefined, note: 'PX Plus member (PX-Fitness app)' });
  return c.customer.id;
}

async function saveCard(customerId: string, sourceId: string, verificationToken: string | undefined, userId: string) {
  const r = await square<{ card: { id: string } }>('/v2/cards', {
    idempotency_key: idem(), source_id: sourceId, ...(verificationToken ? { verification_token: verificationToken } : {}),
    card: { customer_id: customerId, reference_id: userId.slice(0, 40) },
  });
  return r.card.id;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  if (!env('SQUARE_ACCESS_TOKEN') || !env('SQUARE_LOCATION_ID') || !env('SUPABASE_SERVICE_ROLE_KEY')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  const user = await getUser(req);
  if (!user) return fail('Sign in first.', 401, 'signed_out');
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? '');
  const sourceId = String(body?.sourceId ?? '');
  const vt = body?.verificationToken ? String(body.verificationToken) : undefined;

  const rows = await (await adminRest(`/subscriptions?select=status,square_customer_id,square_subscription_id,square_card_id&user_id=eq.${user.id}`)).json();
  const sub: SubRow | null = Array.isArray(rows) ? rows[0] ?? null : null;

  try {
    if (action === 'subscribe') {
      if (sub && ['active', 'trialing', 'past_due'].includes(sub.status) && sub.square_subscription_id) return fail('You’re already a PX Plus member.', 409, 'already_active');
      if (!sourceId) return fail('Enter your card first.', 400, 'no_card');
      const customer = await customerFor(user, sub?.square_customer_id ?? null);
      await save(user.id, { square_customer_id: customer });
      const card = await saveCard(customer, sourceId, vt, user.id);
      const s = await square<{ subscription: { id: string; status: string; charged_through_date?: string } }>('/v2/subscriptions', {
        idempotency_key: idem(), location_id: env('SQUARE_LOCATION_ID'), plan_variation_id: await planVariationId(),
        customer_id: customer, card_id: card, source: { name: 'PX-Fitness app' },
      });
      const status = planStatus(s.subscription.status);
      await save(user.id, { square_subscription_id: s.subscription.id, square_card_id: card, status, cancel_at_period_end: false, current_period_end: s.subscription.charged_through_date ?? null });
      return json({ status });
    }

    if (action === 'card') {
      if (!sub?.square_subscription_id || !sub.square_customer_id) return fail('You don’t have a PX Plus membership yet.', 404, 'no_subscription');
      if (!sourceId) return fail('Enter your new card first.', 400, 'no_card');
      const card = await saveCard(sub.square_customer_id, sourceId, vt, user.id);
      const cur = await square<{ subscription: { version?: number } }>(`/v2/subscriptions/${sub.square_subscription_id}`);
      await square(`/v2/subscriptions/${sub.square_subscription_id}`, { subscription: { card_id: card, version: cur.subscription.version } }, { method: 'PUT' });
      if (sub.square_card_id) await square(`/v2/cards/${sub.square_card_id}/disable`, {}).catch(() => null); // old card off file
      await save(user.id, { square_card_id: card, ...(sub.status === 'past_due' ? { status: 'active' } : {}) });
      return json({ ok: true });
    }

    if (action === 'cancel') {
      if (!sub?.square_subscription_id) return fail('You don’t have a PX Plus membership.', 404, 'no_subscription');
      // Square cancels at the end of the period already paid for.
      const s = await square<{ subscription: { status: string; canceled_date?: string; charged_through_date?: string } }>(`/v2/subscriptions/${sub.square_subscription_id}/cancel`, {});
      const end = s.subscription.canceled_date ?? s.subscription.charged_through_date ?? null;
      await save(user.id, { cancel_at_period_end: true, current_period_end: end, status: planStatus(s.subscription.status) });
      return json({ status: planStatus(s.subscription.status), cancelAtPeriodEnd: true, endsOn: end });
    }
    return fail('Unknown action', 400);
  } catch (e) {
    if (e instanceof SquareError) return fail(e.message, e.status >= 500 ? 502 : 402, e.code || 'square_error');
    return fail('Payment couldn’t be completed. Try again.', 502, 'square_error');
  }
}
