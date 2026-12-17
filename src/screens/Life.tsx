// Life Coach: the life around the training. Daily check-in, habits with streaks,
// a weekly check on six areas, one reflection a week, tips from your own entries,
// and a way to book life coaching with PX Fitness. All saved on this device.
import React, { useEffect, useState } from 'react';
import { Sheet, store, useData, useToast, type Route } from '../components/core';
import { toDateKey, formatShortDate } from '../lib/dates';
import { detectSafety, SAFETY_REPLY } from '../lib/checkinBot';
import { AREAS, HABITS, MAX_HABITS, emptyLife, latestCheck, lifeTips, previousCheck, promptFor, streak, thisWeek, type AreaId, type Tip } from '../lib/life';

const STRESS = ['Calm', 'Okay', 'Busy', 'Stressed', 'Overloaded'];
const SLEEP = [5, 6, 7, 8, 9];

export function Life({ go }: { go: (r: Route) => void }) {
  const data = useData();
  const life = data.life ?? emptyLife();
  const today = toDateKey(new Date());
  const day = life.days[today] ?? { habits: [] };
  const [picking, setPicking] = useState(false);
  const [breathe, setBreathe] = useState(false);
  const toast = useToast();
  const tips = lifeTips(life, today);
  const crisis = [day.win, day.weight].some((t) => t && detectSafety(t) === 'crisis');

  const act = (t: Tip) => {
    if (t.action === 'breathe') setBreathe(true);
    else if (t.action === 'book') go('friends');
    else if (t.action === 'habit' && t.habit) {
      if (life.habits.includes(t.habit)) { toast('Already one of your habits'); return; }
      if (life.habits.length >= MAX_HABITS) { setPicking(true); return; }
      store.setLifeHabits([...life.habits, t.habit]); toast('Habit added');
    }
  };

  return (
    <main className="page" data-testid="life">
      <header className="stack" style={{ gap: 4 }}>
        <span className="eyebrow">Life Coach</span>
        <h1 className="display" style={{ fontSize: 'var(--t-2xl)' }}>The life around your training</h1>
        <p className="small muted">Sleep, stress, habits and headspace move your results as much as your workouts do. Thirty seconds a day.</p>
      </header>

      {crisis && (
        <section className="card stack" role="alert" data-testid="life-crisis" style={{ borderColor: 'var(--ember)' }}>
          <b>You don’t have to carry this alone.</b>
          <p className="small">{SAFETY_REPLY.crisis}</p>
          <a className="btn btn-primary" href="tel:988">Call 988</a>
        </section>
      )}

      {/* ── Today ── */}
      <section className="card stack" data-testid="life-today">
        <h2 className="eyebrow">Today · {formatShortDate(today)}</h2>
        <div className="field"><span className="label">Stress</span>
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Stress today">
            {STRESS.map((s, i) => <button key={s} className="chip" aria-pressed={day.stress === i + 1} onClick={() => store.lifeDay(today, { stress: day.stress === i + 1 ? undefined : i + 1 })} data-testid={`stress-${i + 1}`}>{s}</button>)}
          </div>
        </div>
        <div className="field"><span className="label">Sleep last night</span>
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Hours of sleep">
            {SLEEP.map((h) => <button key={h} className="chip" aria-pressed={day.sleep === h} onClick={() => store.lifeDay(today, { sleep: day.sleep === h ? undefined : h })} data-testid={`sleep-${h}`}>{h === 5 ? '5 or less' : h === 9 ? '9+' : h} h</button>)}
          </div>
        </div>
        <TextLine id="life-win" label="One win today (small ones count)" value={day.win ?? ''} placeholder="Went for a walk at lunch" onSave={(v) => store.lifeDay(today, { win: v })} />
        <TextLine id="life-weight" label="Anything weighing on you?" value={day.weight ?? ''} placeholder="Work deadline Friday" onSave={(v) => store.lifeDay(today, { weight: v })} />
      </section>

      {/* ── Habits ── */}
      <section className="card stack" data-testid="life-habits">
        <div className="row-between"><h2 className="eyebrow">Daily habits</h2><button className="link" onClick={() => setPicking(true)} data-testid="habits-edit">{life.habits.length ? 'Change' : 'Pick habits'}</button></div>
        {life.habits.length === 0 && <p className="small muted">Pick up to {MAX_HABITS}. Small and daily beats big and rare.</p>}
        {life.habits.map((id) => {
          const h = HABITS.find((x) => x.id === id); if (!h) return null;
          const done = day.habits.includes(id); const n = streak(life, id, today);
          return (
            <button key={id} className="habit-row" aria-pressed={done} onClick={() => store.toggleLifeHabit(today, id)} data-testid={`habit-${id}`}>
              <span className="habit-check" aria-hidden>{done ? '✓' : ''}</span>
              <span className="grow" style={{ textAlign: 'left' }}><b>{h.name}</b><span className="small muted" style={{ display: 'block' }}>{n > 0 ? `${n}-day streak` : 'Start your streak today'}</span></span>
            </button>
          );
        })}
      </section>

      {/* ── Tips from your own entries ── */}
      {tips.length > 0 && (
        <section className="card stack" data-testid="life-tips">
          <h2 className="eyebrow">What your week shows</h2>
          {tips.map((t) => (
            <div key={t.id} className="stack" style={{ gap: 6 }} data-testid={`tip-${t.id}`}>
              <p className="small">{t.text}</p>
              {t.action === 'breathe' && <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => act(t)}>Breathe for 2 minutes</button>}
              {t.action === 'habit' && t.habit && !life.habits.includes(t.habit) && <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => act(t)}>Add “{HABITS.find((h) => h.id === t.habit)?.name}”</button>}
            </div>
          ))}
        </section>
      )}

      <WeeklyCheck />
      <Reflection />

      {/* ── Coaching with PX Fitness ── */}
      <section className="card stack" data-testid="life-book">
        <h2 className="eyebrow">1:1 coaching</h2>
        <p className="small">Want someone in your corner? Book coaching with PX Fitness: training, habits and the life around it.</p>
        <button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => go('friends')} data-testid="life-book-go">See coaching options</button>
        <p className="small muted" style={{ margin: 0 }}>Life coaching isn’t therapy or medical care. If you’re struggling, talk to a doctor or counselor; in a crisis, call or text 988.</p>
      </section>

      {picking && <HabitPicker chosen={life.habits} onClose={() => setPicking(false)} />}
      {breathe && <BreatheSheet onClose={() => setBreathe(false)} />}
    </main>
  );
}

