// Connect / disconnect the owner's Google Calendar.
//   POST { action: 'start' }       (owner, Bearer token) → { url } to send the browser to Google
//   GET  ?code=…&state=…           Google redirects here; stores the encrypted refresh token, then back to the dashboard
//   POST { action: 'disconnect' }  (owner) → revokes at Google and forgets the token
import { adminRest, env, fail, getUser, json } from './_shared';
import { authUrl, decrypt, encrypt, googleConfigured, ownerCalendar, redirectUri, signState, verifyState } from './_google';

export const config = { runtime: 'edge' };

async function isOwner(uid: string) {
  const r = await adminRest(`/staff?select=role&user_id=eq.${uid}&role=eq.owner`); const j = await r.json().catch(() => []);
  return Array.isArray(j) && j.length > 0;
}
const back = (req: Request, status: string) => Response.redirect(`${new URL(req.url).origin}/?google=${status}#owner`, 302);

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const u = new URL(req.url);
    if (u.searchParams.get('error')) return back(req, 'cancelled');
    const code = u.searchParams.get('code'), state = u.searchParams.get('state');
    if (!code || !state || !googleConfigured()) return back(req, 'error');
    const owner = await verifyState(state);
    if (!owner || !(await isOwner(owner))) return back(req, 'error');
    const t = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), redirect_uri: redirectUri(req), grant_type: 'authorization_code' }) });
    if (!t.ok) return back(req, 'error');
    const tok = await t.json();
    if (!tok.refresh_token) return back(req, 'error');
    let email: string | null = null;
    try { const p = JSON.parse(atob(String(tok.id_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); email = p.email ?? null; } catch { /* optional */ }
    await adminRest('/owner_calendar?id=eq.1', { method: 'PATCH', body: JSON.stringify({ google_refresh_cipher: await encrypt(tok.refresh_token), google_email: email, google_connected_at: new Date().toISOString(), updated_at: new Date().toISOString() }) });
    return back(req, 'connected');
  }
  if (req.method !== 'POST') return fail('Method not allowed', 405);
  const user = await getUser(req);
  if (!user || !(await isOwner(user.id))) return fail('Owner only.', 403, 'forbidden');
  const body = await req.json().catch(() => ({}));
  if (body?.action === 'start') {
    if (!googleConfigured()) return fail('Google Calendar isn’t set up yet. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_TOKEN_KEY in Vercel.', 503, 'not_configured');
    return json({ url: authUrl(req, await signState(user.id)) });
  }
  if (body?.action === 'disconnect') {
    const cal = await ownerCalendar();
    if (cal?.google_refresh_cipher) { try { await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(await decrypt(cal.google_refresh_cipher))}`, { method: 'POST' }); } catch { /* still forget it */ } }
    await adminRest('/owner_calendar?id=eq.1', { method: 'PATCH', body: JSON.stringify({ google_refresh_cipher: null, google_email: null, google_connected_at: null, updated_at: new Date().toISOString() }) });
    return json({ ok: true });
  }
  return fail('Unknown action', 400);
}
