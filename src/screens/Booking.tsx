// Book a 1:1 session with PX Fitness (members) and manage hours + bookings (owner).
// Paid through PX Fitness's Square account; times shown in the owner's time zone.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ConfirmDialog, Sheet, Switch, cloud, useCloud, useToast, type Route } from '../components/core';
import { AuthSheet } from '../components/Account';
import { SquareCard } from '../components/SquareCard';
import { canClientCancel, dayLabel, minutesLabel, openSlots, timeLabel, type BookingHours, type BookingSettings, type Slot } from '../lib/booking';
import { buildIcs, googleCalendarUrl, type CalEvent } from '../lib/ics';
import { celebrate } from '../components/Moment';
import { addDayOff, book, cancelBooking, loadSchedule, money, myBookings, ownerBookings, removeDayOff, saveHours, saveSettings, type MyBooking, type OwnerBooking, type Schedule } from '../lib/bookingCloud';

// ── Add to calendar (Google link, or an .ics file for Apple/Outlook) ──
export function sessionEvent(b: { id: string; starts_at: string; ends_at: string; note?: string | null }, s?: BookingSettings | null): CalEvent {
  return { uid: b.id, start: b.starts_at, end: b.ends_at, title: `${s?.title ?? '1:1 session'} · PX Fitness`, location: s?.location || undefined,
    description: ['Your 1:1 session with PX Fitness.', b.note ? `Your note: ${b.note}` : '', s ? `Cancel up to ${s.cancel_hours} hours before in the app for a full refund.` : ''].filter(Boolean).join('\n') };
}
export function AddToCalendar({ ev, compact }: { ev: CalEvent; compact?: boolean }) {
  const ics = () => {
    const blob = new Blob([buildIcs([ev], { name: 'PX Fitness' })], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'px-fitness-session.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  return (
    <div className={`row wrap${compact ? '' : ' add-cal'}`} style={{ gap: 8 }} data-testid="add-to-calendar">
      <a className="btn btn-outline btn-sm" href={googleCalendarUrl(ev)} target="_blank" rel="noreferrer">Google Calendar</a>
      <button className="btn btn-outline btn-sm" onClick={ics}>Apple / Outlook</button>
    </div>
  );
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const tzName = (tz: string) => { try { return new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'long' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? tz; } catch { return tz; } };
export const whenLabel = (iso: string, tz: string) => `${new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso))} · ${timeLabel(Date.parse(iso), tz)}`;

// ── Members: pick a time, pay, done ───────────────────────────────────────────
export function Book({ go }: { go: (r: Route) => void }) {
  const c = useCloud();
  const toast = useToast();
  const [sch, setSch] = useState<Schedule | null>(null);
  const [err, setErr] = useState('');
  const [mine, setMine] = useState<MyBooking[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [pick, setPick] = useState<Slot | null>(null);
  const [auth, setAuth] = useState<null | 'signin' | 'signup'>(null);
  const [cancel, setCancel] = useState<MyBooking | null>(null);

  const load = useCallback(async () => {
    try { setErr(''); setSch(await loadSchedule(cloud)); } catch (e) { setErr(errMsg(e)); }
    if (cloud.get().session) myBookings(cloud).then(setMine).catch(() => undefined);
  }, []);
  useEffect(() => { if (c.enabled) void load(); }, [c.enabled, c.session?.user.id, load]);

  const slots = useMemo(() => (sch ? openSlots(sch.settings, sch.hours, sch.daysOff, sch.busy) : []), [sch]);
  const days = useMemo(() => [...new Set(slots.map((s) => s.day))], [slots]);
  useEffect(() => { if (days.length && (!day || !days.includes(day))) setDay(days[0]); }, [days, day]);

  if (!c.enabled) return <main className="page"><h1 className="page-title display">Book a session</h1><p className="muted">Booking isn’t switched on yet.</p></main>;
  const s = sch?.settings;
  const tz = s?.timezone ?? 'America/New_York';
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const upcoming = mine.filter((b) => b.status === 'confirmed' && Date.parse(b.ends_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = mine.filter((b) => !upcoming.includes(b)).slice(0, 8);

  return (
    <main className="page" data-testid="book">
      <header className="stack" style={{ gap: 4 }}>
        <span className="eyebrow">Train 1:1 with PX Fitness</span>
        <h1 className="display" style={{ fontSize: 'var(--t-2xl)' }}>{s?.title ?? 'Book a session'}</h1>
        {s && <p className="small muted">{s.session_minutes} minutes · {s.price_cents ? money(s.price_cents) : 'Free'}{s.location ? ` · ${s.location}` : ''}</p>}
      </header>

      {upcoming.length > 0 && (
        <section className="card stack" data-testid="my-bookings">
          <h2 className="eyebrow">Your sessions</h2>
          {upcoming.map((b) => (
            <div key={b.id} className="row-between" data-testid="my-booking">
              <span><b>{whenLabel(b.starts_at, tz)}</b>{b.note && <span className="small muted" style={{ display: 'block' }}>{b.note}</span>}<span style={{ display: 'block', marginTop: 6 }}><AddToCalendar compact ev={sessionEvent(b, s)} /></span></span>
              <button className="link" onClick={() => setCancel(b)} data-testid="booking-cancel">Cancel</button>
            </div>
          ))}
        </section>
      )}

      {err && <p className="small" role="alert">{err} <button className="link" onClick={() => void load()}>Try again</button></p>}
      {!sch && !err && <div className="skeleton" style={{ height: 180 }} aria-busy="true" />}
      {sch && !s!.open && <section className="card"><p>PX Fitness isn’t taking bookings right now. Check back soon.</p></section>}
      {sch && s!.open && !slots.length && <section className="card"><p>No open times in the next {s!.max_days_ahead} days. Check back soon.</p></section>}

      {sch && s!.open && slots.length > 0 && (
        <section className="card stack" data-testid="book-slots">
          <h2 className="eyebrow">Pick a day</h2>
          <div className="day-strip" role="group" aria-label="Day">
            {days.map((d) => <button key={d} className="chip" aria-pressed={d === day} onClick={() => setDay(d)} data-testid="book-day">{dayLabel(d)}</button>)}
          </div>
          <h2 className="eyebrow">Pick a time</h2>
          <div className="slot-grid">
            {slots.filter((x) => x.day === day).map((x) => <button key={x.start} className="slot" onClick={() => (c.session ? setPick(x) : setAuth('signup'))} data-testid="book-slot">{x.label}</button>)}
          </div>
          <p className="small muted" style={{ margin: 0 }}>Times are {tzName(tz)}{myTz !== tz ? ' (PX Fitness’s time zone)' : ''}. Cancel up to {s!.cancel_hours} hours before for a full refund.</p>
        </section>
      )}

      {past.length > 0 && (
        <details className="small"><summary>Past and cancelled</summary>
          {past.map((b) => <p key={b.id}>{whenLabel(b.starts_at, tz)} · {b.status === 'canceled' ? `Cancelled${b.refunded ? ', refunded' : ''}` : 'Done'}</p>)}
        </details>
      )}

      <button className="btn btn-ghost" onClick={() => go('life')}>Life Coach →</button>

      {pick && s && <BookSheet slot={pick} settings={s} onClose={() => setPick(null)} onBooked={() => { setPick(null); void load(); }} />}
      {auth && <AuthSheet initial={auth} onClose={() => setAuth(null)} />}
      {cancel && s && (
        canClientCancel(cancel.starts_at, s.cancel_hours)
          ? <ConfirmDialog title="Cancel this session?" body={`${whenLabel(cancel.starts_at, tz)}.${cancel.price_cents ? ` You’ll get ${money(cancel.price_cents)} back on your card through Square (usually 2–7 business days).` : ''}`} confirmLabel="Cancel session" danger
              onCancel={() => setCancel(null)}
              onConfirm={async () => { const b = cancel; setCancel(null); try { const r = await cancelBooking(cloud, b.id); toast(r.refunded ? 'Cancelled and refunded.' : 'Cancelled.'); void load(); } catch (e) { toast(errMsg(e)); } }} />
          : <ConfirmDialog title="Too close to cancel here" body={`It’s less than ${s.cancel_hours} hours away. Message PX Fitness to change or cancel it.`} confirmLabel="OK" onCancel={() => setCancel(null)} onConfirm={() => setCancel(null)} />
      )}
    </main>
  );
}

function BookSheet({ slot, settings, onClose, onBooked }: { slot: Slot; settings: BookingSettings; onClose: () => void; onBooked: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState<{ b: MyBooking; receipt: boolean } | null>(null);
  const done = (r: { booking: MyBooking; receiptUrl: string | null }) => {
    setBooked({ b: r.booking, receipt: !!r.receiptUrl });
    const d = new Date(r.booking.starts_at);
    celebrate({ kind: 'booked', month: new Intl.DateTimeFormat('en-US', { timeZone: settings.timezone, month: 'short' }).format(d), day: new Intl.DateTimeFormat('en-US', { timeZone: settings.timezone, day: 'numeric' }).format(d), title: 'You’re booked', sub: `${dayLabel(slot.day)} at ${slot.label}. See you there.` });
  };
  if (booked) return (
    <Sheet title="You’re booked" onClose={onBooked}>
      <div className="stack" data-testid="book-confirm">
        <div className="confirm-ticket">
          <span className="eyebrow">{settings.title}</span>
          <b className="confirm-when">{dayLabel(slot.day)} · {slot.label}</b>
          <span className="small muted">{settings.session_minutes} minutes{settings.location ? ` · ${settings.location}` : ''}{booked.b.price_cents ? ` · ${money(booked.b.price_cents)} paid` : ''}</span>
        </div>
        <span className="label">Add it to your calendar</span>
        <AddToCalendar ev={sessionEvent(booked.b, settings)} />
        <p className="small muted" style={{ margin: 0 }}>{booked.receipt ? 'Square emailed your receipt. ' : ''}It’s in You → 1:1 sessions too. Cancel up to {settings.cancel_hours} hours before for a full refund.</p>
        <button className="btn btn-primary btn-block" onClick={onBooked} data-testid="book-done">Done</button>
      </div>
    </Sheet>
  );
  return (
    <Sheet title={`${dayLabel(slot.day)} · ${slot.label}`} onClose={onClose}>
      <div className="stack" data-testid="book-sheet">
        <p className="small">{settings.title}, {settings.session_minutes} minutes{settings.location ? `, ${settings.location}` : ''}. {settings.price_cents ? `${money(settings.price_cents)}, paid to PX Fitness through Square.` : 'Free.'}</p>
        <div className="field"><label className="label" htmlFor="bk-n">Anything he should know? (optional)</label><input id="bk-n" className="input" maxLength={300} placeholder="Goals, injuries, what you want to work on" value={note} onChange={(e) => setNote(e.target.value)} data-testid="book-note" /></div>
        {settings.price_cents > 0
          ? <SquareCard intent="CHARGE" amountCents={settings.price_cents} label={`Pay ${money(settings.price_cents)} and book`} onToken={async (t) => { try { done(await book(cloud, slot.start, t, note)); } catch (e) { toast(errMsg(e)); throw e; } }} />
          : <button className="btn btn-primary btn-block" disabled={busy} onClick={async () => { setBusy(true); try { done(await book(cloud, slot.start, null, note)); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); } }} data-testid="book-free">Book it</button>}
        <p className="small muted" style={{ margin: 0 }}>Cancel up to {settings.cancel_hours} hours before for a full refund.</p>
      </div>
    </Sheet>
  );
}

// ── Owner: hours, settings and the booking list (inside the Owner dashboard) ─────
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIMES = Array.from({ length: 49 }, (_, i) => i * 30);
const TZS = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'];

export function OwnerBookings() {
  const toast = useToast();
  const [list, setList] = useState<OwnerBooking[] | null>(null);
  const [sch, setSch] = useState<Schedule | null>(null);
  const [cancel, setCancel] = useState<OwnerBooking | null>(null);
  const load = useCallback(async () => {
    try { const [l, s] = await Promise.all([ownerBookings(cloud), loadSchedule(cloud)]); setList(l); setSch(s); } catch (e) { toast(errMsg(e)); }
  }, [toast]);
  useEffect(() => { void load(); }, [load]);
  const tz = sch?.settings.timezone ?? 'America/New_York';
  const upcoming = (list ?? []).filter((b) => b.status === 'confirmed' && Date.parse(b.ends_at) > Date.now());
  const recent = (list ?? []).filter((b) => !upcoming.includes(b)).slice(-6).reverse();
  return (
    <section className="stack" data-testid="owner-bookings">
      <div className="row-between"><h3 className="eyebrow">1:1 bookings</h3>{sch && <span className={`small ${sch.settings.open ? 'going' : 'muted'}`}>{sch.settings.open ? 'Taking bookings' : 'Closed'}</span>}</div>
      {!list ? <div className="skeleton" style={{ height: 80 }} aria-busy="true" /> : upcoming.length === 0 ? <p className="small muted">No upcoming sessions.</p> : upcoming.map((b) => (
        <div key={b.id} className="card stack" style={{ gap: 4 }} data-testid="owner-booking">
          <div className="row-between"><b>{whenLabel(b.starts_at, tz)}</b><span className="small tnum">{b.price_cents ? money(b.price_cents) : 'Free'}</span></div>
          <span className="small">{b.client_name || 'Member'}{b.client_email && <> · <a href={`mailto:${b.client_email}`}>{b.client_email}</a></>}</span>
          {b.note && <span className="small muted">“{b.note}”</span>}
          <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setCancel(b)} data-testid="owner-booking-cancel">Cancel{b.price_cents ? ' and refund' : ''}</button>
        </div>
      ))}
      {recent.length > 0 && <details className="small"><summary>Recent</summary>{recent.map((b) => <p key={b.id}>{whenLabel(b.starts_at, tz)} · {b.client_name || 'Member'} · {b.status === 'canceled' ? `cancelled by ${b.canceled_by === 'owner' ? 'you' : 'client'}${b.refunded ? ', refunded' : ''}` : 'done'}</p>)}</details>}
      {sch && <ScheduleEditor sch={sch} onSaved={load} />}
      {cancel && <ConfirmDialog danger title="Cancel this session?" body={`${cancel.client_name || 'This member'}, ${whenLabel(cancel.starts_at, tz)}.${cancel.price_cents ? ` Square refunds ${money(cancel.price_cents)} to their card.` : ''} Let them know why.`} confirmLabel={cancel.price_cents ? 'Cancel and refund' : 'Cancel session'}
        onCancel={() => setCancel(null)}
        onConfirm={async () => { const b = cancel; setCancel(null); try { const r = await cancelBooking(cloud, b.id); toast(r.refunded ? 'Cancelled and refunded.' : 'Cancelled.'); void load(); } catch (e) { toast(errMsg(e)); } }} />}
    </section>
  );
}

function ScheduleEditor({ sch, onSaved }: { sch: Schedule; onSaved: () => void }) {
  const toast = useToast();
  const [s, setS] = useState<BookingSettings>(() => (sch.hours.length || sch.settings.open ? sch.settings : { ...sch.settings, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || sch.settings.timezone }));
  const [hours, setHours] = useState<BookingHours[]>(() => sch.hours.map(({ weekday, start_min, end_min }) => ({ weekday, start_min, end_min })));
  const [off, setOff] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<BookingSettings>) => setS({ ...s, ...p });
  const setH = (i: number, p: Partial<BookingHours>) => setHours(hours.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const tzs = TZS.includes(s.timezone) ? TZS : [s.timezone, ...TZS];
  const save = async () => {
    if (s.open && !hours.length) { toast('Add at least one block of hours first.'); return; }
    setSaving(true);
    try { await saveHours(cloud, hours); await saveSettings(cloud, s); toast(s.open ? 'Saved. Members can book now.' : 'Saved.'); onSaved(); } catch (e) { toast(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <details className="card stack" data-testid="schedule-editor" open={!sch.hours.length}>
      <summary><b>Hours, price and rules</b></summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <Switch checked={s.open} onChange={(v) => set({ open: v })} label="Taking bookings" />
        <div className="field"><label className="label" htmlFor="bk-t">Session name</label><input id="bk-t" className="input" maxLength={60} value={s.title} onChange={(e) => set({ title: e.target.value })} /></div>
        <div className="row" style={{ gap: 10 }}>
          <div className="field grow"><label className="label" htmlFor="bk-p">Price ($)</label><input id="bk-p" className="input" inputMode="decimal" value={s.price_cents / 100} onChange={(e) => set({ price_cents: Math.round((parseFloat(e.target.value) || 0) * 100) })} data-testid="bk-price" /></div>
          <div className="field grow"><label className="label" htmlFor="bk-l">Length</label><select id="bk-l" className="input" value={s.session_minutes} onChange={(e) => set({ session_minutes: +e.target.value })}>{[30, 45, 60, 75, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select></div>
        </div>
        <div className="field"><label className="label" htmlFor="bk-loc">Where (optional)</label><input id="bk-loc" className="input" maxLength={120} placeholder="e.g. Riverfront Park, or Video call" value={s.location} onChange={(e) => set({ location: e.target.value })} /></div>
        <div className="row" style={{ gap: 10 }}>
          <div className="field grow"><label className="label" htmlFor="bk-n">Notice (hours)</label><input id="bk-n" className="input" inputMode="numeric" value={s.min_notice_hours} onChange={(e) => set({ min_notice_hours: +e.target.value || 0 })} /></div>
          <div className="field grow"><label className="label" htmlFor="bk-c">Free cancel (hours)</label><input id="bk-c" className="input" inputMode="numeric" value={s.cancel_hours} onChange={(e) => set({ cancel_hours: +e.target.value || 0 })} /></div>
          <div className="field grow"><label className="label" htmlFor="bk-a">Days ahead</label><input id="bk-a" className="input" inputMode="numeric" value={s.max_days_ahead} onChange={(e) => set({ max_days_ahead: +e.target.value || 1 })} /></div>
        </div>
        <div className="field"><label className="label" htmlFor="bk-tz">Your time zone</label><select id="bk-tz" className="input" value={s.timezone} onChange={(e) => set({ timezone: e.target.value })}>{tzs.map((z) => <option key={z} value={z}>{tzName(z)}</option>)}</select></div>

        <span className="label">Weekly hours</span>
        {hours.length === 0 && <p className="small muted" style={{ margin: 0 }}>No hours yet. Add the blocks of time you’re free to train people.</p>}
        {hours.map((h, i) => (
          <div key={i} className="hours-row" data-testid="hours-row">
            <select className="input" aria-label="Day" value={h.weekday} onChange={(e) => setH(i, { weekday: +e.target.value })}>{DAYS.map((d, k) => <option key={d} value={k}>{d}</option>)}</select>
            <select className="input" aria-label="From" value={h.start_min} onChange={(e) => setH(i, { start_min: +e.target.value })}>{TIMES.slice(0, -1).map((m) => <option key={m} value={m}>{minutesLabel(m)}</option>)}</select>
            <select className="input" aria-label="To" value={h.end_min} onChange={(e) => setH(i, { end_min: +e.target.value })}>{TIMES.slice(1).map((m) => <option key={m} value={m}>{m === 1440 ? 'Midnight' : minutesLabel(m)}</option>)}</select>
            <button className="icon-btn" aria-label="Remove" onClick={() => setHours(hours.filter((_, k) => k !== i))}>×</button>
          </div>
        ))}
        <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => { const last = hours[hours.length - 1]; setHours([...hours, last ? { ...last, weekday: (last.weekday + 1) % 7 } : { weekday: 1, start_min: 540, end_min: 720 }]); }} data-testid="hours-add">+ Add hours</button>

        <span className="label">Days off</span>
        <div className="row" style={{ gap: 8 }}>
          <input type="date" className="input grow" value={off} onChange={(e) => setOff(e.target.value)} aria-label="Day off" />
          <button className="btn btn-outline btn-sm" disabled={!off} onClick={async () => { try { await addDayOff(cloud, off); setOff(''); onSaved(); } catch (e) { toast(errMsg(e)); } }}>Add</button>
        </div>
        {sch.daysOff.length > 0 && <div className="row wrap" style={{ gap: 6 }}>{sch.daysOff.map((d) => <button key={d} className="chip" onClick={async () => { try { await removeDayOff(cloud, d); onSaved(); } catch (e) { toast(errMsg(e)); } }} aria-label={`Remove day off ${dayLabel(d)}`}>{dayLabel(d)} ×</button>)}</div>}

        <button className="btn btn-primary" disabled={saving} onClick={save} data-testid="schedule-save">{saving ? 'Saving…' : 'Save'}</button>
        <p className="small muted" style={{ margin: 0 }}>Payments go to your Square account. Cancelling from here always refunds the client in full through Square.</p>
      </div>
    </details>
  );
}

// ── Members' profile (You tab): upcoming sessions, book, cancel ─────────────────
export function MySessionsCard({ go }: { go: (r: Route) => void }) {
  const c = useCloud();
  const toast = useToast();
  const [sch, setSch] = useState<Schedule | null>(null);
  const [mine, setMine] = useState<MyBooking[] | null>(null);
  const [cancel, setCancel] = useState<MyBooking | null>(null);
  const [auth, setAuth] = useState<null | 'signin' | 'signup'>(null);
  const load = useCallback(async () => {
    loadSchedule(cloud).then(setSch).catch(() => undefined);
    if (cloud.get().session) myBookings(cloud).then(setMine).catch(() => setMine([])); else setMine(null);
  }, []);
  useEffect(() => { if (c.enabled) void load(); }, [c.enabled, c.session?.user.id, load]);

  const s = sch?.settings;
  const tz = s?.timezone ?? 'America/New_York';
  const upcoming = (mine ?? []).filter((b) => b.status === 'confirmed' && Date.parse(b.ends_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = (mine ?? []).filter((b) => !upcoming.includes(b)).slice(0, 5);
  const open = !!s?.open;

  return (
    <section className="card stack" data-testid="my-sessions">
      <div className="row-between">
        <h2 className="eyebrow">1:1 sessions with PX Fitness</h2>
        {s && <span className="small muted">{s.session_minutes} min · {s.price_cents ? money(s.price_cents) : 'Free'}</span>}
      </div>
      {!c.enabled ? (
        <p className="small muted">Booking turns on once accounts are switched on in this version of the app.</p>
      ) : !c.session ? (
        <>
          <p className="small">Train 1:1 with the coach. Pick a time and pay in the app; your sessions show up here.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={() => setAuth('signup')}>Create account to book</button>
            <button className="btn btn-ghost btn-sm" onClick={() => go('book')}>See open times</button>
          </div>
        </>
      ) : mine === null ? (
        <div className="skeleton" style={{ height: 64 }} aria-busy="true" />
      ) : (
        <>
          {upcoming.length === 0
            ? <p className="small muted" style={{ margin: 0 }}>{open ? 'No sessions booked yet.' : 'PX Fitness isn’t taking bookings right now.'}</p>
            : upcoming.map((b) => (
              <div key={b.id} className="session-row" data-testid="profile-booking">
                <div className="session-date" aria-hidden>
                  <span>{new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short' }).format(new Date(b.starts_at))}</span>
                  <b>{new Intl.DateTimeFormat('en-US', { timeZone: tz, day: 'numeric' }).format(new Date(b.starts_at))}</b>
                </div>
                <div className="grow">
                  <b>{whenLabel(b.starts_at, tz)}</b>
                  <span className="small muted" style={{ display: 'block' }}>{s?.title ?? '1:1 session'}{s?.location ? ` · ${s.location}` : ''}{b.price_cents ? ` · ${money(b.price_cents)} paid` : ''}</span>
                  {b.note && <span className="small muted" style={{ display: 'block' }}>“{b.note}”</span>}
                  <span style={{ display: 'block', marginTop: 6 }}><AddToCalendar compact ev={sessionEvent(b, s)} /></span>
                </div>
                <button className="link" onClick={() => setCancel(b)} data-testid="profile-booking-cancel">Cancel</button>
              </div>
            ))}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={!open} onClick={() => go('book')} data-testid="profile-book">{upcoming.length ? 'Book another' : 'Book a session'}</button>
          </div>
          {s && open && <p className="small muted" style={{ margin: 0 }}>Cancel up to {s.cancel_hours} hours before for a full refund through Square.</p>}
          {past.length > 0 && <details className="small"><summary>Past and cancelled</summary>{past.map((b) => <p key={b.id} style={{ margin: '6px 0' }}>{whenLabel(b.starts_at, tz)} · {b.status === 'canceled' ? `Cancelled${b.refunded ? ', refunded' : ''}` : 'Done'}</p>)}</details>}
        </>
      )}
      {auth && <AuthSheet initial={auth} onClose={() => setAuth(null)} />}
      {cancel && s && (
        canClientCancel(cancel.starts_at, s.cancel_hours)
          ? <ConfirmDialog title="Cancel this session?" body={`${whenLabel(cancel.starts_at, tz)}.${cancel.price_cents ? ` You’ll get ${money(cancel.price_cents)} back on your card through Square (usually 2–7 business days).` : ''}`} confirmLabel="Cancel session" danger
              onCancel={() => setCancel(null)}
              onConfirm={async () => { const b = cancel; setCancel(null); try { const r = await cancelBooking(cloud, b.id); toast(r.refunded ? 'Cancelled and refunded.' : 'Cancelled.'); void load(); } catch (e) { toast(errMsg(e)); } }} />
          : <ConfirmDialog title="Too close to cancel here" body={`It’s less than ${s.cancel_hours} hours away. Message PX Fitness to change or cancel it.`} confirmLabel="OK" onCancel={() => setCancel(null)} onConfirm={() => setCancel(null)} />
      )}
    </section>
  );
}

/** Home: reminder for the next booked session (within 7 days), with a live countdown. */
export function NextSessionCard({ go }: { go: (r: Route) => void }) {
  const c = useCloud();
  const [next, setNext] = useState<{ b: MyBooking; s: BookingSettings | null } | null>(null);
  useEffect(() => {
    if (!c.enabled || !c.session) { setNext(null); return; }
    let live = true;
    Promise.all([myBookings(cloud), loadSchedule(cloud).catch(() => null)]).then(([list, sch]) => {
      const n = list.filter((b) => b.status === 'confirmed' && Date.parse(b.ends_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
      if (live) setNext(n && Date.parse(n.starts_at) - Date.now() < 7 * 864e5 ? { b: n, s: sch?.settings ?? null } : null);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [c.enabled, c.session?.user.id]);
  if (!next) return null;
  const tz = next.s?.timezone ?? 'America/New_York';
  const ms = Date.parse(next.b.starts_at) - Date.now();
  const h = Math.max(0, Math.round(ms / 3600000));
  const away = ms < 0 ? 'Happening now' : h < 1 ? 'Starts within the hour' : h < 24 ? `In ${h} hour${h === 1 ? '' : 's'}` : `In ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}`;
  return (
    <button className="card card-press next-session" onClick={() => go('you')} data-testid="next-session">
      <div className="session-date" aria-hidden>
        <span>{new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short' }).format(new Date(next.b.starts_at))}</span>
        <b>{new Intl.DateTimeFormat('en-US', { timeZone: tz, day: 'numeric' }).format(new Date(next.b.starts_at))}</b>
      </div>
      <span className="grow" style={{ textAlign: 'left' }}>
        <span className="eyebrow">Your next 1:1 · {away}</span>
        <b style={{ display: 'block' }}>{whenLabel(next.b.starts_at, tz)}</b>
        {next.s?.location && <span className="small muted">{next.s.location}</span>}
      </span>
      <span aria-hidden className="muted">›</span>
    </button>
  );
}
