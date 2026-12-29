/**
 * A student's character: what everyone else sees in place of their face. Every
 * part is a separate choice, so a frog can wear bunny ears and a wizard hat.
 * No bears or trees: those are Berkeley's and Stanford's mascots.
 */
export const KINDS = { frog: 'Frog', cat: 'Cat', axolotl: 'Axolotl', ghost: 'Ghost', robot: 'Robot', bunny: 'Bunny', mushroom: 'Mushroom', duck: 'Duck', alien: 'Alien', fox: 'Fox' } as const;
export const EARS = { none: 'None', cat: 'Pointed', fox: 'Big pointed', bunny: 'Long', round: 'Round', gills: 'Gills', antennae: 'Antennae', horns: 'Horns', tuft: 'Tuft', bolts: 'Bolts' } as const;
export const EYES = { glossy: 'Glossy', big: 'Wide', sleepy: 'Sleepy', sparkle: 'Sparkle', dots: 'Dots', almond: 'Alien', screen: 'Screen' } as const;
export const MOUTHS = { smile: 'Smile', cat: 'Whiskers', fangs: 'Fangs', teeth: 'Big teeth', bill: 'Bill', bars: 'Speaker' } as const;
export const HATS = { none: 'None', headphones: 'Headphones', beanie: 'Beanie', wizard: 'Wizard hat', crown: 'Crown', grad: 'Grad cap', sprout: 'Sprout', flower: 'Flower' } as const;
export const EXTRAS = { none: 'None', glasses: 'Glasses', shades: 'Shades', freckles: 'Freckles', mustache: 'Mustache' } as const;
export const OUTFITS = { hoodie: 'Hoodie', stripes: 'Stripes', shirt: 'Shirt and tie', scarf: 'Scarf', overalls: 'Overalls' } as const;
export const SCENES = { library: 'Library', night: 'Night window', pond: 'Pond', space: 'Space', cafe: 'Cafe' } as const;
/** [name, lightness, chroma, hue] */
export const COLORS = {
  green: ['Green', 72, .17, 138], mint: ['Mint', 82, .1, 170], sky: ['Sky', 76, .11, 230], violet: ['Violet', 68, .14, 300], pink: ['Pink', 80, .11, 355], coral: ['Coral', 71, .16, 38],
  yellow: ['Yellow', 86, .15, 92], cream: ['Cream', 91, .035, 85], gray: ['Gray', 66, .015, 260], ink: ['Ink', 38, .03, 280],
} as const;

export type Kind = keyof typeof KINDS;
export type Self = {
  kind: Kind; color: keyof typeof COLORS; ears: keyof typeof EARS; eyes: keyof typeof EYES; mouth: keyof typeof MOUTHS;
  hat: keyof typeof HATS; extra: keyof typeof EXTRAS; outfit: keyof typeof OUTFITS; cloth: keyof typeof COLORS | 'school'; scene: keyof typeof SCENES;
};
/** What each character starts with. Choosing one changes its own parts and leaves what it wears alone. */
export const NATURAL: Record<Kind, Pick<Self, 'color' | 'ears' | 'eyes' | 'mouth'>> = {
  frog: { color: 'green', ears: 'none', eyes: 'big', mouth: 'smile' },
  cat: { color: 'gray', ears: 'cat', eyes: 'glossy', mouth: 'cat' },
  axolotl: { color: 'pink', ears: 'gills', eyes: 'dots', mouth: 'smile' },
  ghost: { color: 'cream', ears: 'none', eyes: 'glossy', mouth: 'smile' },
  robot: { color: 'sky', ears: 'bolts', eyes: 'screen', mouth: 'bars' },
  bunny: { color: 'cream', ears: 'bunny', eyes: 'glossy', mouth: 'teeth' },
  mushroom: { color: 'coral', ears: 'none', eyes: 'dots', mouth: 'smile' },
  duck: { color: 'yellow', ears: 'tuft', eyes: 'glossy', mouth: 'bill' },
  alien: { color: 'mint', ears: 'antennae', eyes: 'almond', mouth: 'smile' },
  fox: { color: 'coral', ears: 'fox', eyes: 'glossy', mouth: 'cat' },
};
const make = (kind: Kind, p: Partial<Self>): Self => ({ kind, ...NATURAL[kind], hat: 'none', extra: 'none', outfit: 'hoodie', cloth: 'school', scene: 'library', ...p });
/** You first, then the made-up students (`look` in fixtures.ts). */
export const CAST: Self[] = [
  make('frog', { hat: 'headphones' }),
  make('axolotl', { extra: 'glasses', outfit: 'overalls', cloth: 'violet', scene: 'pond' }),
  make('robot', { outfit: 'scarf', cloth: 'coral', scene: 'space' }),
  make('cat', { color: 'ink', eyes: 'big', hat: 'wizard', outfit: 'stripes', cloth: 'violet', scene: 'night' }),
  make('duck', { hat: 'beanie', outfit: 'shirt', cloth: 'sky', scene: 'cafe' }),
  make('ghost', { hat: 'sprout', extra: 'freckles', outfit: 'scarf', cloth: 'green' }),
];

const PARTS = { kind: KINDS, color: COLORS, ears: EARS, eyes: EYES, mouth: MOUTHS, hat: HATS, extra: EXTRAS, outfit: OUTFITS, cloth: { ...COLORS, school: 0 }, scene: SCENES };
const ORDER = Object.keys(PARTS) as (keyof Self)[];
/** The character as one word for the address bar, so a link shows the one you made. */
export const write = (c: Self) => ORDER.map(k => c[k]).join('.');
export const read = (text: string | null): Self | null => {
  const v = (text ?? '').split('.');
  return v.length === ORDER.length && ORDER.every((k, i) => v[i] in PARTS[k]) ? Object.fromEntries(ORDER.map((k, i) => [k, v[i]])) as Self : null;
};
export const shuffle = (): Self => Object.fromEntries(ORDER.map(k => { const all = Object.keys(PARTS[k]); return [k, all[Math.floor(Math.random() * all.length)]]; })) as Self;
