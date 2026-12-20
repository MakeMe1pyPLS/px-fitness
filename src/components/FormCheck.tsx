// Film a set → AI form feedback with cues. PX Plus only. The video stays on the phone.
import React, { useRef, useState } from 'react';
import { Sheet, cloud, useCloud, type Route } from './core';
import { CloudError, isActive } from '../lib/cloud';
import { FORM_EXERCISES, VERDICT_LABEL, extractFrames, parseForm, type FormResult } from '../lib/formCheck';

type St = { s: 'pick' } | { s: 'reading' } | { s: 'ready' } | { s: 'busy' } | { s: 'result'; r: FormResult } | { s: 'error'; msg: string };

const match = (name?: string) => (name ? FORM_EXERCISES.find((e) => name.toLowerCase().includes(e.toLowerCase().replace(/-/g, ' ')) || name.toLowerCase().includes(e.toLowerCase())) : undefined);

export function FormCheckSheet({ exercise, onClose, go }: { exercise?: string; onClose: () => void; go: (r: Route) => void }) {
  const c = useCloud();
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [ex, setEx] = useState(match(exercise) ?? (exercise ? 'Other' : 'Push-up'));
  const [note, setNote] = useState(exercise && !match(exercise) ? exercise : '');
  const [st, setSt] = useState<St>({ s: 'pick' });
  const [clip, setClip] = useState<{ frames: string[]; previews: string[] } | null>(null);
  const allowed = c.enabled && !!c.session && isActive(c.sub);

  const pick = async (f?: File | null) => {
    if (!f) return;
    setSt({ s: 'reading' });
    try { const r = await extractFrames(f); setClip(r); setSt({ s: 'ready' }); }
    catch (e) { setSt({ s: 'error', msg: e instanceof Error ? e.message : 'Couldn’t open that video.' }); }
  };
  const run = async () => {
    if (!clip) return;
    setSt({ s: 'busy' });
    try { setSt({ s: 'result', r: parseForm(await cloud.formCheck(clip.frames, ex, note)) }); }
    catch (e) {
      if (e instanceof CloudError && e.code === 'not_subscribed') void cloud.refreshSub();
      setSt({ s: 'error', msg: e instanceof Error ? e.message : 'Form check didn’t work. Try again.' });
    }
  };

  return (
    <Sheet title="Form check" onClose={onClose}>
      <div className="stack-lg" data-testid="form-check">
        {!allowed ? (
          <div className="stack" data-testid="form-locked">
            <p><b>Form check is part of PX Plus.</b></p>
            <p className="small muted">Film a set and get coaching cues on your form: what’s good, what to fix, and the one thing to think about next set.</p>
            <p className="small muted">{!c.enabled ? 'Accounts aren’t switched on in this version of the app yet.' : !c.session ? 'Sign in, then upgrade to PX Plus.' : 'It shares the daily AI allowance with the AI coach and food scan.'}</p>
            {c.enabled && <button className="btn btn-ink" onClick={() => { onClose(); go('you'); }}>{c.session ? 'See PX Plus' : 'Sign in'}</button>}
          </div>
        ) : (
          <>
            <div className="field"><label className="label" htmlFor="fc-ex">Exercise</label>
              <select id="fc-ex" className="input" value={ex} onChange={(e) => setEx(e.target.value)} data-testid="form-exercise">{FORM_EXERCISES.map((e) => <option key={e}>{e}</option>)}</select></div>
            <input ref={cam} type="file" accept="video/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="form-camera-input" />
            <input ref={lib} type="file" accept="video/*" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="form-file-input" />

            {clip ? <div className="form-frames">{clip.previews.map((p, i) => <img key={i} src={p} alt={`Frame ${i + 1}`} />)}</div> : (
              <div className="scan-drop">
                <p className="small"><b>How to film</b></p>
                <p className="small muted">Prop the phone up from the side, about hip height, with your whole body in frame. Good light. 2–3 reps, under 30 seconds.</p>
              </div>
            )}

            {st.s === 'reading' && <p className="small muted" aria-live="polite">Reading your video…</p>}
            {(st.s === 'pick' || st.s === 'ready' || st.s === 'error' || st.s === 'result') && (
              <div className="row" style={{ gap: 8 }}>
                <button className="btn btn-outline grow" onClick={() => cam.current?.click()} data-testid="form-record">{clip ? 'Film again' : 'Film a set'}</button>
                <button className="btn btn-ghost grow" onClick={() => lib.current?.click()} data-testid="form-choose">Choose video</button>
              </div>
            )}
            {st.s === 'ready' && (
              <>
                <div className="field"><label className="label" htmlFor="fc-n">Anything to look at? <span className="muted">(optional)</span></label>
                  <input id="fc-n" className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. my lower back feels it" data-testid="form-note" /></div>
                <button className="btn btn-primary btn-lg" onClick={run} data-testid="form-run">Check my form</button>
              </>
            )}
            {st.s === 'busy' && <div className="stack" aria-live="polite"><div className="skeleton" style={{ height: 90 }} /><p className="small muted">Watching your reps…</p></div>}
            {st.s === 'error' && <p className="small" role="alert">{st.msg}</p>}
            {st.s === 'result' && <FormResultView r={st.r} />}
            <p className="small muted" style={{ margin: 0 }}>Your video stays on your phone. Only a few still frames are sent to check it, and nothing is saved. This is coaching feedback, not medical advice; stop if something hurts.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

function FormResultView({ r }: { r: FormResult }) {
  return (
    <section className="stack" data-testid="form-result" data-verdict={r.verdict}>
      <div className={`form-verdict v-${r.verdict}`}><b>{VERDICT_LABEL[r.verdict]}</b>{r.demo && <span className="small"> · sample, not your clip</span>}</div>
      {r.summary && <p>{r.summary}</p>}
      {r.safety && <p className="small form-safety" role="alert"><b>Safety:</b> {r.safety}</p>}
      {r.good.length > 0 && <div className="stack" style={{ gap: 4 }}><span className="eyebrow">Good</span>{r.good.map((g, i) => <p key={i} className="small" style={{ margin: 0 }}>✓ {g}</p>)}</div>}
      {r.fixes.length > 0 && <div className="stack" style={{ gap: 8 }}><span className="eyebrow">Fix</span>{r.fixes.map((f, i) => <div key={i}><p className="small" style={{ margin: 0 }}><b>{i + 1}. {f.issue}</b></p><p className="small muted" style={{ margin: 0 }}>Cue: “{f.cue}”</p></div>)}</div>}
      {r.cue && <div className="form-cue"><span className="eyebrow">Next set, think</span><b>“{r.cue}”</b></div>}
      {r.filming && <p className="small muted">Filming tip: {r.filming}</p>}
    </section>
  );
}
