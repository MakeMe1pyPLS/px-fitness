// Public settings the in-app Square card form needs (no secrets).
// Every payment (PX Plus and coaching sessions) goes to PX Fitness's own Square location.
import { env, fail, json } from './_shared';
import { planPriceCents, sqEnv } from './_square';

export const config = { runtime: 'edge' };

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const appId = env('SQUARE_APPLICATION_ID');
  if (!appId || !env('SQUARE_LOCATION_ID')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  return json({ environment: sqEnv(), applicationId: appId, locationId: env('SQUARE_LOCATION_ID'), priceCents: planPriceCents() });
}
