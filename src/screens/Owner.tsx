// PX owner only: members, earnings and announcements every user sees. The database refuses all of this for anyone who isn't the owner.
import React, { useEffect, useState } from 'react';
import { refreshAnnouncements } from '../components/Marquee';
import { Sheet, social, useSocial, useToast } from '../components/core';
import { CLOUD } from '../config';
import { OwnerBookings } from './Booking';
import { OwnerClients } from './OwnerClients';
import { money, ROLE_BADGE, type Announcement } from '../lib/social';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

export function OwnerButton() {
  const s = useSocial();
  const [open, setOpen] = useState(false);
  if (s.role !== 'owner') return null;
  return (
    <>
      <button className="card owner-entry" onClick={() => setOpen(true)} data-testid="owner-open">
        <span className="grow" style={{ textAlign: 'left' }}><span className="role-badge role-owner">{ROLE_BADGE.owner}</span><b style={{ display: 'block', marginTop: 6 }}>Owner dashboard</b><span className="small muted">Clients, bookings, earnings and announcements</span></span>
      </button>
      {open && <OwnerSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function OwnerSheet({ onClose }: { onClose: () => void }) {
  const s = useSocial();
  useEffect(() => { void social.refreshOwner(); }, []);
  const st = s.owner?.stats;
  const plusMonthly = (st?.plus_members ?? 0) * CLOUD.plan.priceCents;
  const tile = (value: string, label: string, testId?: string) => <div><b className="tnum" data-testid={testId}>{value}</b><span>{label}</span></div>;
  return (
    <Sheet title="Owner dashboard" onClose={onClose}>
      <div className="stack-lg" data-testid="owner-dashboard">
        <section className="stack" data-testid="owner-business">
          <h3 className="eyebrow">Your business</h3>
          {!st ? <div className="skeleton" style={{ height: 120 }} aria-busy="true" /> : (
            <>
              <div className="owner-totals">
                {tile(String(st.plus_members), 'PX Plus members', 'owner-plus')}
                {tile(money(plusMonthly), 'PX Plus a month')}
                {tile(String(st.clients), 'coaching clients')}
                {tile(money(st.coaching_30d_cents), 'coaching, 30 days', 'owner-coaching')}
              </div>
              <p className="small muted">{st.members} people use the app. {st.plus_ending ? `${st.plus_ending} PX Plus member${st.plus_ending === 1 ? ' has' : 's have'} canceled and will end at the close of their month. ` : ''}{st.upcoming_sessions ? `${st.upcoming_sessions} booked session${st.upcoming_sessions === 1 ? '' : 's'} coming up. ` : ''}Coaching all time: {money(st.coaching_cents)} ({st.payments_30d} payment{st.payments_30d === 1 ? '' : 's'} in the last 30 days). PX Plus a month = members × {CLOUD.plan.priceLabel.split('/')[0]}, before Square’s fees. All payments go to your Square account; see payouts and fees in your Square Dashboard.</p>
            </>
          )}
        </section>
        <OwnerClients />
        <OwnerBookings />
        <AnnouncementsAdmin list={s.owner?.announcements ?? []} />
      </div>
    </Sheet>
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
