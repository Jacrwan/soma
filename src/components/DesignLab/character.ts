/**
 * A student's character: what everyone else sees in place of their face. Every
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
export type Self = { kind: Kind; color: keyof typeof COLORS; eyes: keyof typeof EYES; hat: keyof typeof HATS; extra: keyof typeof EXTRAS; outfit: keyof typeof OUTFITS; cloth: keyof typeof COLORS | 'school'; scene: keyof typeof SCENES };
/** What each creature starts with. Choosing one leaves its clothes alone. */
export const NATURAL: Record<Kind, Pick<Self, 'color' | 'eyes'>> = { frog: { color: 'green', eyes: 'amber' }, cat: { color: 'gray', eyes: 'green' }, axolotl: { color: 'pink', eyes: 'brown' }, bunny: { color: 'cream', eyes: 'brown' }, duck: { color: 'yellow', eyes: 'brown' }, robot: { color: 'sky', eyes: 'blue' } };
const make = (kind: Kind, p: Partial<Self>): Self => ({ kind, ...NATURAL[kind], hat: 'none', extra: 'none', outfit: 'hoodie', cloth: 'school', scene: 'library', ...p });
/** You first, then the made-up students (`look` in fixtures.ts). */
export const CAST: Self[] = [
  make('frog', { hat: 'headphones' }),
  make('axolotl', { extra: 'glasses', outfit: 'overalls', cloth: 'violet', scene: 'cafe' }),
  make('robot', { outfit: 'knit', cloth: 'coral', scene: 'night' }),
  make('cat', { color: 'ink', eyes: 'amber', hat: 'wizard', outfit: 'stripes', cloth: 'violet', scene: 'night' }),
  make('duck', { hat: 'beanie', outfit: 'puffer', cloth: 'sky', scene: 'cafe' }),
  make('bunny', { hat: 'sprout', outfit: 'knit', cloth: 'green' }),
];

const PARTS = { kind: KINDS, color: COLORS, eyes: EYES, hat: HATS, extra: EXTRAS, outfit: OUTFITS, cloth: { ...COLORS, school: 0 }, scene: SCENES };
const ORDER = Object.keys(PARTS) as (keyof Self)[];
/** The character as one word for the address bar, so a link shows the one you made. */
export const write = (c: Self) => ORDER.map(k => c[k]).join('.');
export const read = (text: string | null): Self | null => {
  const v = (text ?? '').split('.');
  return v.length === ORDER.length && ORDER.every((k, i) => v[i] in PARTS[k]) ? Object.fromEntries(ORDER.map((k, i) => [k, v[i]])) as Self : null;
};
export const shuffle = (): Self => Object.fromEntries(ORDER.map(k => { const all = Object.keys(PARTS[k]); return [k, all[Math.floor(Math.random() * all.length)]]; })) as Self;
