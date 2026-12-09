// Square sends trainers back here after they sign in and approve PX-Fitness.
// Set this exact URL as the OAuth "Redirect URL" in the Square Developer app:
//   https://<your-site>/api/square-oauth
import { adminRest, env } from './_shared';
import { cardLocation, obtainToken, readState, seal } from './_square';

export const config = { runtime: 'edge' };

const back = (req: Request, result: string) => Response.redirect(`${new URL(req.url).origin}/?payouts=${result}#friends`, 302);

export default async function handler(req: Request): Promise<Response> {
  const u = new URL(req.url);
  if (u.searchParams.get('error')) return back(req, 'cancel'); // they tapped Deny
  const code = u.searchParams.get('code') ?? '';
  const userId = await readState(u.searchParams.get('state') ?? '');
  if (!code || !userId || !env('SQUARE_APPLICATION_SECRET')) return back(req, 'error');
  try {
    const prof = await (await adminRest(`/social_profiles?select=is_coach&user_id=eq.${userId}`)).json();
    if (!Array.isArray(prof) || !prof[0]?.is_coach) return back(req, 'error');
    const t = await obtainToken({ code });
    const loc = await cardLocation(t.access_token);
    const row = {
      coach_id: userId, square_merchant_id: t.merchant_id, square_location_id: loc,
      access_cipher: await seal(t.access_token), refresh_cipher: await seal(t.refresh_token),
      token_expires_at: t.expires_at, charges_enabled: !!loc, updated_at: new Date().toISOString(),
    };
    // One Square account belongs to one PX coach: drop any older link to the same Square account.
    await adminRest(`/coach_payouts?square_merchant_id=eq.${encodeURIComponent(t.merchant_id)}&coach_id=neq.${userId}`, { method: 'DELETE' });
    const res = await adminRest('/coach_payouts?on_conflict=coach_id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(row) });
    if (!res.ok) return back(req, 'error');
    return back(req, loc ? 'done' : 'refresh');
  } catch {
    return back(req, 'error');
  }
}
