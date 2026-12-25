// Times he's busy in Google Calendar (start/end only, no details), so they can't be booked.
// Public like booked_slots: it reveals only that a time is taken. Empty when not connected.
import { googleBusy } from './_google';

export const config = { runtime: 'edge' };

export default async function handler(): Promise<Response> {
  const from = new Date().toISOString(), to = new Date(Date.now() + 91 * 864e5).toISOString();
  const busy = await googleBusy(from, to);
  return new Response(JSON.stringify({ busy }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=120, s-maxage=120' } });
}
