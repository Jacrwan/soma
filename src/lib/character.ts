import { SCHOOL_COLORS, colorsFor, ownSchool } from './schoolColors';
import { schoolName } from './schoolTeam';

/**
 * A student's character: what a study room shows in place of their face. Every
 * part is a separate choice, so any creature can wear any hat.
 * No bears or trees: those are Berkeley's and Stanford's mascots.
 */
export const KINDS = { frog: 'Frog', cat: 'Cat', axolotl: 'Axolotl', bunny: 'Bunny', duck: 'Duck', robot: 'Robot' } as const;
export const EYES = { amber: 'Amber', brown: 'Brown', green: 'Green', blue: 'Blue', violet: 'Violet' } as const;
export const HATS = { none: 'None', headphones: 'Headphones', beanie: 'Beanie', wizard: 'Wizard hat', crown: 'Crown', grad: 'Grad cap', sprout: 'Sprout' } as const;
export const EXTRAS = { none: 'None', glasses: 'Glasses', shades: 'Shades' } as const;
export const OUTFITS = { hoodie: 'Hoodie', knit: 'Knit sweater', stripes: 'Striped tee', overalls: 'Overalls', puffer: 'Puffer' } as const;
export const SCENES = { library: 'Library', night: 'Night window', cafe: 'Cafe', studio: 'Plain' } as const;
/** [name, lightness, chroma, hue] */
export const COLORS = {
  green: ['Green', 72, .17, 138], mint: ['Mint', 82, .1, 170], sky: ['Sky', 76, .11, 230], violet: ['Violet', 68, .14, 300], pink: ['Pink', 80, .11, 355], coral: ['Coral', 71, .16, 38],
  yellow: ['Yellow', 86, .15, 92], cream: ['Cream', 91, .035, 85], gray: ['Gray', 66, .015, 260], ink: ['Ink', 38, .03, 280],
} as const;

export type Kind = keyof typeof KINDS;
export type Color = keyof typeof COLORS;
export type Self = { kind: Kind; color: Color; eyes: keyof typeof EYES; hat: keyof typeof HATS; extra: keyof typeof EXTRAS; outfit: keyof typeof OUTFITS; cloth: Color | 'school'; scene: keyof typeof SCENES };
/** What each creature starts with. Choosing one leaves its clothes alone. */
export const NATURAL: Record<Kind, Pick<Self, 'color' | 'eyes'>> = { frog: { color: 'green', eyes: 'amber' }, cat: { color: 'gray', eyes: 'green' }, axolotl: { color: 'pink', eyes: 'brown' }, bunny: { color: 'cream', eyes: 'brown' }, duck: { color: 'yellow', eyes: 'brown' }, robot: { color: 'sky', eyes: 'blue' } };
/** Who you are until you choose. */
export const FIRST: Self = { kind: 'frog', ...NATURAL.frog, hat: 'headphones', extra: 'none', outfit: 'hoodie', cloth: 'school', scene: 'library' };

const PARTS = { kind: KINDS, color: COLORS, eyes: EYES, hat: HATS, extra: EXTRAS, outfit: OUTFITS, cloth: { ...COLORS, school: 0 }, scene: SCENES };
const ORDER = Object.keys(PARTS) as (keyof Self)[];
/** The character as one short word: `frog.green.amber.headphones.none.hoodie.school.library`. */
export const write = (c: Self) => ORDER.map(k => c[k]).join('.');
/** Null for anything that isn't one we could have written: it's saved data, so never trusted as-is. */
export const readSelf = (text: unknown): Self | null => {
  const v = typeof text === 'string' ? text.split('.') : [];
  return v.length === ORDER.length && ORDER.every((k, i) => Object.keys(PARTS[k]).includes(v[i])) ? Object.fromEntries(ORDER.map((k, i) => [k, v[i]])) as Self : null;
};
export const shuffle = (): Self => Object.fromEntries(ORDER.map(k => { const all = Object.keys(PARTS[k]); return [k, all[Math.floor(Math.random() * all.length)]]; })) as Self;

/** The color of a top in "your school's color": their university's, else the colors they see Soma in, else Soma's blue. */
export function topColor(told: Parameters<typeof colorsFor>[0]): { name: string; fill: string } {
  const school = ownSchool(told) ?? colorsFor(told);
  return school ? { name: `${schoolName(school)} color`, fill: SCHOOL_COLORS[school].fill[0] } : { name: 'Soma blue', fill: 'oklch(46% .19 266)' };
}
