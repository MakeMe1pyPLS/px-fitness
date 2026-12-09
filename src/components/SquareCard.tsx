// Square's secure card form (Web Payments SDK). The card number is typed into
// Square's own fields and turned into a one-time token; PX-Fitness never sees it.
import React, { useEffect, useId, useRef, useState } from 'react';
import { cloud } from './core';

interface SqCard { attach(sel: string): Promise<void>; tokenize(details?: unknown): Promise<{ status: string; token?: string; errors?: { message: string }[] }>; destroy(): Promise<void> }
interface SqPayments { card(opts?: unknown): Promise<SqCard> }
declare global { interface Window { Square?: { payments(appId: string, locationId: string): SqPayments } } }

interface Config { environment: 'sandbox' | 'production'; applicationId: string; locationId: string; demo?: boolean }

const scripts: Record<string, Promise<void>> = {};
function loadSquare(env: 'sandbox' | 'production') {
  const src = env === 'production' ? 'https://web.squarecdn.com/v1/square.js' : 'https://sandbox.web.squarecdn.com/v1/square.js';
  scripts[src] ??= new Promise<void>((ok, bad) => {
    if (window.Square) return ok();
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => ok(); s.onerror = () => { delete scripts[src]; bad(new Error('Square’s card form couldn’t load. Check your connection.')); };
    document.head.appendChild(s);
  });
  return scripts[src];
}

const STYLE = {
  '.input-container': { borderColor: '#3a3330', borderRadius: '10px' },
  '.input-container.is-focus': { borderColor: '#ff5a1f' },
  '.input-container.is-error': { borderColor: '#ff6b5b' },
  input: { backgroundColor: '#141110', color: '#f3eee8', fontSize: '16px' },
  'input::placeholder': { color: '#8a817a' },
  '.message-text': { color: '#b9afa6' },
  '.message-icon': { color: '#b9afa6' },
};

/**
 * Square card form + pay button.
 * - coachId: pay that coach's Square account; omit for PX Plus (PX Fitness's account).
 * - intent: 'CHARGE' to pay now, 'STORE' to save the card for the monthly plan.
 */
export function SquareCard({ coachId, amountCents, intent, label, onToken, disabled }: {
  coachId?: string; amountCents: number; intent: 'CHARGE' | 'STORE'; label: string; disabled?: boolean;
  onToken: (token: string) => Promise<void>;
}) {
  const id = `sq-card-${useId().replace(/:/g, '')}`;
  const card = useRef<SqCard | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'error'>('loading');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const c = (await cloud.callApi('/api/square-config', coachId ? { coachId } : {})) as Config;
        if (dead) return;
        setCfg(c);
        if (c.demo) { setState('ready'); return; }
        await loadSquare(c.environment);
        if (dead || !window.Square) return;
        const payments = window.Square.payments(c.applicationId, c.locationId);
        let k: SqCard;
        try { k = await payments.card({ style: STYLE }); } catch { k = await payments.card(); }
        if (dead) { void k.destroy(); return; }
        await k.attach(`#${id}`);
        card.current = k;
        setState('ready');
      } catch (e) {
        if (!dead) { setErr(e instanceof Error ? e.message : 'The card form couldn’t load.'); setState('error'); }
      }
    })();
    return () => { dead = true; void card.current?.destroy(); card.current = null; };
  }, [coachId, id]);

  const pay = async () => {
    setErr(null);
    setState('busy');
    try {
      let token = 'cnon:demo-card';
      if (!cfg?.demo) {
        const r = await card.current!.tokenize({ amount: (amountCents / 100).toFixed(2), currencyCode: 'USD', intent, customerInitiated: true, sellerKeyedIn: false, billingContact: {} });
        if (r.status !== 'OK' || !r.token) throw new Error(r.errors?.[0]?.message ?? 'Check your card details and try again.');
        token = r.token;
      }
      await onToken(token);
      setState('ready');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Payment didn’t go through. You weren’t charged.');
      setState('ready');
    }
  };

  return (
    <div className="stack" data-testid="square-card">
      {cfg?.demo
        ? <div className="sq-demo" data-testid="square-demo"><b>Preview: sample card</b><span className="small muted">4111 1111 1111 1111 · no real card is charged</span></div>
        : <div id={id} className="sq-card" aria-busy={state === 'loading'} />}
      {state === 'loading' && !cfg?.demo && <p className="small muted">Loading Square’s secure card form…</p>}
      {err && <p className="form-error" role="alert" data-testid="square-error">{err}</p>}
      <button className="btn btn-primary btn-block" disabled={disabled || state !== 'ready'} onClick={pay} data-testid="square-pay">{state === 'busy' ? 'Processing…' : label}</button>
      <p className="small muted">Payments are processed securely by Square. PX-Fitness never sees your card number.{cfg?.environment === 'sandbox' && !cfg.demo ? ' Test mode: use Square’s test card 4111 1111 1111 1111.' : ''}</p>
    </div>
  );
}
