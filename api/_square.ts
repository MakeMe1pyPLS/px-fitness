// Square helpers for the Vercel functions (edge runtime: fetch + WebCrypto, no SDK).
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   SQUARE_ENVIRONMENT            "sandbox" (default) or "production"
//   SQUARE_APPLICATION_ID         public: from the Square Developer app (Credentials)
//   SQUARE_ACCESS_TOKEN           SECRET: the app's access token for PX Fitness's own Square account
//   SQUARE_LOCATION_ID            public: PX Fitness's Square location (PX Plus and coaching payments)
//   SQUARE_WEBHOOK_SIGNATURE_KEY  SECRET: from the app's webhook subscription
//   SQUARE_WEBHOOK_URL            optional: the exact notification URL (defaults to <site>/api/square-webhook)
import { adminRest, env } from './_shared';

export const SQ_VERSION = '2026-11-18';
export const sqBase = () => (env('SQUARE_ENVIRONMENT') === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com');
export const sqEnv = () => (env('SQUARE_ENVIRONMENT') === 'production' ? 'production' : 'sandbox');

export class SquareError extends Error {
  constructor(message: string, public status: number, public code = '') { super(message); }
}

/** Call the Square API. Throws SquareError with Square's own message on failure. */
export async function square<T = Record<string, unknown>>(path: string, body: unknown = null, opts: { method?: string; token?: string } = {}): Promise<T> {
  const res = await fetch(sqBase() + path, {
    method: opts.method ?? (body === null ? 'GET' : 'POST'),
    headers: { 'Square-Version': SQ_VERSION, authorization: `Bearer ${opts.token ?? env('SQUARE_ACCESS_TOKEN')}`, 'content-type': 'application/json' },
    body: body === null ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (data?.errors ?? [])[0] ?? {};
    throw new SquareError(friendly(e.code, e.detail), res.status, String(e.code ?? ''));
  }
  return data as T;
}

/** Turn Square's error codes into words a member understands. */
export function friendly(code?: string, detail?: string): string {
  const m: Record<string, string> = {
    CARD_DECLINED: 'Your card was declined. Try another card.',
    GENERIC_DECLINE: 'Your card was declined. Try another card.',
    INSUFFICIENT_FUNDS: 'Your card was declined for insufficient funds.',
    CVV_FAILURE: 'The security code (CVV) didn’t match. Check it and try again.',
    ADDRESS_VERIFICATION_FAILURE: 'The ZIP code didn’t match your card. Check it and try again.',
    INVALID_EXPIRATION: 'That expiration date isn’t valid.',
    EXPIRED_CARD: 'That card has expired.',
    INVALID_CARD: 'That card number isn’t valid.',
    CARD_NOT_SUPPORTED: 'That card type isn’t supported. Try another card.',
    VERIFY_CVV_FAILURE: 'The security code (CVV) didn’t match.',
    VERIFY_AVS_FAILURE: 'The ZIP code didn’t match your card.',
    UNAUTHORIZED: 'This Square connection has expired. Reconnect Square.',
    ACCESS_TOKEN_EXPIRED: 'This Square connection has expired. Reconnect Square.',
    ACCESS_TOKEN_REVOKED: 'This Square connection was removed. Reconnect Square.',
  };
  return m[code ?? ''] ?? (detail ? `Square: ${detail}` : 'Square couldn’t complete that. Try again.');
}

export const money = (cents: number) => ({ amount: Math.round(cents), currency: 'USD' });
export const idem = () => crypto.randomUUID();

// ── webhook signature: base64 HMAC-SHA256 over (notification URL + raw body) ──
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function hmacB64(key: string, payload: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(payload)));
}

export async function verifySquareSignature(rawBody: string, header: string | null, key: string, notificationUrl: string): Promise<boolean> {
  if (!header || !key || !notificationUrl) return false;
  return sameText(header, await hmacB64(key, notificationUrl + rawBody));
}

// ── PX Plus ────────────────────────────────────────────────────────────────
/** Square subscription status → the status the app and database use. */
export function planStatus(sq: string, invoiceFailed = false): string {
  if (invoiceFailed) return 'past_due';
  return ({ ACTIVE: 'active', PENDING: 'active', PAUSED: 'paused', CANCELED: 'canceled', DEACTIVATED: 'canceled' } as Record<string, string>)[sq] ?? 'none';
}

export const planPriceCents = () => Number(env('PX_PRICE_CENTS') || 2500);

/** The PX Plus monthly plan variation in PX Fitness's Square catalog; created on first use. */
export async function planVariationId(): Promise<string> {
  const rows = await (await adminRest('/platform_settings?select=square_plan_variation_id')).json();
  const have = Array.isArray(rows) ? rows[0]?.square_plan_variation_id : null;
  if (have) return have;
  const r = await square<{ id_mappings?: { client_object_id: string; object_id: string }[] }>('/v2/catalog/batch-upsert', {
    idempotency_key: idem(),
    batches: [{ objects: [{
      type: 'SUBSCRIPTION_PLAN', id: '#pxplus',
      subscription_plan_data: { name: 'PX Plus', subscription_plan_variations: [{
        type: 'SUBSCRIPTION_PLAN_VARIATION', id: '#pxplus-monthly',
        subscription_plan_variation_data: { name: 'PX Plus monthly', phases: [{ cadence: 'MONTHLY', ordinal: 0, pricing: { type: 'STATIC', price: money(planPriceCents()) } }] },
      }] },
    }] }],
  });
  const id = (r.id_mappings ?? []).find((m) => m.client_object_id === '#pxplus-monthly')?.object_id;
  if (!id) throw new SquareError('Couldn’t create the PX Plus plan in Square.', 502);
  await adminRest('/platform_settings?id=eq.true', { method: 'PATCH', body: JSON.stringify({ square_plan_variation_id: id }) });
  return id;
}
