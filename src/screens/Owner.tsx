// PX owner only: members, earnings and announcements every user sees. The database refuses all of this for anyone who isn't the owner.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { refreshAnnouncements } from '../components/Marquee';
import { Switch, cloud, social, useSocial, useToast, type Route } from '../components/core';
import { Reveal } from '../components/motion';
import { OwnerBookings, whenLabel } from './Booking';
import { calendarStatus, feedUrl, googleDisconnect, googleStart, loadSchedule, ownerBookings, ownerNewMembers, ownerRevenue, rotateFeed, setBlockBusy, type CalStatus, type OwnerBooking, type Schedule, type WeekRevenue } from '../lib/bookingCloud';
import { dayLabel, localDay, minutesLabel, timeLabel } from '../lib/booking';
import { clientStatus } from '../lib/clientProgress';
import { toDateKey } from '../lib/dates';
import { EASE, play } from '../lib/frames';
import { CLOUD } from '../config';
import { OwnerClients } from './OwnerClients';
import { money, ROLE_BADGE, type Announcement, type CoachShare } from '../lib/social';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

export function OwnerButton({ go }: { go: (r: Route) => void }) {
  const s = useSocial();
  if (s.role !== 'owner') return null;
  return (
    <button className="card card-press owner-entry" onClick={() => go('owner')} data-testid="owner-open">
      <span className="grow" style={{ textAlign: 'left' }}><span className="role-badge role-owner">{ROLE_BADGE.owner}</span><b style={{ display: 'block', marginTop: 6 }}>Owner dashboard</b><span className="small muted">Today, bookings, clients, revenue and calendar</span></span>
      <span aria-hidden className="muted">›</span>
    </button>
  );
}

interface ClientRow { client_id: string; display_name: string | null; share_checkins: boolean; client_shared: CoachShare; linked_at: string; updated_at: string }

