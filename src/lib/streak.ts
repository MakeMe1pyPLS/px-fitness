// Workout streak, counted in workout days. Rest days never break it: only a scheduled
// training day (Profile.trainingDays) that passes without a workout resets it.
// Today doesn't count against you until it's over. Training on a rest day still adds +1.
// With no schedule set, it breaks only after 3 days in a row with no workout.
// Pure (unit-tested).
import type { Session } from './types';

export interface WorkoutStreak { current: number; best: number; todayDone: boolean; todayIsTraining: boolean; atRisk: boolean }

const DAY = 86400000;
const key = (t: number) => new Date(t).toISOString().slice(0, 10);
const parse = (d: string) => Date.parse(d + 'T12:00:00Z');
const weekday = (d: string) => new Date(parse(d)).getUTCDay();

export function workoutStreak(sessions: Pick<Session, 'plannedFor' | 'status'>[], trainingDays: number[], today: string): WorkoutStreak {
  const done = new Set(sessions.filter((s) => s.status === 'completed' && s.plannedFor <= today).map((s) => s.plannedFor));
  const sched = new Set(trainingDays.filter((d) => d >= 0 && d <= 6));
  const scheduled = (d: string) => sched.has(weekday(d));
  const todayDone = done.has(today), todayIsTraining = sched.size ? scheduled(today) : false;
  if (!done.size) return { current: 0, best: 0, todayDone, todayIsTraining, atRisk: false };
  const first = [...done].sort()[0];

  // Walk forward from the first workout, keeping a running streak.
  let run = 0, best = 0, gap = 0;
  for (let t = parse(first); t <= parse(today); t += DAY) {
    const d = key(t);
    if (done.has(d)) { run++; gap = 0; }
    else if (d === today) { /* today isn't over yet */ }
    else if (sched.size ? scheduled(d) : ++gap >= 3) { run = 0; gap = 0; }
    best = Math.max(best, run);
  }
  return { current: run, best, todayDone, todayIsTraining, atRisk: run > 0 && todayIsTraining && !todayDone };
}
