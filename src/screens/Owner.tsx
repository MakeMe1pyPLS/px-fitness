// PX owner only: trainer approvals, PX's cut, earnings across trainers, and announcements
// every user sees. The database refuses all of this for anyone who isn't the owner.
import React, { useEffect, useState } from 'react';
import { refreshAnnouncements } from '../components/Marquee';
import { ConfirmDialog, Sheet, Switch, social, useSocial, useToast } from '../components/core';
import { money, pct, ROLE_BADGE, type Announcement } from '../lib/social';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const FEES = [0, 500, 1000, 1500, 2000];

export function OwnerButton() {
  const s = useSocial();
  const [open, setOpen] = useState(false);
  if (s.role !== 'owner') return null;
  const waiting = s.owner?.applications.length ?? 0;
  return (
    <>
      <button className="card owner-entry" onClick={() => setOpen(true)} data-testid="owner-open">
        <span className="grow" style={{ textAlign: 'left' }}><span className="role-badge role-owner">{ROLE_BADGE.owner}</span><b style={{ display: 'block', marginTop: 6 }}>Owner dashboard</b><span className="small muted">Trainers, earnings, PX’s cut and announcements</span></span>
        {waiting > 0 && <span className="badge" data-testid="owner-waiting">{waiting} to review</span>}
      </button>
      {open && <OwnerSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function OwnerSheet({ onClose }: { onClose: () => void }) {
  const s = useSocial();
  const toast = useToast();
  useEffect(() => { void social.refreshOwner(); }, []);
  const o = s.owner;
  const st = s.settings ?? { require_approval: true, fee_bps: 0 };
  const [drop, setDrop] = useState<{ id: string; name: string } | null>(null);
  const totals = (o?.overview ?? []).reduce((a, r) => ({ gross: a.gross + r.gross_cents, fee: a.fee + r.fee_cents, m: a.m + r.gross_30d_cents }), { gross: 0, fee: 0, m: 0 });
  const save = (approval: boolean, bps: number) => social.setPlatformSettings(approval, bps).then(() => toast('Saved')).catch((e) => toast(errMsg(e)));
  return (
    <Sheet title="Owner dashboard" onClose={onClose}>
      <div className="stack-lg" data-testid="owner-dashboard">
        <section className="stack">
          <h3 className="eyebrow">Trainer sign-up</h3>
          <div className="setting-row"><div><b>Approve trainers first</b><p className="small muted">{st.require_approval ? 'New trainers wait for you to approve them before they can take paid clients.' : 'Anyone who signs up as a trainer can take paid clients right away.'}</p></div>
            <Switch label="Approve trainers first" checked={st.require_approval} onChange={(v) => save(v, st.fee_bps)} /></div>
          <div className="stack" style={{ gap: 6 }}>
            <b>PX’s cut of trainer payments</b>
            <div className="seg" role="group" aria-label="PX cut" data-testid="fee-picker">
              {FEES.map((b) => <button key={b} aria-pressed={st.fee_bps === b} onClick={() => save(st.require_approval, b)} data-testid={`fee-${b}`}>{b === 0 ? 'None' : pct(b)}</button>)}
            </div>
            <p className="small muted">Taken automatically by Square from independent trainers’ payments and paid to PX’s Square account. Square must approve PX’s app for application fees first. PX team coaches and your own sessions never pay it. Changes apply to new payments only.</p>
          </div>
        </section>

        <section className="stack" data-testid="owner-applications">
          <h3 className="eyebrow">Waiting for approval · {o?.applications.length ?? 0}</h3>
          {(o?.applications ?? []).length === 0 && <p className="small muted">No one waiting. New trainer applications show up here.</p>}
          {(o?.applications ?? []).map((a) => (
            <div key={a.user_id} className="app-row" data-testid="application">
              <b>{a.display_name ?? 'New trainer'}</b>
              {a.specialties && <span className="small">{a.specialties}</span>}
              {a.certifications && <span className="small muted">Certifications: {a.certifications}</span>}
              {a.bio && <p className="small" style={{ margin: 0 }}>{a.bio}</p>}
              <div className="row" style={{ gap: 8 }}>
                <button className="btn btn-primary btn-sm" onClick={() => social.decideTrainer(a.user_id, true).then(() => toast(`${a.display_name ?? 'Trainer'} approved`)).catch((e) => toast(errMsg(e)))} data-testid="app-approve">Approve</button>
                <button className="btn btn-ghost btn-sm" onClick={() => social.decideTrainer(a.user_id, false).then(() => toast('Declined')).catch((e) => toast(errMsg(e)))} data-testid="app-decline">Decline</button>
              </div>
            </div>
          ))}
        </section>

        <section className="stack" data-testid="owner-overview">
          <h3 className="eyebrow">Trainers & earnings</h3>
          <div className="owner-totals">
            <div><b className="tnum" data-testid="owner-gross">{money(totals.gross)}</b><span>paid to trainers, all time</span></div>
            <div><b className="tnum">{money(totals.m)}</b><span>last 30 days</span></div>
            <div><b className="tnum" data-testid="owner-fee">{money(totals.fee)}</b><span>PX’s cut</span></div>
          </div>
          {(o?.overview ?? []).map((r) => (
            <div key={r.user_id} className="friend-row" data-testid="overview-row">
              <span className="grow"><b>{r.display_name ?? 'Coach'}</b> <span className={`role-badge role-${r.role}`}>{ROLE_BADGE[r.role]}</span>
                <span className="small muted" style={{ display: 'block' }}>{r.clients} client{r.clients === 1 ? '' : 's'} · {money(r.gross_cents)} earned{r.fee_cents ? ` · ${money(r.fee_cents)} to PX` : ''}{r.payouts_ready ? '' : ' · payouts not set up'}</span></span>
              {r.role !== 'owner' && <button className="link-quiet small" onClick={() => setDrop({ id: r.user_id, name: r.display_name ?? 'this trainer' })} data-testid="overview-remove">Remove</button>}
            </div>
          ))}
        </section>

        <AnnouncementsAdmin list={o?.announcements ?? []} />
      </div>
      {drop && <ConfirmDialog title={`Remove ${drop.name}?`} body="They can’t take new clients, post sessions or set prices. Past payments and notes stay." confirmLabel="Remove" danger onCancel={() => setDrop(null)} onConfirm={() => { const d = drop; setDrop(null); social.removeCoach(d.id).then(() => social.refreshOwner()).then(() => toast('Removed')).catch((e) => toast(errMsg(e))); }} />}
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
