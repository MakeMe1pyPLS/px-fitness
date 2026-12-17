// Life Coach: the life around the training. A weekly check on six areas, a 30-second
// daily check-in, up to three daily habits with streaks, one reflection a week, and
// plain tips worked out from the member's own entries. Everything stays on the device.
// This is coaching, not therapy: anything that sounds like a crisis gets crisis
// resources first (same on-device check as the workout check-in).
import { addDays, toDateKey, weekStart } from './dates';

export type AreaId = 'sleep' | 'stress' | 'energy' | 'confidence' | 'relationships' | 'purpose';
export const AREAS: { id: AreaId; name: string; low: string; high: string }[] = [
  { id: 'sleep', name: 'Sleep', low: 'Running on empty', high: 'Waking up rested' },
  { id: 'stress', name: 'Calm', low: 'Stressed out', high: 'Steady and calm' },
  { id: 'energy', name: 'Energy', low: 'Drained', high: 'Charged up' },
  { id: 'confidence', name: 'Confidence', low: 'Doubting myself', high: 'Backing myself' },
  { id: 'relationships', name: 'People', low: 'Disconnected', high: 'Supported' },
  { id: 'purpose', name: 'Purpose', low: 'Drifting', high: 'Clear on what matters' },
];

export interface Habit { id: string; name: string; why: string }
export const HABITS: Habit[] = [
  { id: 'sleep7', name: '7+ hours of sleep', why: 'Sleep is when muscle repairs and mood resets.' },
  { id: 'walk10', name: '10-minute walk outside', why: 'Daylight and easy movement lower stress.' },
  { id: 'water', name: 'Drink 8 glasses of water', why: 'Even mild dehydration drags energy and focus.' },
  { id: 'screens', name: 'No phone 30 min before bed', why: 'Falls asleep faster, sleeps deeper.' },
  { id: 'journal', name: 'Write 2 lines in a journal', why: 'Getting it out of your head makes it lighter.' },
  { id: 'breathe', name: '2 minutes of slow breathing', why: 'Long exhales switch the body out of fight-or-flight.' },
  { id: 'reach', name: 'Reach out to one person', why: 'Connection is one of the strongest mood boosters.' },
  { id: 'plan', name: 'Plan tomorrow in 3 bullets', why: 'A clear first step beats a long to-do list.' },
  { id: 'read', name: 'Read 10 pages', why: 'Small daily reps compound, same as training.' },
  { id: 'gratitude', name: 'Name 1 thing you’re grateful for', why: 'Trains your attention toward what’s working.' },
];
export const MAX_HABITS = 3;

/** One question a week, rotating. */
export const PROMPTS = [
  'What’s one thing you did this week that you’re proud of?',
  'What drained you this week, and what’s one way to protect against it next week?',
  'Who helped you this week? Did you tell them?',
  'What would make next week 10% better?',
  'What are you avoiding, and what’s the smallest step toward it?',
  'When did you feel most like yourself this week?',
  'What habit is quietly holding you back?',
  'What does the strongest version of you do on a hard day?',
];

export interface LifeDay { win?: string; weight?: string; stress?: number; sleep?: number; habits: string[] }
export interface LifeData {
  habits: string[];                                  // chosen habit ids (max 3)
  days: Record<string, LifeDay>;                     // by date key
  checks: { week: string; scores: Partial<Record<AreaId, number>> }[]; // weekly area ratings 1–10
  reflections: { week: string; prompt: string; text: string }[];
}
export const emptyLife = (): LifeData => ({ habits: [], days: {}, checks: [], reflections: [] });

export const promptFor = (week: string) => {
  const n = Math.floor(Date.parse(week + 'T12:00:00') / (7 * 864e5));
  return PROMPTS[((n % PROMPTS.length) + PROMPTS.length) % PROMPTS.length];
};

/** Days in a row the habit was done, ending today (or yesterday if today isn't ticked yet). */
export function streak(life: LifeData, habit: string, today = toDateKey(new Date())): number {
  let d = life.days[today]?.habits.includes(habit) ? today : addDays(today, -1);
  let n = 0;
  while (life.days[d]?.habits.includes(habit)) { n++; d = addDays(d, -1); }
  return n;
}

export function latestCheck(life: LifeData) { return life.checks.length ? life.checks[life.checks.length - 1] : null; }
export function previousCheck(life: LifeData) { return life.checks.length > 1 ? life.checks[life.checks.length - 2] : null; }

/** Last 7 days of daily check-ins (oldest first), skipping empty days. */
export function lastWeek(life: LifeData, today = toDateKey(new Date())) {
  const out: (LifeDay & { date: string })[] = [];
  for (let i = 6; i >= 0; i--) { const d = addDays(today, -i); if (life.days[d]) out.push({ ...life.days[d], date: d }); }
  return out;
}

export interface Tip { id: string; text: string; action?: 'breathe' | 'lighter' | 'book' | 'habit'; habit?: string }

/**
 * Plain, rule-based tips from the member's own entries. Each says what it noticed.
 * Never more than three, most specific first.
 */
export function lifeTips(life: LifeData, today = toDateKey(new Date())): Tip[] {
  const wk = lastWeek(life, today);
  const tips: Tip[] = [];
  const stressDays = wk.filter((d) => (d.stress ?? 0) >= 4).length;
  const sleeps = wk.map((d) => d.sleep).filter((x): x is number => typeof x === 'number');
  const avgSleep = sleeps.length ? sleeps.reduce((a, b) => a + b, 0) / sleeps.length : null;
  if (stressDays >= 3) tips.push({ id: 'stress', text: `Stress was high on ${stressDays} of your last 7 days. Two minutes of slow breathing (in 4, out 6) is the fastest reset; try it now.`, action: 'breathe' });
  if (avgSleep !== null && sleeps.length >= 3 && avgSleep < 6.5) tips.push({ id: 'sleep', text: `You’ve averaged about ${avgSleep.toFixed(1)} hours of sleep. On short-sleep days, keep training lighter and protect your bedtime tonight.`, action: life.habits.includes('screens') ? 'lighter' : 'habit', habit: 'screens' });
  const cur = latestCheck(life), prev = previousCheck(life);
  if (cur) {
    const low = AREAS.filter((a) => (cur.scores[a.id] ?? 10) <= 4);
    if (low.length) tips.push({ id: 'low', text: `${low.map((a) => a.name).join(' and ')} ${low.length > 1 ? 'are' : 'is'} low this week. Pick one small habit for it rather than fixing everything at once.`, action: 'habit', habit: low[0].id === 'relationships' ? 'reach' : low[0].id === 'purpose' ? 'plan' : low[0].id === 'confidence' ? 'journal' : low[0].id === 'sleep' ? 'sleep7' : 'breathe' });
    if (prev) {
      const up = AREAS.filter((a) => (cur.scores[a.id] ?? 0) - (prev.scores[a.id] ?? 0) >= 2);
      if (up.length) tips.push({ id: 'up', text: `${up.map((a) => a.name).join(', ')} went up 2+ points since last week. Whatever you changed, keep doing it.` });
    }
  }
  const wins = wk.filter((d) => d.win?.trim()).length;
  if (wk.length >= 4 && wins === 0) tips.push({ id: 'wins', text: 'You’ve checked in but haven’t logged a win. Small ones count: you showed up, you drank water, you went to bed on time.' });
  if (!tips.length && wk.length >= 5) tips.push({ id: 'steady', text: 'Five or more check-ins this week. Consistency is the whole game; keep it going.' });
  return tips.slice(0, 3);
}

export const thisWeek = (today = toDateKey(new Date())) => weekStart(today);
