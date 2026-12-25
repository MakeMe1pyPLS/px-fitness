// Calendar files (.ics, RFC 5545) and Google Calendar links for booked sessions.
// Used by the client "Add to calendar" buttons and the owner's calendar feed (api/calendar.ts).
// Pure, no DOM (unit-tested).

export interface CalEvent { uid: string; start: string; end: string; title: string; description?: string; location?: string; status?: 'CONFIRMED' | 'CANCELLED'; url?: string }

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Fold long lines at 75 octets (continuation lines start with a space). */
export function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = []; let cur = '', curLen = 0, limit = 75;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (curLen + n > limit) { out.push(cur); cur = ' '; curLen = 1; limit = 75; }
    cur += ch; curLen += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function buildIcs(events: CalEvent[], opts: { name?: string; now?: string; refreshMinutes?: number } = {}): string {
  const now = stamp(opts.now ?? new Date().toISOString());
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PX Fitness//Bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (opts.name) L.push(`X-WR-CALNAME:${escapeText(opts.name)}`);
  if (opts.refreshMinutes) L.push(`REFRESH-INTERVAL;VALUE=DURATION:PT${opts.refreshMinutes}M`, `X-PUBLISHED-TTL:PT${opts.refreshMinutes}M`);
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}@px-fitness`, `DTSTAMP:${now}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`, `SUMMARY:${escapeText(e.title)}`);
    if (e.description) L.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) L.push(`LOCATION:${escapeText(e.location)}`);
    if (e.url) L.push(`URL:${e.url}`);
    L.push(`STATUS:${e.status ?? 'CONFIRMED'}`);
    if ((e.status ?? 'CONFIRMED') === 'CONFIRMED') L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, 'TRIGGER:-PT1H', 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

export function googleCalendarUrl(e: CalEvent): string {
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${stamp(e.start)}/${stamp(e.end)}`, details: e.description ?? '', location: e.location ?? '' });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}
export function outlookUrl(e: CalEvent): string {
  const p = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: e.title, startdt: new Date(e.start).toISOString(), enddt: new Date(e.end).toISOString(), body: e.description ?? '', location: e.location ?? '' });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${p.toString()}`;
}
