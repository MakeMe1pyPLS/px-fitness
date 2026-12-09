// Square helpers for the Vercel functions (edge runtime: fetch + WebCrypto, no SDK).
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   SQUARE_ENVIRONMENT            "sandbox" (default) or "production"
//   SQUARE_APPLICATION_ID         public: from the Square Developer app (Credentials)
//   SQUARE_APPLICATION_SECRET     SECRET: the app's OAuth "Application secret"
//   SQUARE_ACCESS_TOKEN           SECRET: the app's access token for PX Fitness's own Square account (PX Plus)
//   SQUARE_LOCATION_ID            public: PX Fitness's Square location that PX Plus is billed to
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
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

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

// ── OAuth state: proves the callback belongs to the PX user who started it ──
export async function signState(userId: string, now = Date.now()) {
  const body = `${userId}.${now}`;
  const sig = (await hmacB64(env('SQUARE_APPLICATION_SECRET'), `px-oauth|${body}`)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c] as string);
  return `${body}.${sig}`;
}
export async function readState(state: string, now = Date.now(), maxAgeMs = 15 * 60_000): Promise<string | null> {
  const [userId, ts, sig] = String(state || '').split('.');
  if (!userId || !ts || !sig || !/^[0-9a-f-]{36}$/.test(userId)) return null;
  if (!(now - Number(ts) >= 0 && now - Number(ts) <= maxAgeMs)) return null;
  const expect = (await signState(userId, Number(ts))).split('.')[2];
  return sameText(sig, expect) ? userId : null;
}

// ── token encryption at rest (AES-GCM, key derived from the app secret) ──
async function tokenKey() {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`px-square-tokens|${env('SQUARE_APPLICATION_SECRET')}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(), new TextEncoder().encode(plain));
  return `v1:${b64(iv)}:${b64(ct)}`;
}
export async function unseal(cipher: string) {
  const [v, iv, ct] = String(cipher || '').split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('bad token');
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await tokenKey(), unb64(ct));
  return new TextDecoder().decode(out);
}

// ── seller (trainer/coach) tokens ──────────────────────────────────────────
export interface Payout { coach_id: string; square_merchant_id: string; square_location_id: string | null; access_cipher: string; refresh_cipher: string; token_expires_at: string | null; charges_enabled: boolean }

export async function payoutFor(coachId: string): Promise<Payout | null> {
  const rows = await (await adminRest(`/coach_payouts?select=*&coach_id=eq.${coachId}`)).json();
  return Array.isArray(rows) && rows[0]?.access_cipher ? (rows[0] as Payout) : null;
}

export async function obtainToken(grant: { code: string } | { refresh_token: string }) {
  return square<{ access_token: string; refresh_token: string; expires_at: string; merchant_id: string }>('/oauth2/token', {
    client_id: env('SQUARE_APPLICATION_ID'),
    client_secret: env('SQUARE_APPLICATION_SECRET'),
    ...('code' in grant ? { code: grant.code, grant_type: 'authorization_code' } : { refresh_token: grant.refresh_token, grant_type: 'refresh_token' }),
  }, { token: '' });
}

/** The trainer's access token, refreshed when it's within 7 days of expiring (Square tokens last 30). */
export async function sellerToken(p: Payout, now = Date.now()): Promise<string> {
  const exp = p.token_expires_at ? Date.parse(p.token_expires_at) : 0;
  if (exp - now > 7 * 864e5) return unseal(p.access_cipher);
  const t = await obtainToken({ refresh_token: await unseal(p.refresh_cipher) });
  await adminRest(`/coach_payouts?coach_id=eq.${p.coach_id}`, { method: 'PATCH', body: JSON.stringify({ access_cipher: await seal(t.access_token), token_expires_at: t.expires_at, updated_at: new Date().toISOString() }) });
  return t.access_token;
}

/** First active location that can take card payments. */
export async function cardLocation(token: string): Promise<string | null> {
  const r = await square<{ locations?: { id: string; status: string; capabilities?: string[] }[] }>('/v2/locations', null, { token });
  const ok = (r.locations ?? []).find((l) => l.status === 'ACTIVE' && (l.capabilities ?? []).includes('CREDIT_CARD_PROCESSING'));
  return ok?.id ?? null;
}

// ── PX's cut ───────────────────────────────────────────────────────────────
export const feeFor = (priceCents: number, bps: number) => Math.max(0, Math.min(Math.round((priceCents * Math.min(3000, Math.max(0, bps))) / 10000), priceCents - 50));

/** PX's cut in cents for this sale: only independent trainers pay it. */
export async function platformFee(coachId: string, priceCents: number): Promise<number> {
  const role = await (await adminRest(`/staff?select=role&user_id=eq.${coachId}`)).json();
  if (!Array.isArray(role) || role[0]?.role !== 'trainer') return 0;
  const st = await (await adminRest('/platform_settings?select=fee_bps')).json();
  return feeFor(priceCents, Array.isArray(st) ? Number(st[0]?.fee_bps) || 0 : 0);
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
