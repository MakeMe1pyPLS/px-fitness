// Public settings the in-app Square card form needs (no secrets).
//   POST {}                 → PX Fitness's location (PX Plus)
//   POST { coachId }        → that coach's Square location (paying a trainer)
import { adminRest, env, fail, json } from './_shared';
import { planPriceCents, sqEnv } from './_square';

export const config = { runtime: 'edge' };

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const appId = env('SQUARE_APPLICATION_ID');
  if (!appId) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  const body = await req.json().catch(() => ({}));
  const coachId = String(body?.coachId ?? '');
  if (coachId) {
    if (!/^[0-9a-f-]{36}$/.test(coachId)) return fail('Bad coach', 400);
    const rows = await (await adminRest(`/coach_payouts?select=square_location_id,charges_enabled&coach_id=eq.${coachId}`)).json();
    const r = Array.isArray(rows) ? rows[0] : null;
    if (!r?.charges_enabled || !r.square_location_id) return fail('This coach hasn’t finished setting up payments yet.', 409, 'coach_not_ready');
    return json({ environment: sqEnv(), applicationId: appId, locationId: r.square_location_id });
  }
  if (!env('SQUARE_LOCATION_ID')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  return json({ environment: sqEnv(), applicationId: appId, locationId: env('SQUARE_LOCATION_ID'), priceCents: planPriceCents() });
}
