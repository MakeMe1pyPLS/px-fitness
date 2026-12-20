// Owner dashboard: who's on track and who's slipping, from what each client chose to share.
// Pure (unit-tested). Nothing is guessed: every flag says which shared number caused it.
import type { CoachShare } from './social';

export type ClientState = 'quiet' | 'slipping' | 'new' | 'on-track';
export interface ClientStatus { state: ClientState; daysSince: number | null; w7: number; w28: number; reasons: string[] }

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

export function clientStatus(sh: CoachShare, today: string): ClientStatus {
  const recent = sh.recent ?? [];
  const last = sh.stats?.last ?? recent.map((r) => r.date).sort().pop() ?? null;
  const inLast = (n: number) => recent.filter((r) => daysBetween(r.date, today) < n && daysBetween(r.date, today) >= 0).length;
  const w7 = sh.stats?.w7 ?? inLast(7), w28 = sh.stats?.w28 ?? inLast(28);
  const daysSince = last ? Math.max(0, daysBetween(last, today)) : null;
  const reasons: string[] = [];
  if (daysSince === null) return { state: 'new', daysSince, w7, w28, reasons: ['No workouts logged yet'] };
  if (daysSince >= 14) reasons.push(`No workout in ${daysSince} days`);
  else if (daysSince >= 7) reasons.push(`Last workout ${daysSince} days ago`);
  else if (w28 >= 6 && w7 === 0) reasons.push('Usually trains, nothing this week');
  const ck = (sh.checkins ?? []).filter((c) => daysBetween(c.date, today) < 7);
  const stress = ck.map((c) => c.stress).filter((x): x is number => typeof x === 'number');
  if (stress.length >= 2 && stress.reduce((a, b) => a + b, 0) / stress.length >= 4) reasons.push('High stress in check-ins this week');
  const sleep = ck.map((c) => c.sleepHours).filter((x): x is number => typeof x === 'number');
  if (sleep.length >= 2 && sleep.reduce((a, b) => a + b, 0) / sleep.length < 6) reasons.push('Sleeping under 6 hours');
  if (sh.life?.habits7 != null && sh.life.habitsSet && sh.life.habits7 < 0.3) reasons.push(`Habits: ${Math.round(sh.life.habits7 * 100)}% done this week`);
  if (sh.life?.stress7 != null && sh.life.stress7 >= 4 && !reasons.some((r) => r.startsWith('High stress'))) reasons.push('Life Coach: stressed most days');
  const state: ClientState = daysSince >= 14 ? 'quiet' : reasons.length ? 'slipping' : 'on-track';
  return { state, daysSince, w7, w28, reasons };
}

const ORDER: Record<ClientState, number> = { quiet: 0, slipping: 1, new: 2, 'on-track': 3 };
export function sortClients<T extends { status: ClientStatus }>(list: T[]): T[] {
  return [...list].sort((a, b) => ORDER[a.status.state] - ORDER[b.status.state] || (b.status.daysSince ?? -1) - (a.status.daysSince ?? -1));
}
