// Announcements from PX Fitness that every user sees (signed in or not):
// a scrolling marquee banner at the top of every screen, and cards on Home.
import React, { useEffect, useState } from 'react';
import { cloud } from './core';
import { cloudEnabled } from '../config';
import { fetchAnnouncements, safeLink, type Announcement } from '../lib/social';

const SEEN = 'px:an-dismissed';
const dismissed = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN) || '[]'); } catch { return []; } };
const dismiss = (id: string) => { try { localStorage.setItem(SEEN, JSON.stringify([...dismissed(), id].slice(-50))); } catch { /* ignore */ } };

let cache: { at: number; list: Announcement[] } | null = null;
const subs = new Set<(l: Announcement[]) => void>();
async function refresh(force = false) {
  if (!cloudEnabled()) return;
  if (!force && cache && Date.now() - cache.at < 5 * 60_000) { subs.forEach((f) => f(cache!.list)); return; }
  try { const list = await fetchAnnouncements(cloud); cache = { at: Date.now(), list }; subs.forEach((f) => f(list)); } catch { /* offline: keep what we had */ }
}
/** Call after the owner posts or stops one, so it shows right away. */
export const refreshAnnouncements = () => refresh(true);

function useAnnouncements() {
  const [list, setList] = useState<Announcement[]>(cache?.list ?? []);
  const [gone, setGone] = useState(dismissed);
  useEffect(() => {
    subs.add(setList); void refresh();
    const onFocus = () => void refresh();
    const t = setInterval(onFocus, 5 * 60_000);
    window.addEventListener('focus', onFocus);
    return () => { subs.delete(setList); clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, []);
  return { list: list.filter((a) => !gone.includes(a.id)), hide: (id: string) => { dismiss(id); setGone(dismissed()); } };
}

const open = (url: string | null) => {
  const u = safeLink(url);
  if (!u) return;
  if (u.startsWith('#')) location.hash = u; else window.open(u, '_blank', 'noopener,noreferrer');
};

export function MarqueeBanner() {
  const { list, hide } = useAnnouncements();
  const items = list.filter((a) => a.style === 'marquee');
  if (!items.length) return null;
  const text = items.map((a) => a.message);
  const link = items.find((a) => a.link_url)?.link_url ?? null;
  return (
    <div className="marquee" role="region" aria-label="Announcement from PX Fitness" data-testid="marquee">
      <span className="marquee-tag">PX</span>
      <button className="marquee-track" onClick={() => open(link)} disabled={!safeLink(link)} aria-label={text.join('. ')}>
        <span className="marquee-run" aria-hidden>
          {[0, 1].map((k) => <span key={k} className="marquee-copy">{text.map((t, i) => <span key={i} className="marquee-item">{t}<i>•</i></span>)}</span>)}
        </span>
        <span className="marquee-static">{text[0]}</span>
      </button>
      <button className="marquee-x" aria-label="Hide this announcement" onClick={() => items.forEach((a) => hide(a.id))} data-testid="marquee-hide">×</button>
    </div>
  );
}

export function AnnouncementCards() {
  const { list, hide } = useAnnouncements();
  const cards = list.filter((a) => a.style === 'card');
  if (!cards.length) return null;
  return (
    <>
      {cards.map((a) => (
        <section key={a.id} className="card announce-card" data-testid="announce-card">
          <div className="row-between"><span className="role-badge role-owner">From PX Fitness</span><button className="link-quiet small" onClick={() => hide(a.id)} aria-label="Dismiss">Dismiss</button></div>
          <p style={{ margin: 0 }}><b>{a.message}</b></p>
          {safeLink(a.link_url) && <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => open(a.link_url)}>Open</button>}
        </section>
      ))}
    </>
  );
}
