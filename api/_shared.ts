// Shared server helpers for the Vercel functions. Files starting with "_" are
// not exposed as routes.
//
// Environment variables (set in Vercel → Project → Settings → Environment Variables):
//   SUPABASE_URL                public, project API URL
//   SUPABASE_ANON_KEY           public anon key
//   SUPABASE_SERVICE_ROLE_KEY   SECRET: only the payment functions and webhook use it
//   ANTHROPIC_API_KEY           SECRET: for the AI check-in and the food photo scan
//   PX_PRICE_CENTS              optional, PX Plus monthly price, defaults to 2500 ($25.00)
//   Square variables: see api/_square.ts

export const env = (k: string) => (typeof process !== 'undefined' ? process.env[k] : undefined) ?? '';

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const fail = (error: string, status: number, code = '') => json({ error, code }, status);

/** Verify the caller's Supabase token by asking Supabase who it belongs to. */
export async function getUser(req: Request): Promise<{ id: string; email: string; token: string } | null> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token || !env('SUPABASE_URL')) return null;
  const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: env('SUPABASE_ANON_KEY'), authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json();
  return u?.id ? { id: u.id, email: u.email ?? '', token } : null;
}

/** Service-role REST call. Bypasses row-level security, so only use it for server-owned tables. */
export async function adminRest(path: string, init: RequestInit = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  return fetch(`${env('SUPABASE_URL')}/rest/v1${path}`, {
    ...init,
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(init.headers as Record<string, string>) },
  });
}

/** Only redirect back to our own site. */
export function safeReturn(req: Request, returnTo: unknown): string {
  const origin = new URL(req.url).origin;
  try {
    const u = new URL(String(returnTo || origin));
    return u.origin === origin ? u.origin + u.pathname : origin + '/';
  } catch { return origin + '/'; }
}
