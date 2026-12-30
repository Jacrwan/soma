/**
 * The school-vs-school race (school_race_migration.sql). The database works
 * out the totals and answers with whole hours per school and this student's
 * own time; nobody else's time ever reaches the browser.
 */
import { useEffect, useState } from 'react';
import { lastSeen, remember } from './lastSeen';
import { SCHOOL_COLORS } from './schoolColors';
import { schoolName, type Rival } from './schoolTeam';

export type RaceSchool = {
  school: string;
  /** People still missing before its hours show. */
  need: number;
  /** The season so far. Null until enough people have joined. */
  hours: number | null;
  terms: { name: string; starts: string; ends: string }[];
};
export type RaceWeek = { week: string; ends: string; hours: Record<string, number | null> };
export type Race = {
  /** Dates are Pacific, YYYY-MM-DD. */
  today: string; season: string; starts: string; ends: string;
  /** Today, or during a break the day it goes on. Null once the season is over. */
  next_day: string | null;
  my_school: string | null;
  /** The student's school first, or the first pair. */
  schools: RaceSchool[];
  weeks: RaceWeek[];
  /** Own counted seconds by week. Null when their school isn't in the race. */
  mine: Record<string, number> | null;
};

/** 'closed': the database isn't set up for it yet. */
export type RaceState = { race: Race } | 'loading' | 'closed' | 'failed';

export const raceColors = (race: Race) => {
  const [a, b] = race.schools.map(s => SCHOOL_COLORS[s.school as Rival]?.ink ?? ['var(--text-secondary)', 'var(--text-secondary)']);
  return { '--home-light': a[0], '--home-dark': a[1], '--away-light': b[0], '--away-dark': b[1] };
};

const noon = (day: string) => new Date(`${day}T12:00:00`);
const daysBetween = (a: string, b: string) => Math.round((+noon(b) - +noon(a)) / 86_400_000);
export const dayLabel = (day: string, long = false) =>
  noon(day).toLocaleDateString('en-US', long ? { weekday: 'long', month: 'long', day: 'numeric' } : { month: 'short', day: 'numeric' });
export const hoursLabel = (n: number) => n.toLocaleString('en-US');
export const timeLabel = (seconds: number) => {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
};

/** Where the season is: not started, a week being counted, a break, or over. */
export function raceNow(race: Race) {
  const phase = race.today < race.starts ? 'before' : !race.next_day ? 'over' : race.next_day > race.today ? 'break' : 'on';
  const week = phase === 'on' ? race.weeks[race.weeks.length - 1] : undefined;
  return { phase, week, number: race.weeks.length, daysLeft: week ? daysBetween(race.today, week.ends) + 1 : 0 } as const;
}

export type Score = [home: number, away: number];
export function score(race: Race, week?: RaceWeek): Score | null {
  const [a, b] = race.schools.map(s => week ? week.hours[s.school] ?? null : s.hours);
  return a === null || b === null || a === undefined || b === undefined ? null : [a, b];
}

const hoursOf = (n: number) => `${hoursLabel(n)} hour${n === 1 ? '' : 's'}`;
/** "Stanford leads by 33 hours", or "Dead even". */
export function gapLine(race: Race, s: Score, verb = 'leads'): string {
  const d = s[0] - s[1];
  if (!d) return 'Dead even';
  return `${schoolName(race.schools[d > 0 ? 0 : 1].school)} ${verb} by ${hoursOf(Math.abs(d))}`;
}
export const leftLine = (days: number) => days <= 1 ? 'Last day' : `${days} days left`;

/** Which schools' hours are still hidden, in words. Empty when both show. */
export const waitingLines = (race: Race) => race.schools.filter(s => s.need > 0)
  .map(s => `${schoolName(s.school)}’s hours show once ${s.need} more ${s.need === 1 ? 'person joins' : 'people join'}.`);

export const myWeek = (race: Race, week?: RaceWeek) => (week && race.mine?.[week.week]) || 0;
export const mySeason = (race: Race) => Object.values(race.mine ?? {}).reduce((a, b) => a + b, 0);

async function ask(): Promise<RaceState> {
  try {
    const { data, error } = await (await import('./supabase')).supabase.rpc('school_race');
    if (error) return error.code === 'PGRST202' || error.code === '42883' ? 'closed' : 'failed';
    const race = data as Race | null;
    return race && Array.isArray(race.schools) && race.schools.length === 2 && Array.isArray(race.weeks) ? { race } : 'closed';
  } catch { return 'failed'; }
}

/** The race, read again when a session is saved, on coming back to the tab, and once a minute while it's in view. */
export function useRace(userId: string): [RaceState, () => void] {
  const [state, setState] = useState<RaceState>(() => { const kept = lastSeen<Race>('race')?.value; return kept ? { race: kept } : 'loading'; });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true, busy = false, stale = false;
    const load = async () => {
      if (busy) { stale = true; return; }
      busy = true;
      const next = await ask();
      busy = false;
      if (!live) return;
      if (typeof next === 'object') remember(userId, 'race', next.race); else if (next === 'closed') remember(userId, 'race', undefined);
      // A failed refresh keeps what's on the page.
      setState(was => next === 'failed' && typeof was === 'object' ? was : next);
      if (stale) { stale = false; void load(); }
    };
    const seen = () => { if (document.visibilityState === 'visible') void load(); };
    void load();
    const timer = window.setInterval(seen, 60_000);
    window.addEventListener('soma_insights_changed', load);
    document.addEventListener('visibilitychange', seen);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('soma_insights_changed', load); document.removeEventListener('visibilitychange', seen); };
  }, [userId, again]);
  return [state, () => { setState('loading'); setAgain(n => n + 1); }];
}