/** Full-screen owner dashboard. The database refuses all of this for anyone but the owner. */
export function OwnerDashboard({ go }: { go: (r: Route) => void }) {
  const s = useSocial();
  const toast = useToast();
  const [bookings, setBookings] = useState<OwnerBooking[] | null>(null);
  const [sch, setSch] = useState<Schedule | null>(null);
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [rev, setRev] = useState<WeekRevenue[] | null>(null);
  const [newMembers, setNewMembers] = useState<number | null>(null);
  const reload = useCallback(() => {
    void social.refreshOwner();
    ownerBookings(cloud).then(setBookings).catch(() => setBookings([]));
    loadSchedule(cloud).then(setSch).catch(() => undefined);
    (cloud.req('/rest/v1/rpc/owner_clients', { method: 'POST', body: '{}' }) as Promise<ClientRow[]>).then((r) => setClients(Array.isArray(r) ? r : [])).catch(() => setClients([]));
    ownerRevenue(cloud, 12).then(setRev).catch(() => setRev([]));
    ownerNewMembers(cloud, 7).then(setNewMembers).catch(() => setNewMembers(null));
  }, []);
  useEffect(() => { if (s.role === 'owner') reload(); }, [s.role, reload]);
  useEffect(() => { // back from Google Calendar
    const g = new URLSearchParams(location.search).get('google');
    if (!g) return;
    toast(g === 'connected' ? 'Google Calendar connected. New bookings will show up there.' : g === 'cancelled' ? 'Google Calendar wasn’t connected.' : 'Couldn’t connect Google Calendar. Try again.');
    history.replaceState(null, '', location.pathname + location.hash);
  }, [toast]);

  if (s.role !== 'owner') return (
    <main className="page"><h1 className="page-title display">Owner dashboard</h1><p className="muted">This page is only for the PX Fitness owner.</p><button className="btn btn-outline" onClick={() => go('home')}>Back home</button></main>
  );
  const st = s.owner?.stats;
  const tz = sch?.settings.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todayKey = localDay(Date.now(), tz).day;
  const upcoming = (bookings ?? []).filter((b) => b.status === 'confirmed' && Date.parse(b.ends_at) > Date.now());
  const today = upcoming.filter((b) => localDay(Date.parse(b.starts_at), tz).day === todayKey);
  const today0 = clientStatusList(clients);
  const nudge = today0.filter((c) => c.status.state === 'quiet' || c.status.state === 'slipping');
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const plusMonthly = (st?.plus_members ?? 0) * CLOUD.plan.priceCents;

  return (
    <main className="page owner-page" data-testid="owner-dashboard">
      <header className="owner-head">
        <div>
          <span className="role-badge role-owner">{ROLE_BADGE.owner}</span>
          <h1 className="display owner-hello">{hello}, Coach.</h1>
          <p className="small muted" style={{ margin: 0 }}>{new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={reload} data-testid="owner-refresh">Refresh</button>
      </header>

      <section className="owner-kpis" data-testid="owner-business">
        {!st ? <div className="skeleton" style={{ height: 96, gridColumn: '1 / -1' }} aria-busy="true" /> : <>
          <Kpi i={0} value={String(st.plus_members)} label="PX Plus members" sub={st.plus_ending ? `${st.plus_ending} ending` : undefined} testId="owner-plus" />
          <Kpi i={1} value={money(plusMonthly)} label="PX Plus / month" sub="estimate, before fees" />
          <Kpi i={2} value={money(st.coaching_30d_cents)} label="Coaching, 30 days" sub={`${st.payments_30d} payment${st.payments_30d === 1 ? '' : 's'}`} testId="owner-coaching" />
          <Kpi i={3} value={String(st.upcoming_sessions)} label="Sessions booked" sub="coming up" />
          <Kpi i={4} value={String(st.clients)} label="Coaching clients" sub={nudge.length ? `${nudge.length} need a nudge` : 'all on track'} />
          <Kpi i={5} value={newMembers == null ? '–' : String(newMembers)} label="New members" sub={`last 7 days · ${st.members} total`} />
        </>}
      </section>

      <div className="owner-grid">
        <section className="card stack owner-today" data-testid="owner-today">
          <h2 className="eyebrow">Today at a glance</h2>
          {!bookings ? <div className="skeleton" style={{ height: 80 }} /> : today.length === 0
            ? <p className="small muted" style={{ margin: 0 }}>No sessions today.{upcoming[0] ? ` Next: ${whenLabel(upcoming[0].starts_at, tz)} with ${upcoming[0].client_name || 'a member'}.` : ''}</p>
            : today.map((b) => (
              <div key={b.id} className="today-row" data-live={Date.parse(b.starts_at) <= Date.now() || undefined}>
                <b className="tnum">{timeLabel(Date.parse(b.starts_at), tz)}</b>
                <span className="grow">{b.client_name || 'Member'}{b.note && <span className="small muted" style={{ display: 'block' }}>“{b.note}”</span>}</span>
                {b.client_email && <a className="small" href={`mailto:${b.client_email}`}>Email</a>}
              </div>
            ))}
          <div className="today-split">
            <div><b className="tnum">{nudge.length}</b><span className="small muted">client{nudge.length === 1 ? '' : 's'} to nudge</span>{nudge.slice(0, 3).map((c) => <span key={c.client_id} className="small" style={{ display: 'block' }}>· {c.display_name || 'Member'}: {c.status.reasons[0]}</span>)}</div>
            <div><b className="tnum">{newMembers ?? '–'}</b><span className="small muted">new member{newMembers === 1 ? '' : 's'} this week</span></div>
          </div>
        </section>

        <RevenueChart rev={rev} plusMonthly={plusMonthly} />
      </div>

      <WeekCalendar bookings={upcoming} sch={sch} />
      <MessageClients clients={clients} />

      <div className="owner-grid">
        <section className="card stack"><OwnerClients /></section>
        <section className="card stack"><OwnerBookings /></section>
      </div>
      <section className="card stack"><AnnouncementsAdmin list={s.owner?.announcements ?? []} /></section>
      <Integrations />
    </main>
  );
}

function clientStatusList(rows: ClientRow[] | null) {
  const today = toDateKey(new Date());
  return (rows ?? []).map((r) => ({ ...r, status: clientStatus(r.client_shared ?? {}, today) }));
}

function Kpi({ i, value, label, sub, testId }: { i: number; value: string; label: string; sub?: string; testId?: string }) {
  return <Reveal i={i} className="kpi"><b className="tnum" data-testid={testId}>{value}</b><span className="kpi-label">{label}</span>{sub && <span className="kpi-sub">{sub}</span>}</Reveal>;
}

function RevenueChart({ rev, plusMonthly }: { rev: WeekRevenue[] | null; plusMonthly: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { if (rev?.length && ref.current) play(ref.current, [{ target: '.rev-bar', frames: [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], dur: 0.6, at: 0, stagger: 0.04, ease: EASE.out }]); }, [rev]);
  const max = Math.max(1, ...(rev ?? []).map((w) => w.cents));
  const total = (rev ?? []).reduce((n, w) => n + w.cents, 0);
  const shown = hover != null && rev ? rev[hover] : null;
  return (
    <section className="card stack" data-testid="owner-revenue">
      <div className="row-between"><h2 className="eyebrow">Revenue · last 12 weeks</h2><b className="tnum">{money(total)}</b></div>
      {!rev ? <div className="skeleton" style={{ height: 140 }} /> : (
        <div ref={ref} className="rev-chart" onMouseLeave={() => setHover(null)} role="img" aria-label={`Paid revenue by week, ${money(total)} total over 12 weeks`}>
          {rev.map((w, k) => (
            <button key={w.week_start} className="rev-col" onMouseEnter={() => setHover(k)} onFocus={() => setHover(k)} onClick={() => setHover(k)} aria-label={`Week of ${dayLabel(w.week_start)}: ${money(w.cents)}`}>
              <span className="rev-bar" data-on={hover === k || undefined} style={{ height: `${Math.max(2, (w.cents / max) * 100)}%` }} />
            </button>
          ))}
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>{shown ? <>Week of {dayLabel(shown.week_start)}: <b>{money(shown.cents)}</b> from {shown.payments} payment{shown.payments === 1 ? '' : 's'}.</> : <>Sessions and coaching paid through Square. PX Plus adds about <b>{money(plusMonthly)}</b>/month on top (members × {CLOUD.plan.priceLabel.split('/')[0]}, estimate before fees).</>}</p>
    </section>
  );
}

function WeekCalendar({ bookings, sch }: { bookings: OwnerBooking[]; sch: Schedule | null }) {
  const tz = sch?.settings.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const start = localDay(Date.now(), tz).day;
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(start + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10));
  return (
    <section className="card stack" data-testid="owner-week">
      <div className="row-between"><h2 className="eyebrow">This week</h2><span className="small muted">{bookings.filter((b) => days.includes(localDay(Date.parse(b.starts_at), tz).day)).length} sessions</span></div>
      <div className="week-cal">
        {days.map((d, i) => {
          const wd = new Date(d + 'T12:00:00Z').getUTCDay();
          const hrs = (sch?.hours ?? []).filter((h) => h.weekday === wd);
          const off = sch?.daysOff.includes(d);
          const list = bookings.filter((b) => localDay(Date.parse(b.starts_at), tz).day === d);
          return (
            <div key={d} className="week-day" data-today={i === 0 || undefined} data-testid="week-day">
              <span className="week-dow">{i === 0 ? 'Today' : dayLabel(d).split(',')[0]}</span>
              <span className="week-hours">{off ? 'Day off' : hrs.length ? hrs.map((h) => `${minutesLabel(h.start_min).replace(':00', '')}–${minutesLabel(h.end_min % 1440).replace(':00', '')}`).join(', ') : 'No hours'}</span>
              {list.map((b) => <div key={b.id} className="week-slot"><b className="tnum">{timeLabel(Date.parse(b.starts_at), tz)}</b><span>{b.client_name || 'Member'}</span></div>)}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const TEMPLATES = [
  { label: 'Missed you', text: 'Hey! Haven’t seen a workout from you this week. Even a short one counts. Want me to adjust your plan?' },
  { label: 'Great work', text: 'Great work this week. You’re building real momentum, keep it going!' },
  { label: 'Session reminder', text: 'Quick reminder about our 1:1 session. Bring water and come ready to work!' },
  { label: 'Check in', text: 'How are you feeling this week? Anything I should know before your next workout?' },
];
function MessageClients({ clients }: { clients: ClientRow[] | null }) {
  const s = useSocial();
  const toast = useToast();
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = clientStatusList(clients);
  useEffect(() => { if (!to && list.length) setTo(list[0].client_id); }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const sent = s.notes.filter((n) => n.coach_id === s.me?.user_id).slice(0, 4);
  const name = (id: string) => list.find((c) => c.client_id === id)?.display_name || 'Member';
  return (
    <section className="card stack" data-testid="owner-message">
      <h2 className="eyebrow">Message a client</h2>
      {!clients ? <div className="skeleton" style={{ height: 80 }} /> : list.length === 0 ? <p className="small muted" style={{ margin: 0 }}>No coaching clients yet. Members connect with you from Friends using your coach code.</p> : <>
        <div className="field"><label className="label" htmlFor="msg-to">To</label>
          <select id="msg-to" className="input" value={to} onChange={(e) => setTo(e.target.value)} data-testid="msg-to">
            {list.map((c) => <option key={c.client_id} value={c.client_id}>{c.display_name || 'Member'}{c.status.state === 'quiet' || c.status.state === 'slipping' ? ' (needs a nudge)' : ''}</option>)}
          </select></div>
        <div className="row wrap" style={{ gap: 6 }}>{TEMPLATES.map((t) => <button key={t.label} className="chip" onClick={() => setText(t.text)}>{t.label}</button>)}</div>
        <textarea className="input" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note. They’ll see it in their app." data-testid="msg-text" />
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={!to || !text.trim() || busy} data-testid="msg-send"
          onClick={async () => { setBusy(true); try { await social.addNote(to, text); setText(''); toast(`Sent to ${name(to)}.`); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); } }}>{busy ? 'Sending…' : 'Send'}</button>
        <p className="small muted" style={{ margin: 0 }}>They see it under Friends → Notes from your coach.</p>
        {sent.length > 0 && <details className="small"><summary>Recently sent</summary>{sent.map((n) => <p key={n.id} style={{ margin: '6px 0' }}><b>{name(n.client_id)}:</b> {n.body.length > 90 ? n.body.slice(0, 90) + '…' : n.body}</p>)}</details>}
      </>}
    </section>
  );
}

function Integrations() {
  const toast = useToast();
  const [cal, setCal] = useState<CalStatus | null>(null);
  const [sq, setSq] = useState<{ environment?: string; applicationId?: string; locationId?: string; demo?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { calendarStatus(cloud).then(setCal).catch(() => setCal(null)); fetch('/api/square-config').then((r) => (r.ok ? r.json() : null)).then(setSq).catch(() => setSq(null)); }, []);
  useEffect(load, [load]);
  const url = cal ? feedUrl(cal.feed_token) : '';
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Calendar link copied'); } catch { toast('Copy isn’t available here; press and hold the link to copy it.'); } };
  const sqOn = !!(sq?.applicationId && sq?.locationId);
  return (
    <section className="card stack" data-testid="owner-integrations">
      <h2 className="eyebrow">Integrations</h2>
      <div className="integ">
        <div className="integ-head"><b>Square payments</b><span className={`integ-pill ${sqOn ? 'on' : ''}`}>{sq?.demo ? 'Demo' : sqOn ? `Connected${sq?.environment === 'sandbox' ? ' · test mode' : ''}` : 'Not set up'}</span></div>
        <p className="small muted">PX Plus, 1:1 bookings and coaching all pay into your Square account. {sqOn ? 'See payouts and fees in your Square Dashboard.' : 'Add the Square keys in Vercel to turn payments on.'}</p>
      </div>

      <div className="integ">
        <div className="integ-head"><b>Calendar feed</b><span className={`integ-pill ${cal ? 'on' : ''}`}>{cal ? 'Ready' : '…'}</span></div>
        <p className="small muted">Your bookings in Google, Apple or Outlook Calendar. They update on their own (calendar apps refresh every few hours; Google can take up to a day).</p>
        {cal && <>
          <div className="feed-url"><code data-testid="feed-url">{url}</code><button className="btn btn-outline btn-sm" onClick={copy}>Copy</button></div>
          <div className="row wrap" style={{ gap: 8 }}>
            <a className="btn btn-outline btn-sm" href={url.replace(/^https?:/, 'webcal:')}>Add to Apple Calendar</a>
            <a className="btn btn-outline btn-sm" href={`https://calendar.google.com/calendar/u/0/r/settings/addbyurl?cid=${encodeURIComponent(url.replace(/^https?:/, 'webcal:'))}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => { if (!confirm('Make a new link? The old one stops working, so you’ll need to re-add it in your calendar apps.')) return; setBusy(true); try { await rotateFeed(cloud); load(); toast('New calendar link made'); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); } }}>New link</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>Keep this link private: anyone with it can see your bookings (client names and notes).</p>
        </>}
      </div>

      <div className="integ">
        <div className="integ-head"><b>Google Calendar (two-way)</b><span className={`integ-pill ${cal?.google_connected ? 'on' : ''}`}>{cal?.google_connected ? 'Connected' : 'Not connected'}</span></div>
        <p className="small muted">New bookings are added to your Google Calendar right away, and times you’re busy there can’t be booked.</p>
        {cal?.google_connected ? <>
          <p className="small" style={{ margin: 0 }}>Connected as <b>{cal.google_email ?? 'your Google account'}</b>.</p>
          <Switch label="Block times I’m busy in Google Calendar" checked={cal.block_busy} onChange={async (v) => { try { await setBlockBusy(cloud, v); setCal({ ...cal, block_busy: v }); } catch (e) { toast(errMsg(e)); } }} />
          <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={async () => { setBusy(true); try { await googleDisconnect(cloud); load(); toast('Google Calendar disconnected'); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); } }}>Disconnect</button>
        </> : <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} disabled={busy} data-testid="google-connect" onClick={async () => { setBusy(true); try { const r = await googleStart(cloud); location.href = r.url; } catch (e) { toast(errMsg(e)); setBusy(false); } }}>Connect Google Calendar</button>}
      </div>
      <p className="small muted" style={{ margin: 0 }}>More integrations can plug in here.</p>
    </section>
  );
}

function AnnouncementsAdmin({ list }: { list: Announcement[] }) {
  const toast = useToast();
  const [f, setF] = useState({ message: '', link: '', style: 'marquee' as 'marquee' | 'card', days: 7 as number | null });
  const [busy, setBusy] = useState(false);
  const now = new Date().toISOString();
  const live = (a: Announcement) => a.active && a.starts_at <= now && (!a.ends_at || a.ends_at > now);
  return (
    <section className="stack" data-testid="owner-announce">
      <h3 className="eyebrow">Announcements</h3>
      <p className="small muted">Everyone using the app sees these, signed in or not. A scrolling banner runs across the top of every screen; a card shows on Home.</p>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try { await social.postAnnouncement(f); void refreshAnnouncements(); toast('Posted for everyone'); setF({ ...f, message: '', link: '' }); } catch (e2) { toast(errMsg(e2)); }
        setBusy(false);
      }}>
        <div className="field"><label className="label" htmlFor="an-m">Message <span className="muted">({140 - f.message.length} left)</span></label><input id="an-m" className="input" maxLength={140} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="PX Saturday at Farquhar Park, 9 AM. All levels!" data-testid="an-message" /></div>
        <div className="field"><label className="label" htmlFor="an-l">Link <span className="muted">(optional)</span></label><input id="an-l" className="input" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://… or #friends" data-testid="an-link" /></div>
        <div className="seg" role="group" aria-label="Style"><button type="button" aria-pressed={f.style === 'marquee'} onClick={() => setF({ ...f, style: 'marquee' })} data-testid="an-marquee">Marquee banner</button><button type="button" aria-pressed={f.style === 'card'} onClick={() => setF({ ...f, style: 'card' })} data-testid="an-card">Home card</button></div>
        <div className="seg" role="group" aria-label="How long">{[1, 3, 7, 30].map((d) => <button type="button" key={d} aria-pressed={f.days === d} onClick={() => setF({ ...f, days: d })}>{d === 1 ? '1 day' : `${d} days`}</button>)}<button type="button" aria-pressed={f.days === null} onClick={() => setF({ ...f, days: null })}>Until I stop it</button></div>
        <button className="btn btn-primary" disabled={busy || !f.message.trim()} data-testid="an-post">Post to everyone</button>
      </form>
      {list.map((a) => (
        <div key={a.id} className="friend-row" data-testid="an-row">
          <span className="grow"><b>{a.message}</b><span className="small muted" style={{ display: 'block' }}>{a.style === 'marquee' ? 'Banner' : 'Home card'} · {live(a) ? (a.ends_at ? `until ${new Date(a.ends_at).toLocaleDateString()}` : 'running') : 'ended'}</span></span>
          {live(a) && <button className="link-quiet small" onClick={() => social.endAnnouncement(a.id).then(() => { void refreshAnnouncements(); toast('Stopped'); }).catch((e) => toast(errMsg(e)))} data-testid="an-stop">Stop</button>}
        </div>
      ))}
    </section>
  );
}
