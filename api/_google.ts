// Google Calendar helpers (server only). The refresh token is encrypted with AES-GCM
// (GOOGLE_TOKEN_KEY) before it's stored in owner_calendar, and OAuth "state" is HMAC-signed
// so the callback can trust which owner started the connection.
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_TOKEN_KEY (32 random bytes, base64),
//      optional GOOGLE_REDIRECT_URL (defaults to <site>/api/google-calendar).
import { adminRest, env } from './_shared';

export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.freebusy'];
export const googleConfigured = () => !!(env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET') && env('GOOGLE_TOKEN_KEY'));

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = new TextEncoder();

async function aesKey(raw = env('GOOGLE_TOKEN_KEY')) {
  const k = unb64(raw); if (k.length !== 32) throw new Error('GOOGLE_TOKEN_KEY must be 32 bytes, base64');
  return crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encrypt(text: string, raw?: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(raw), enc.encode(text)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function decrypt(cipher: string, raw?: string): Promise<string> {
  const [v, iv, ct] = cipher.split('.'); if (v !== 'v1') throw new Error('bad cipher');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(raw), unb64(ct)));
}

async function hmac(data: string, raw = env('GOOGLE_TOKEN_KEY')) {
  const key = await crypto.subtle.importKey('raw', unb64(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}
/** state = <ownerId>.<issuedAtSeconds>.<sig> */
export async function signState(ownerId: string, now = Date.now(), raw?: string) { const p = `${ownerId}.${Math.floor(now / 1000)}`; return `${p}.${await hmac(p, raw)}`; }
export async function verifyState(state: string, now = Date.now(), raw?: string): Promise<string | null> {
  const parts = state.split('.'); if (parts.length !== 3) return null;
  const [id, ts, sig] = parts; const want = await hmac(`${id}.${ts}`, raw);
  if (want.length !== sig.length) return null;
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return null;
  if (now / 1000 - Number(ts) > 600) return null; // 10 minutes
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

export const redirectUri = (req: Request) => env('GOOGLE_REDIRECT_URL') || `${new URL(req.url).origin}/api/google-calendar`;

export function authUrl(req: Request, state: string) {
  const p = new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: redirectUri(req), response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

interface Cal { google_refresh_cipher: string | null; google_calendar_id: string; block_busy: boolean; google_email: string | null }
export async function ownerCalendar(): Promise<Cal | null> {
  const r = await adminRest('/owner_calendar?select=google_refresh_cipher,google_calendar_id,block_busy,google_email&id=eq.1');
  const j = await r.json().catch(() => []); return Array.isArray(j) && j[0] ? j[0] : null;
}

/** Fresh access token from the stored refresh token, or null if not connected. */
export async function accessToken(cal?: Cal | null): Promise<string | null> {
  if (!googleConfigured()) return null;
  const c = cal ?? (await ownerCalendar());
  if (!c?.google_refresh_cipher) return null;
  const refresh = await decrypt(c.google_refresh_cipher);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: refresh, grant_type: 'refresh_token' }) });
  if (!r.ok) return null;
  return (await r.json()).access_token ?? null;
}

const gcal = (path: string) => `https://www.googleapis.com/calendar/v3${path}`;

/** Busy intervals from his Google Calendar (only if connected and blocking is on). */
export async function googleBusy(fromIso: string, toIso: string): Promise<{ starts_at: string; ends_at: string }[]> {
  try {
    const cal = await ownerCalendar(); if (!cal?.block_busy) return [];
    const tok = await accessToken(cal); if (!tok) return [];
    const r = await fetch(gcal('/freeBusy'), { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify({ timeMin: fromIso, timeMax: toIso, items: [{ id: cal.google_calendar_id }] }) });
    if (!r.ok) return [];
    const j = await r.json();
    const busy = (j.calendars?.[cal.google_calendar_id]?.busy ?? []) as { start: string; end: string }[];
    return busy.map((b) => ({ starts_at: b.start, ends_at: b.end }));
  } catch { return []; }
}

export interface GEvent { summary: string; description?: string; location?: string; start: string; end: string; bookingId: string }
/** Add a booking to his Google Calendar. Returns the event id, or null (best effort). */
export async function addEvent(e: GEvent): Promise<string | null> {
  try {
    const cal = await ownerCalendar(); const tok = await accessToken(cal); if (!tok || !cal) return null;
    const r = await fetch(gcal(`/calendars/${encodeURIComponent(cal.google_calendar_id)}/events`), { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
      body: JSON.stringify({ summary: e.summary, description: e.description, location: e.location, start: { dateTime: e.start }, end: { dateTime: e.end },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] }, extendedProperties: { private: { pxBooking: e.bookingId } }, source: { title: 'PX Fitness', url: 'https://px-fitness-five.vercel.app' } }) });
    if (!r.ok) return null; return (await r.json()).id ?? null;
  } catch { return null; }
}
export async function removeEvent(eventId: string): Promise<void> {
  try {
    const cal = await ownerCalendar(); const tok = await accessToken(cal); if (!tok || !cal) return;
    await fetch(gcal(`/calendars/${encodeURIComponent(cal.google_calendar_id)}/events/${encodeURIComponent(eventId)}`), { method: 'DELETE', headers: { authorization: `Bearer ${tok}` } });
  } catch { /* best effort */ }
}
