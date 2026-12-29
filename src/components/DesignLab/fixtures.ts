import type { SchoolId } from './schools';

/** All made up. The lab's clock stands at Thursday, February 25, 2027, 3:12 PM: week 6. */
export type Subject = { id: string; name: string; color: string; minutes: number; week: number };
export const SUBJECTS: Subject[] = [
  { id: 'cs', name: 'CS 61B', color: 'var(--subject-2)', minutes: 72, week: 348 },
  { id: 'math', name: 'Math 54', color: 'var(--subject-4)', minutes: 50, week: 236 },
  { id: 'econ', name: 'Econ 1', color: 'var(--subject-3)', minutes: 0, week: 142 },
  { id: 'hist', name: 'History 7B', color: 'var(--subject-5)', minutes: 43, week: 134 },
];
export const subject = (id: string) => SUBJECTS.find(s => s.id === id)!;

/** Hours of the day as decimals. */
export type Block = { id: number; subject?: string; title: string; from: number; to: number; done?: boolean };
export const PLAN: Block[] = [
  { id: 1, subject: 'hist', title: 'Read chapter 9', from: 9, to: 9.75, done: true },
  { id: 2, title: 'CS 61B lecture', from: 10, to: 11 },
  { id: 3, subject: 'math', title: 'Problem set 5, 1 to 6', from: 11.5, to: 12.4, done: true },
  { id: 4, subject: 'cs', title: 'Project 2: hash map tests', from: 14.4, to: 16 },
  { id: 5, title: 'Econ 1 section', from: 16.5, to: 17.5 },
  { id: 6, subject: 'econ', title: 'Elasticity worksheet', from: 19, to: 20 },
  { id: 7, subject: 'math', title: 'Problem set 5, 7 to 12', from: 20.25, to: 21.25 },
];
export const NOW = 15.2;
export const clock = (h: number) => {
  const m = Math.round(h * 60), hh = Math.floor(m / 60) % 24;
  return `${hh % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
};
export const span = (minutes: number) => {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
};
export const num = (n: number) => Math.round(n).toLocaleString('en-US');

export type Friend = { id: string; name: string; user: string; school: SchoolId; subject?: string; minutes: number; day: [number, number][]; look: number };
export const FRIENDS: Friend[] = [
  { id: 'ana', name: 'Ana', user: 'ana.studies', school: 'berkeley', subject: 'Organic Chem', minutes: 96, day: [[9.5, 11], [13.6, 15.2]], look: 1 },
  { id: 'theo', name: 'Theo', user: 'theo_k', school: 'stanford', subject: 'CS 106B', minutes: 41, day: [[8.5, 9.6], [12, 13], [14.5, 15.2]], look: 2 },
  { id: 'mina', name: 'Mina', user: 'minabun', school: 'berkeley', subject: 'Statistics', minutes: 28, day: [[10.2, 11.7], [14.7, 15.2]], look: 3 },
  { id: 'ravi', name: 'Ravi', user: 'ravi.p', school: 'stanford', subject: 'Physics 41', minutes: 112, day: [[13.3, 15.2]], look: 4 },
  { id: 'jo', name: 'Jo', user: 'jolin', school: 'berkeley', minutes: 0, day: [[8, 10.5]], look: 5 },
];
export const online = FRIENDS.filter(f => f.subject);

/** This week so far, the weeks before it, and people studying this minute. */
export const WEEK: Record<SchoolId, number> = { berkeley: 1388, stanford: 1421 };
export const PAST: Record<SchoolId, number[]> = { berkeley: [812, 1180, 1544, 1720, 1905], stanford: [740, 1216, 1498, 1875, 1760] };
export const TODAY: Record<SchoolId, number> = { berkeley: 296, stanford: 271 };
export const LIVE: Record<SchoolId, number> = { berkeley: 312, stanford: 298 };
export const total = (s: SchoolId) => PAST[s].reduce((a, b) => a + b, WEEK[s]);
export const WEEK_NO = 6;
export const MINE = { week: 14 + 20 / 60, season: 96.5, streak: 11, best: 19 };

/** A whole made-up season for the map: 16 weeks both schools are in session. */
export const SEASON: Record<SchoolId, number[]> = {
  berkeley: [812, 1180, 1544, 1720, 1905, 2010, 2260, 2480, 2115, 1990, 2390, 2610, 2550, 2870, 3120, 3400],
  stanford: [740, 1216, 1498, 1875, 1760, 2144, 2095, 2310, 2420, 2205, 2280, 2705, 2430, 2790, 3260, 3180],
};

export type Badge = { id: string; name: string; how: string; got: boolean };
export const BADGES: Badge[] = [
  { id: 'first', name: 'First hour', how: 'Study one hour for your school', got: true },
  { id: 'ten', name: 'Ten-day streak', how: 'Study ten days in a row', got: true },
  { id: 'swing', name: 'Swing hour', how: 'Study in an hour that changed the lead', got: true },
  { id: 'border', name: 'Border week', how: 'Study 10 hours in a week your school won', got: true },
  { id: 'hundred', name: '100 hours', how: '3h 30m to go this season', got: false },
];
/** People on the list for schools that aren't in yet. */
export const WAITING = [{ name: 'UCLA', n: 64 }, { name: 'USC', n: 41 }, { name: 'Harvard', n: 22 }, { name: 'Yale', n: 17 }];
