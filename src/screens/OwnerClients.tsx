// Owner dashboard: every coaching client, the ones who need a nudge first.
// Built only from what each client chose to share with PX Fitness.
import React, { useEffect, useMemo, useState } from 'react';
import { cloud, useToast } from '../components/core';
import { ClientSheet } from './FriendsExtras';
import { clientStatus, sortClients, type ClientState } from '../lib/clientProgress';
import { toDateKey } from '../lib/dates';
import type { CoachLink, CoachShare } from '../lib/social';

interface Row { client_id: string; display_name: string | null; share_checkins: boolean; client_shared: CoachShare; linked_at: string; updated_at: string }
const LABEL: Record<ClientState, string> = { quiet: 'Gone quiet', slipping: 'Needs a nudge', new: 'Not started', 'on-track': 'On track' };

export function OwnerClients() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<CoachLink | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    (cloud.req('/rest/v1/rpc/owner_clients', { method: 'POST', body: '{}' }) as Promise<Row[]>)
      .then((r) => setRows(Array.isArray(r) ? r : [])).catch((e) => { setRows([]); toast(e instanceof Error ? e.message : 'Couldn’t load clients.'); });
  }, [toast]);
  const today = toDateKey(new Date());
  const list = useMemo(() => sortClients((rows ?? []).map((r) => ({ ...r, status: clientStatus(r.client_shared ?? {}, today) }))), [rows, today]);
  const need = list.filter((c) => c.status.state === 'quiet' || c.status.state === 'slipping').length;
  const shown = all ? list : list.slice(0, 6);
  return (
    <section className="stack" data-testid="owner-clients">
      <div className="row-between"><h3 className="eyebrow">Your clients</h3>{rows && rows.length > 0 && <span className={`small ${need ? '' : 'going'}`}>{need ? `${need} need${need === 1 ? 's' : ''} a nudge` : 'Everyone’s on track'}</span>}</div>
      {!rows ? <div className="skeleton" style={{ height: 90 }} aria-busy="true" /> : list.length === 0 ? <p className="small muted">No coaching clients yet. Members connect with you from Friends using your coach code.</p> : (
        <>
          {shown.map((c) => (
            <button key={c.client_id} className="client-row" data-state={c.status.state} data-testid="owner-client"
              onClick={() => setOpen({ other_id: c.client_id, display_name: c.display_name, i_am: 'coach', status: 'accepted', share_checkins: c.share_checkins, client_shared: c.client_shared ?? {}, created_at: c.linked_at })}>
              <span className="client-dot" aria-hidden />
              <span className="grow" style={{ textAlign: 'left' }}>
                <b>{c.display_name || 'Member'}</b> <span className="small muted">· {LABEL[c.status.state]}</span>
                <span className="small muted" style={{ display: 'block' }}>
                  {c.status.reasons[0] ?? (c.status.daysSince === 0 ? 'Trained today' : `Last workout ${c.status.daysSince} day${c.status.daysSince === 1 ? '' : 's'} ago`)}
                  {' · '}{c.status.w7} this week, {c.status.w28} in 4 weeks
                </span>
              </span>
              <span aria-hidden className="muted">›</span>
            </button>
          ))}
          {list.length > 6 && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
          <p className="small muted" style={{ margin: 0 }}>From what each client shares with you; it updates whenever they open the app. Check-in and Life Coach details only appear if they turned on sharing.</p>
        </>
      )}
      {open && <ClientSheet link={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