/** Text that saves when you leave the field (no Save button to forget). */
function TextLine({ id, label, value, placeholder, onSave }: { id: string; label: string; value: string; placeholder: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <div className="field"><label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" maxLength={200} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v.trim())} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} data-testid={id} />
    </div>
  );
}

function HabitPicker({ chosen, onClose }: { chosen: string[]; onClose: () => void }) {
  const [sel, setSel] = useState<string[]>(chosen);
  return (
    <Sheet title="Pick up to 3 habits" onClose={onClose}>
      <div className="stack" data-testid="habit-picker">
        {HABITS.map((h) => {
          const on = sel.includes(h.id), full = !on && sel.length >= MAX_HABITS;
          return (
            <button key={h.id} className="habit-row" aria-pressed={on} disabled={full} onClick={() => setSel(on ? sel.filter((x) => x !== h.id) : [...sel, h.id])} data-testid={`pick-${h.id}`}>
              <span className="habit-check" aria-hidden>{on ? '✓' : ''}</span>
              <span className="grow" style={{ textAlign: 'left' }}><b>{h.name}</b><span className="small muted" style={{ display: 'block' }}>{h.why}</span></span>
            </button>
          );
        })}
        <button className="btn btn-primary btn-block" onClick={() => { store.setLifeHabits(sel); onClose(); }} data-testid="habits-save">Save {sel.length ? `${sel.length} habit${sel.length > 1 ? 's' : ''}` : ''}</button>
      </div>
    </Sheet>
  );
}

