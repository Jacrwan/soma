/**
 * Schools are data: add a row here and every mockup can use it. Plain names and
 * colors only, never a logo, seal, wordmark or mascot.
 *
 * Terms (looked up 2026-12-28; schools can change them):
 *   Berkeley: registrar.berkeley.edu, 2026-27 calendar, instruction begins Jan 19.
 *     The May 14 end came from a third-party page; check it before building.
 *   Stanford: studentservices.stanford.edu, future academic calendars.
 */
export type SchoolId = 'berkeley' | 'stanford';
export type School = {
  id: SchoolId;
  name: string;
  campus: [lon: number, lat: number];
  /** `fill` carries white text; `ink` is text on the page, light then dark mode; `spark` is the second color. */
  fill: string; ink: [string, string]; spark: string; hue: number;
  terms: { name: string; start: string; end: string }[];
};
export const SCHOOLS: Record<SchoolId, School> = {
  berkeley: {
    id: 'berkeley', name: 'Berkeley', campus: [-122.2585, 37.8719], hue: 255,
    fill: 'oklch(39% .115 255)', ink: ['oklch(41% .12 255)', 'oklch(76% .11 250)'], spark: 'oklch(80% .155 84)',
    terms: [{ name: 'Spring semester', start: '2027-01-19', end: '2027-05-14' }],
  },
  stanford: {
    id: 'stanford', name: 'Stanford', campus: [-122.1697, 37.4275], hue: 22,
    fill: 'oklch(44% .165 22)', ink: ['oklch(45% .165 22)', 'oklch(75% .13 20)'], spark: 'oklch(81% .07 78)',
    terms: [{ name: 'Winter quarter', start: '2027-01-04', end: '2027-03-19' }, { name: 'Spring quarter', start: '2027-03-29', end: '2027-06-09' }],
  },
};
export const rivalOf = (id: SchoolId): SchoolId => id === 'berkeley' ? 'stanford' : 'berkeley';
