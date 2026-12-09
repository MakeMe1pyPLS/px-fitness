// Trainers & coaches connect their own Square account (Square sign-in / OAuth).
//   POST { action: 'start' }  → { url }  Square's sign-in page; Square sends them back to /api/square-oauth
//   POST { action: 'status' } → { connected, chargesEnabled }
// PX never sees the trainer's Square password. Tokens are stored encrypted and only the server reads them.
import { adminRest, env, fail, getUser, json } from './_shared';
import { cardLocation, payoutFor, sellerToken, signState, sqBase, SquareError } from './_square';

export const config = { runtime: 'edge' };

// Take payments for the trainer, include PX's cut, and read their business name/locations.
export const SCOPES = ['MERCHANT_PROFILE_READ', 'PAYMENTS_WRITE', 'PAYMENTS_READ', 'PAYMENTS_WRITE_ADDITIONAL_RECIPIENTS'];

export function authorizeUrl(state: string) {
  const q = new URLSearchParams({ client_id: env('SQUARE_APPLICATION_ID'), scope: SCOPES.join(' '), session: 'false', state });
  return `${sqBase()}/oauth2/authorize?${q.toString()}`;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  if (!env('SQUARE_APPLICATION_ID') || !env('SQUARE_APPLICATION_SECRET') || !env('SUPABASE_SERVICE_ROLE_KEY')) return fail('Payments aren’t set up yet.', 503, 'not_configured');
  const user = await getUser(req);
  if (!user) return fail('Sign in first.', 401, 'signed_out');
  const body = await req.json().catch(() => ({}));

  const prof = await (await adminRest(`/social_profiles?select=is_coach&user_id=eq.${user.id}`)).json();
  if (!Array.isArray(prof) || !prof[0]?.is_coach) return fail('Only approved trainers and PX coaches can set up payouts.', 403, 'not_coach');

  if (body?.action === 'status') {
    const p = await payoutFor(user.id);
    if (!p) return json({ connected: false, chargesEnabled: false });
    try {
      const loc = await cardLocation(await sellerToken(p));
      await adminRest(`/coach_payouts?coach_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ square_location_id: loc, charges_enabled: !!loc, updated_at: new Date().toISOString() }) });
      return json({ connected: true, chargesEnabled: !!loc });
    } catch (e) {
      // Token revoked or expired beyond refresh: they need to reconnect.
      await adminRest(`/coach_payouts?coach_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ charges_enabled: false, updated_at: new Date().toISOString() }) });
      return json({ connected: false, chargesEnabled: false, error: e instanceof SquareError ? e.message : undefined });
    }
  }
  return json({ url: authorizeUrl(await signState(user.id)) });
}