function WeeklyCheck() {
  const data = useData();
  const life = data.life ?? emptyLife();
  const week = thisWeek();
  const cur = latestCheck(life), prev = previousCheck(life);
  const mine = cur?.week === week ? cur : null;
  const [open, setOpen] = useState(false);
  const [scores, setScores] = useState<Partial<Record<AreaId, number>>>(mine?.scores ?? {});
  const toast = useToast();
  const base = mine ? prev : cur; // compare this week with the one before
  return (
    <section className="card stack" data-testid="life-weekly">
      <div className="row-between"><h2 className="eyebrow">Weekly life check</h2>{mine && !open && <button className="link" onClick={() => { setScores(mine.scores); setOpen(true); }}>Redo</button>}</div>
      {!mine && !open && <><p className="small">Rate six areas of your life, 1 to 10. Takes a minute; do it once a week to see what’s moving.</p><button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)} data-testid="weekly-start">Rate this week</button></>}
      {open && (
        <div className="stack">
          {AREAS.map((a) => (
            <div key={a.id} className="field">
              <div className="row-between"><span className="label">{a.name}</span><b className="tnum">{scores[a.id] ?? '–'}</b></div>
              <input type="range" min={1} max={10} step={1} value={scores[a.id] ?? 5} aria-label={`${a.name}, 1 to 10`} onChange={(e) => setScores({ ...scores, [a.id]: Number(e.target.value) })} data-testid={`area-${a.id}`} />
              <div className="row-between small muted"><span>{a.low}</span><span>{a.high}</span></div>
            </div>
          ))}
          <button className="btn btn-primary" onClick={() => { const full = Object.fromEntries(AREAS.map((a) => [a.id, scores[a.id] ?? 5])); store.rateLife(week, full); setOpen(false); toast('Saved for this week'); }} data-testid="weekly-save">Save this week</button>
        </div>
      )}
      {mine && !open && (
        <div className="stack" style={{ gap: 8 }}>
          {AREAS.map((a) => {
            const v = mine.scores[a.id] ?? 0, d = base ? v - (base.scores[a.id] ?? v) : 0;
            return (
              <div key={a.id} className="area-row" data-testid={`score-${a.id}`}>
                <span className="small" style={{ width: 92 }}>{a.name}</span>
                <span className="area-bar" aria-hidden><i style={{ width: `${v * 10}%` }} /></span>
                <b className="tnum small" style={{ width: 22, textAlign: 'right' }}>{v}</b>
                <span className={`small tnum ${d > 0 ? 'going' : 'muted'}`} style={{ width: 30, textAlign: 'right' }}>{d > 0 ? `+${d}` : d < 0 ? d : ''}</span>
              </div>
            );
          })}
          {base && <p className="small muted" style={{ margin: 0 }}>Changes are compared with the week of {formatShortDate(base.week)}.</p>}
        </div>
      )}
    </section>
  );
}

function Reflection() {
  const data = useData();
  const life = data.life ?? emptyLife();
  const week = thisWeek();
  const prompt = promptFor(week);
  const saved = life.reflections.find((r) => r.week === week);
  const [text, setText] = useState(saved?.text ?? '');
  const toast = useToast();
  const crisis = detectSafety(text) === 'crisis';
  const past = life.reflections.filter((r) => r.week !== week).slice(-3).reverse();
  return (
    <section className="card stack" data-testid="life-reflect">
      <h2 className="eyebrow">This week’s question</h2>
      <p><b>{prompt}</b></p>
      <textarea className="input" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="A few honest lines is plenty" data-testid="reflect-text" />
      {crisis && <p className="small" role="alert">{SAFETY_REPLY.crisis}</p>}
      <button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} disabled={!text.trim() || text === saved?.text} onClick={() => { store.saveReflection(week, prompt, text.trim()); toast('Saved'); }} data-testid="reflect-save">{saved ? 'Update' : 'Save'}</button>
      {past.length > 0 && (
        <details className="small"><summary>Past reflections</summary>
          {past.map((r) => <div key={r.week} style={{ marginTop: 8 }}><span className="muted">Week of {formatShortDate(r.week)}: {r.prompt}</span><p>{r.text}</p></div>)}
        </details>
      )}
    </section>
  );
}

/** Two minutes of slow breathing: in 4, out 6. */
function BreatheSheet({ onClose }: { onClose: () => void }) {
  const [left, setLeft] = useState(120);
  useEffect(() => { const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(t); }, []);
  const phase = (120 - left) % 10 < 4 ? 'Breathe in' : 'Breathe out';
  return (
    <Sheet title="Two minutes" onClose={onClose}>
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }} data-testid="breathe">
        <div className="breathe-orb" aria-hidden />
        <b aria-live="polite">{left > 0 ? phase : 'Done. Notice how you feel.'}</b>
        <span className="small muted tnum">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left · in for 4, out for 6</span>
        <button className="btn btn-outline" onClick={onClose}>{left > 0 ? 'Stop' : 'Close'}</button>
      </div>
    </Sheet>
  );
}
