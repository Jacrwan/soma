/**
 * School colors across the app. A student sees their own school's, from the
 * university they told us, until they pick others in Settings → Appearance.
 * Plain colors only: no logos, seals or mascots.
 *
 * A new school is one entry here (and a name in schoolTeam.ts). The rest of the
 * app reads the tokens in index.css under [data-colors].
 */
import { RIVALS, type Rival } from './schoolTeam';

export type SchoolColors = {
  /** The university's exact names in src/data/universities.json: "Berkeley City College" is another school. */
  universities: string[];
  /** The hue the pages' greys lean toward. */
  hue: number;
  /** Behind white text: the sidebar and the main buttons. Light, then dark. */
  fill: [string, string];
  /** On the page: links, bars, the leaderboard. Light, then dark. */
  ink: [string, string];
};

export const SCHOOL_COLORS: Record<Rival, SchoolColors> = {
  'berkeley.edu': {
    universities: ['University of California, Berkeley'], hue: 255,
    fill: ['oklch(39% .115 255)', 'oklch(54% .12 255)'],
    ink: ['oklch(41% .12 255)', 'oklch(76% .11 250)'],
  },
  'stanford.edu': {
    universities: ['Stanford University'], hue: 22,
    fill: ['oklch(44% .165 22)', 'oklch(56% .165 22)'],
    ink: ['oklch(45% .165 22)', 'oklch(75% .13 20)'],
  },
};
export const COLOR_SCHOOLS = Object.keys(RIVALS) as Rival[];

/** What the student picked. 'school', or nothing yet, follows their university. */
export type ColorPick = 'school' | 'soma' | Rival;
type Told = { university?: { name: string }; colors?: unknown };

const isSchool = (v: unknown): v is Rival => COLOR_SCHOOLS.includes(v as Rival);

/** The student's own school, if it has colors. */
export const ownSchool = (told: Told): Rival | null =>
  COLOR_SCHOOLS.find(s => SCHOOL_COLORS[s].universities.includes(told.university?.name ?? '')) ?? null;

/** The school whose colors to show, or null for Soma's blue. Settings are never trusted as-is. */
export const colorsFor = (told: Told): Rival | null =>
  told.colors === 'soma' ? null : isSchool(told.colors) ? told.colors : ownSchool(told);

/** Puts a school's colors on the page, or takes them off. */
export function paintColors(school: Rival | null) {
  const { dataset, style } = document.documentElement;
  if (school) dataset.colors = school; else delete dataset.colors;
  const c = school && SCHOOL_COLORS[school];
  const vars = { hue: c && String(c.hue), fill: c && c.fill[0], 'fill-dark': c && c.fill[1], ink: c && c.ink[0], 'ink-dark': c && c.ink[1] };
  for (const [name, value] of Object.entries(vars)) {
    if (value) style.setProperty(`--school-${name}`, value); else style.removeProperty(`--school-${name}`);
  }
}
