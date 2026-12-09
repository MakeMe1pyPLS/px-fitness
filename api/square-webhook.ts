// Square → PX-Fitness. Keeps memberships and coach payments in sync.
// Square Developer app → Webhooks → Add subscription:
//   URL:    https://<your-site>/api/square-webhook   (must match SQUARE_WEBHOOK_URL exactly, if set)
//   Events: subscription.created, subscription.updated, invoice.payment_made,
//           invoice.scheduled_charge_failed, refund.created, refund.updated,
//           oauth.authorization.revoked
// One subscription covers PX Fitness's own account and every trainer who connected Square.
import { adminRest, env, fail, json } from './_shared';
import { planStatus, verifySquareSignature } from './_square';

export const config = { runtime: 'edge' };

interface Evt { type: string; merchant_id?: string; data?: { id?: string; object?: Record<string, Record<string, unknown>> } }
const now = () => new Date().toISOString();
const enc = encodeURIComponent;

/** What a Square subscription object means for the member's row. */
export function subUpdate(s: Record<string, unknown>) {
  const st = String(s.status ?? '');
  return {
    status: planStatus(st),
    cancel_at_period_end: !!s.canceled_date && st === 'ACTIVE',
    current_period_end: (s.canceled_date as string) ?? (s.charged_through_date as string) ?? null,
    updated_at: now(),
  };
}

async function patchSub(filter: string, row: Record<string, unknown>) {
  const res = await adminRest(`/subscriptions?${filter}`, { method: 'PATCH', body: JSON.stringify(row) });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
}

export async function handle(evt: Evt) {
  const o = evt.data?.object ?? {};
  switch (evt.type) {
    case 'subscription.created':
    case 'subscription.updated': {
      const s = o.subscription ?? {};
      if (!s.id) return;
      // Matched by subscription id, or by the customer id saved when they subscribed in the app.
      await patchSub(`or=(square_subscription_id.eq.${enc(String(s.id))},square_customer_id.eq.${enc(String(s.customer_id ?? '-'))})`, { square_subscription_id: s.id, ...subUpdate(s) });
      return;
    }
    case 'invoice.payment_made':
    case 'invoice.scheduled_charge_failed': {
      const inv = o.invoice ?? {};
      if (!inv.subscription_id) return;
      const paid = evt.type === 'invoice.payment_made';
      await patchSub(`square_subscription_id=eq.${enc(String(inv.subscription_id))}&status=in.(active,past_due)`, { status: paid ? 'active' : 'past_due', updated_at: now() });
      return;
    }
    case 'refund.created':
    case 'refund.updated': {
      const r = o.refund ?? {};
      if (r.status !== 'COMPLETED' || !r.payment_id) return;
      await adminRest(`/coaching_payments?square_payment_id=eq.${enc(String(r.payment_id))}`, { method: 'PATCH', body: JSON.stringify({ status: 'refunded' }) });
      return;
    }
    case 'oauth.authorization.revoked': {
      // A trainer disconnected PX-Fitness from their Square account.
      if (!evt.merchant_id) return;
      await adminRest(`/coach_payouts?square_merchant_id=eq.${enc(evt.merchant_id)}`, { method: 'PATCH', body: JSON.stringify({ charges_enabled: false, access_cipher: null, refresh_cipher: null, updated_at: now() }) });
      return;
    }
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const raw = await req.text();
  const u = new URL(req.url);
  const url = env('SQUARE_WEBHOOK_URL') || `${u.origin}${u.pathname}`;
  if (!(await verifySquareSignature(raw, req.headers.get('x-square-hmacsha256-signature'), env('SQUARE_WEBHOOK_SIGNATURE_KEY'), url))) return fail('Bad signature', 403);
  try {
    await handle(JSON.parse(raw) as Evt);
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Webhook failed', 500); // Square retries
  }
  return json({ received: true });
}
