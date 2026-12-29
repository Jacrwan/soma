import { useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { CAST, COLORS, type Kind, type Self } from './character';
import { useLab } from './lab';
import { usePuppet } from './pose';
import a from './Avatar.module.css';

/** Head outline, where its parts go, and how wide it is where a hat or ear sits. */
type Head = { d: string; eye: [number, number, number]; mouth: [number, number]; top: number; half: number; mid: number; ear: [number, number]; flat?: boolean };
const oval = (cy: number, rx: number, ry: number) => `M${100 - rx} ${cy}a${rx} ${ry} 0 1 1 ${rx * 2} 0a${rx} ${ry} 0 1 1 ${-rx * 2} 0z`;
const HEADS: Record<Kind, Head> = {
  frog: { d: 'M38 106c0-14 5-23 9-29-5-20 8-33 23-33 12 0 19 7 22 15h16c3-8 10-15 22-15 15 0 28 13 23 33 4 6 9 15 9 29 0 27-27 42-62 42s-62-15-62-42z', eye: [70, 67, 16.5], mouth: [112, 27], top: 60, half: 60, mid: 100, ear: [30, 52], flat: true },
  cat: { d: 'M42 100c0-32 24-50 58-50s58 18 58 50c0 30-25 47-58 47s-58-17-58-47z', eye: [75, 98, 13], mouth: [115, 9], top: 51, half: 57, mid: 98, ear: [36, 62] },
  axolotl: { d: oval(100, 63, 44), eye: [64, 98, 12], mouth: [108, 16], top: 57, half: 62, mid: 98, ear: [36, 64] },
  ghost: { d: 'M46 148V94c0-32 23-52 54-52s54 20 54 52v54c-8 8-16 8-24 0-9 8-19 8-30 0-11 8-21 8-30 0-8 8-16 8-24 0z', eye: [79, 92, 11], mouth: [112, 10], top: 42, half: 53, mid: 92, ear: [32, 54] },
  robot: { d: 'M46 78q0-22 22-22h64q22 0 22 22v44q0 24-24 24H70q-24 0-24-24z', eye: [78, 92, 11], mouth: [120, 15], top: 56, half: 54, mid: 98, ear: [34, 58] },
  bunny: { d: 'M50 104c0-30 21-48 50-48s50 18 50 48c0 28-20 44-50 44s-50-16-50-44z', eye: [79, 100, 11], mouth: [117, 9], top: 57, half: 49, mid: 100, ear: [22, 66] },
  mushroom: { d: 'M58 92h84c6 14 8 26 6 38-3 14-22 20-48 20s-45-6-48-20c-2-12 0-24 6-38z', eye: [80, 112, 10], mouth: [124, 9], top: 33, half: 58, mid: 100, ear: [36, 50], flat: true },
  duck: { d: oval(97, 50, 49), eye: [78, 88, 10.5], mouth: [104, 23], top: 49, half: 49, mid: 94, ear: [28, 58] },
  alien: { d: 'M42 86c0-30 24-46 58-46s58 16 58 46c0 32-34 64-58 64S42 118 42 86z', eye: [73, 92, 18], mouth: [126, 8], top: 41, half: 57, mid: 84, ear: [26, 50] },
  fox: { d: 'M36 104c8-6 10-14 14-24 8-18 26-27 50-27s42 9 50 27c4 10 6 18 14 24-12 26-36 45-64 45s-52-19-64-45z', eye: [76, 95, 11.5], mouth: [117, 9], top: 54, half: 54, mid: 94, ear: [34, 66] },
};
const INK = 'oklch(24% .03 285)';
const shades = (id: Exclude<Self['cloth'], 'school'>) => { const [, l, c, h] = COLORS[id]; return { base: `oklch(${l}% ${c} ${h})`, light: `oklch(${Math.min(97, l + 13)}% ${c * .55} ${h})`, dark: `oklch(${l - 15}% ${c * .95} ${h})`, deep: `oklch(${l - 26}% ${c * .8} ${h})`, ink: l < 50 ? 'oklch(88% .03 285)' : INK, blush: h > 120 && h < 260 && c > .05 ? `oklch(${l - 13}% ${c} ${h})` : 'oklch(70% .16 15)' }; };
type Shade = ReturnType<typeof shades>;
const both = (draw: (side: 1 | -1) => ReactNode) => <>{draw(-1)}{draw(1)}</>;

function Ears({ of, h, k }: { of: Self['ears']; h: Head; k: Shade }) {
  if (of === 'none') return null;
  const side = of === 'gills' || of === 'bolts', [x, y] = side ? [h.half - 4, h.mid - (of === 'gills' ? 10 : 0)] : h.ear, blush = 'oklch(80% .09 15)';
  const shape = {
    cat: <><path d="M-20 14C-17-10-8-26 2-32 13-24 20-6 22 16z" fill={k.base} /><path d="M-9 10C-7-6-3-15 2-20 8-14 12-2 13 12z" fill={blush} /></>,
    fox: <><path d="M-22 16C-20-16-8-42 6-52 18-34 24-8 22 18z" fill={k.base} /><path d="M-3-40Q3-49 6-52q8 11 11 24-9-5-20-12z" fill={k.deep} /><path d="M-9 10C-8-10-2-24 5-32c7 12 9 26 8 44z" fill={k.light} /></>,
    bunny: <><path d="M-13 14C-21-26-13-62 1-62s20 38 11 78z" fill={k.base} /><path d="M-5 8C-10-22-6-48 1-48s11 26 5 56z" fill={blush} /></>,
    round: <><circle cx="4" cy="-6" r="22" fill={k.base} /><circle cx="4" cy="-5" r="12.5" fill={blush} /></>,
    gills: <g fill="none" stroke={k.dark} strokeLinecap="round" strokeWidth="9"><path d="M0-10Q14-20 21-36" /><path d="M0 2Q20-2 34-12" /><path d="M0 14Q18 18 30 14" /><g strokeWidth="3" stroke={k.deep}><path d="M10-20l12-3M18-7l10-8M16 16l9-4" /></g></g>,
    antennae: <><path d="M0 8Q2-18 14-28" fill="none" stroke={k.dark} strokeWidth="5" strokeLinecap="round" /><circle cx="15" cy="-31" r="8.5" fill="oklch(88% .16 100)" /><circle cx="12.5" cy="-34" r="2.6" fill="#fff" opacity=".8" /></>,
    horns: <><path d="M-11 12C-12-6-4-22 14-30 10-14 12 0 13 14z" fill="oklch(90% .045 80)" /><path d="M-9 1q11 5 20 1M-5-9q8 4 15 1" fill="none" stroke="oklch(74% .06 70)" strokeWidth="2.5" /></>,
    tuft: null, bolts: <><rect x="-2" y="-13" width="11" height="26" rx="4" fill={k.dark} /><rect x="8" y="-8" width="7" height="16" rx="3.5" fill={k.deep} /></>,
  }[of];
  if (of === 'tuft') return <g className={a.sway} style={{ '--o': `100px ${h.top + 6}px`, '--k': 20 } as CSSProperties}><path d={`M90 ${h.top + 8}q-10-20 0-28 4 6 6 12 4-16 16-20-2 12-3 18 8-4 13-2-6 6-10 20z`} fill={k.base} /></g>;
  return both(s => <g key={s} className={side ? undefined : a.sway} style={{ '--o': `${100 + s * x}px ${y + 8}px`, '--k': of === 'bunny' || of === 'antennae' ? 26 : 12 } as CSSProperties}><g transform={`translate(${100 + s * x} ${y}) scale(${s} 1)`}>{shape}</g></g>);
}

function Eye({ of, x, y, r, side, k }: { of: Self['eyes']; x: number; y: number; r: number; side: 1 | -1; k: Shade }) {
  const eye = {
    glossy: <><ellipse rx={r * .82} ry={r} fill={INK} /><g className={a.gaze}><circle cx={-r * .25} cy={-r * .4} r={r * .3} fill="#fff" /><circle cx={r * .28} cy={r * .38} r={r * .14} fill="#fff" opacity=".7" /></g></>,
    big: <><circle r={r} fill="oklch(99% .005 90)" /><g className={a.look}><circle r={r * .6} fill={INK} /><circle cx={-r * .2} cy={-r * .24} r={r * .2} fill="#fff" /></g></>,
    sleepy: <><circle r={r} fill="oklch(99% .005 90)" /><g className={a.look}><circle cy={r * .22} r={r * .55} fill={INK} /></g><path d={`M${-r - 1.5} 0a${r + 1.5} ${r + 1.5} 0 0 1 ${r * 2 + 3} 0z`} fill={k.dark} /></>,
    sparkle: <><ellipse rx={r * .92} ry={r * 1.08} fill={INK} /><ellipse cy={r * .5} rx={r * .6} ry={r * .4} fill="oklch(62% .15 250)" /><g className={a.gaze}><path d={`M0 ${-r * .85}q${r * .1} ${r * .45} ${r * .5} ${r * .5}q${-r * .4} ${r * .08} ${-r * .5} ${r * .5}q${-r * .1} ${-r * .42} ${-r * .5} ${-r * .5}q${r * .4} ${-r * .05} ${r * .5} ${-r * .5}z`} fill="#fff" /></g></>,
    dots: <ellipse rx={r * .46} ry={r * .56} fill={INK} />,
    almond: <g transform={`rotate(${side * -24})`}><ellipse rx={r * .72} ry={r * 1.05} fill="oklch(20% .03 285)" /><ellipse cx={-r * .2} cy={-r * .45} rx={r * .16} ry={r * .26} fill="#fff" opacity=".85" /></g>,
    screen: <rect x={-r * .62} y={-r * .85} width={r * 1.24} height={r * 1.7} rx={r * .5} fill="oklch(90% .13 195)" />,
  }[of];
  const w = Math.max(7, r * .8);
  return <>
    <g className={side < 0 ? a.left : a.right} style={{ '--o': `${x}px ${y}px` } as CSSProperties}><g transform={`translate(${x} ${y})`}>{eye}</g></g>
    <path className={side < 0 ? a.shutLeft : a.shutRight} d={`M${x - w} ${y}q${w} ${w * .75} ${w * 2} 0`} fill="none" stroke={of === 'screen' ? 'oklch(90% .13 195)' : k.ink} strokeWidth="3.6" strokeLinecap="round" />
  </>;
}

function Mouth({ of, y, w, k }: { of: Self['mouth']; y: number; w: number; k: Shade }) {
  const n = of === 'cat' || of === 'teeth' ? Math.min(w, 11) : w, line = { fill: 'none', stroke: INK, strokeWidth: 3.2, strokeLinecap: 'round' as const };
  const open = <g className={a.open}><path d={`M${-n} 0Q0 ${n * .5} ${n} 0Q${n * .8} ${n * 1.15} 0 ${n * 1.15}T${-n} 0z`} fill="oklch(34% .09 15)" /><ellipse cy={n * .86} rx={n * .42} ry={n * .22} fill="oklch(70% .15 15)" /></g>;
  const nose = <path d="M-5.5-12.5q5.5-3 11 0-1 6-5.5 7.5-4.5-1.5-5.5-7.5z" fill="oklch(48% .09 10)" />;
  return (
    <g transform={`translate(100 ${y})`}><g className={a.grin}>{{
      smile: <>{open}<path d={`M${-n} 0Q0 ${n * .5} ${n} 0`} {...line} /></>,
      cat: <><g transform="translate(0 4)">{open}</g>{nose}<path d={`M${-n} 1Q${-n * .5} ${n * .8} 0 0Q${n * .5} ${n * .8} ${n} 1M0-5V0`} {...line} strokeWidth="2.8" /><path d="M-27-3l-20-5M-27 4l-20 2M27-3l20-5M27 4l20 2" {...line} strokeWidth="2" opacity=".45" /></>,
      fangs: <>{open}<path d={`M${-n} 0Q0 ${n * .5} ${n} 0`} {...line} /><path d={`M${-n * .62} ${n * .19}l3.5 9 4-8zM${n * .62} ${n * .19}l-3.5 9-4-8z`} fill="#fff" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" /></>,
      teeth: <><g transform="translate(0 3)">{open}</g>{nose}<rect x="-6" y="3" width="12" height="10" rx="2.5" fill="#fff" stroke={INK} strokeWidth="1.6" /><path d="M0 4v8" stroke={INK} strokeWidth="1.4" /><path d={`M${-n} 1Q${-n * .5} ${n * .7} 0 1Q${n * .5} ${n * .7} ${n} 1`} {...line} strokeWidth="2.8" /></>,
      bill: <><g className={a.jaw}><path d="M-17 5q17 15 34 0-3 15-17 15T-17 5z" fill="oklch(62% .16 48)" /></g><path d="M-25 5Q-16-4-8-9q8-4 16 0 8 5 17 14-12 7-25 7T-25 5z" fill="oklch(76% .16 58)" /><path d="M-7-3h2M5-3h2" {...line} strokeWidth="2.4" opacity=".6" /></>,
      bars: <><rect x="-20" y="-8" width="40" height="17" rx="5" fill={k.deep} /><g fill="oklch(90% .13 195)">{[-14, -7, 0, 7, 14].map((x, i) => <rect key={x} className={a.bar} style={{ '--k': [.6, 1, .7, 1, .6][i] } as CSSProperties} x={x - 1.8} y="-5.5" width="3.6" height="12" rx="1.8" />)}</g></>,
    }[of]}</g></g>
  );
}

/** The headphones' band goes behind the head, over the frog's eyes and the mushroom's cap. */
const band = (h: Head) => { const y = h.top - (h.flat ? 46 : 32); return `M${100 - h.half + 1} ${h.mid}C${100 - h.half} ${y} ${100 + h.half} ${y} ${100 + h.half - 1} ${h.mid}`; };
function Hat({ of, h }: { of: Self['hat']; h: Head }) {
  if (of === 'none') return null;
  if (of === 'headphones') return <>{both(s => <g key={s} transform={`translate(${100 + s * (h.half - 1)} ${h.mid}) scale(${s} 1)`}><rect x="-8" y="-18" width="13" height="36" rx="6" fill="oklch(35% .02 270)" /><rect x="1" y="-15" width="12" height="30" rx="6" fill="oklch(94% .008 90)" /></g>)}</>;
  const n = Math.min(1.08, h.half / 52) * (h.flat ? .86 : 1);
  return (
    <g className={a.sway} style={{ '--o': `100px ${h.top}px`, '--k': of === 'sprout' || of === 'flower' ? 22 : 5 } as CSSProperties}><g transform={`translate(100 ${h.top}) scale(${n})`}>{{
      beanie: <><path d="M-41 14c-2-34 16-47 41-47s43 13 41 47z" fill="oklch(62% .16 28)" /><path d="M-22-28q-8 18-8 36M0-33V8M22-28q8 18 8 36" stroke="oklch(54% .15 28)" strokeWidth="3" fill="none" /><rect x="-45" y="3" width="90" height="17" rx="8" fill="oklch(70% .15 32)" /><circle cy="-38" r="11" fill="oklch(95% .02 80)" /></>,
      wizard: <><path d="M-30 6Q-12-34 14-74q4 10 18 12Q18-54 21-38q2 24 10 44z" fill="oklch(42% .13 290)" /><path d="M-28 1q28 9 57-1l3 8q-32 12-63 1z" fill="oklch(84% .15 90)" /><ellipse cy="9" rx="54" ry="11" fill="oklch(47% .13 290)" /><path d="M-26 5q26 8 53 0" stroke="oklch(84% .15 90)" strokeWidth="6" fill="none" /><path d="M2-34l2 5 5 1-4 4 1 5-4-3-5 2 1-5-3-4h5z" fill="oklch(90% .13 95)" /></>,
      crown: <><path d="M-30 8l-5-36 18 14 17-23 17 23 18-14-5 36z" fill="oklch(83% .16 88)" /><path d="M-30 8h60l1-9h-62z" fill="oklch(72% .15 75)" /><circle cy="-10" r="5" fill="oklch(60% .19 20)" /><circle cx="-18" cy="-7" r="3.5" fill="oklch(65% .14 235)" /><circle cx="18" cy="-7" r="3.5" fill="oklch(65% .14 235)" /></>,
      grad: <><path d="M-31-10h62v18q-31 12-62 0z" fill="oklch(28% .02 280)" /><path d="M0-38l58 20L0 2l-58-20z" fill="oklch(36% .02 280)" /><path d="M0-18l42 5v22" stroke="oklch(83% .16 88)" strokeWidth="3" fill="none" /><path d="M38 8h8l2 13H36z" fill="oklch(83% .16 88)" /></>,
      sprout: <><path d="M0 6V-20" stroke="oklch(55% .14 140)" strokeWidth="5" strokeLinecap="round" /><path d="M0-18Q-6-40-30-38-26-16 0-18zM0-20Q8-44 32-40 28-16 0-20z" fill="oklch(70% .18 138)" /></>,
      flower: <g transform="translate(24 -2)">{[0, 72, 144, 216, 288].map(r => <ellipse key={r} cy="-12" rx="8.5" ry="11" transform={`rotate(${r})`} fill="oklch(96% .02 90)" />)}<circle r="8" fill="oklch(83% .16 85)" /></g>,
    }[of]}</g></g>
  );
}

function Extra({ of, h }: { of: Self['extra']; h: Head }) {
  const [x, y, r] = h.eye, d = 100 - x;
  if (of === 'glasses' || of === 'shades') { const g = Math.max(r + 5, 16), dark = of === 'shades'; return <g transform={`translate(100 ${y})`} fill={dark ? 'oklch(24% .02 280)' : 'oklch(100% 0 0 / .16)'} stroke={dark ? 'oklch(18% .02 280)' : 'oklch(33% .06 30)'} strokeWidth="4">{both(s => dark ? <path key={s} d={`M${s * (d - g)} ${-g * .6}h${s * g * 2}q${s * 2} ${g * 1.6} ${-s * g} ${g * 1.6}t${-s * g} ${-g * 1.6}z`} strokeLinejoin="round" /> : <circle key={s} cx={s * d} r={g} />)}<path d={`M${-(d - g)} -1q${d - g} -6 ${(d - g) * 2} 0`} fill="none" />{dark && both(s => <path key={s} d={`M${s * d - 8} ${-g * .3}l5 0`} stroke="#fff" strokeLinecap="round" opacity=".6" />)}</g>; }
  if (of === 'freckles') return <g fill={INK} opacity=".32">{both(s => <g key={s} transform={`translate(${100 + s * (d + 6)} ${Math.max(y + r + 8, h.mouth[0] - 9)})`}><circle cx="-5" r="2" /><circle cx="1" cy="4" r="2" /><circle cx="6" cy="-1" r="2" /></g>)}</g>;
  if (of === 'mustache') return <path transform={`translate(100 ${h.mouth[0] - 2})`} d="M0-3C-6-10-18-8-22 0c-3 5-8 5-11 2 2 9 23 11 33 1 10 10 31 8 33-1-3 3-8 3-11-2-4-8-16-10-22-3z" fill="oklch(33% .05 45)" />;
  return null;
}

function Body({ self, id }: { self: Self; id: string }) {
  const c = self.cloth === 'school' ? { base: 'var(--home)', light: 'color-mix(in oklab, var(--home) 68%, white)', dark: 'color-mix(in oklab, var(--home) 76%, black)', deep: 'color-mix(in oklab, var(--home) 55%, black)' } : shades(self.cloth);
  const d = 'M22 206c0-38 27-58 78-58s78 20 78 58z', white = 'oklch(97% .01 90)';
  return (
    <g className={a.body}>
      {self.outfit === 'hoodie' && <path d="M48 164c0-22 22-34 52-34s52 12 52 34c-16 14-88 14-104 0z" fill={c.dark} />}
      <path d={d} fill={self.outfit === 'overalls' ? white : self.outfit === 'shirt' ? white : c.base} />
      <clipPath id={`${id}b`}><path d={d} /></clipPath>
      <g clipPath={`url(#${id}b)`}>
        {self.outfit === 'stripes' && [164, 182, 200].map(y => <path key={y} d={`M10 ${y + 6}q90-22 180 0`} fill="none" stroke={white} strokeWidth="7" />)}
        {self.outfit === 'overalls' && <><path d="M62 176h76v34H62z" fill={c.base} /><path d="M66 180L52 146M134 180l14-34" stroke={c.dark} strokeWidth="12" /><circle cx="70" cy="183" r="4.5" fill="oklch(84% .14 88)" /><circle cx="130" cy="183" r="4.5" fill="oklch(84% .14 88)" /></>}
        {self.outfit === 'shirt' && <><path d="M93 158h14l-3 10 7 40H89l7-40z" fill={c.base} /><path d="M72 146l28 14-15 18zM128 146l-28 14 15 18z" fill="oklch(90% .012 90)" /></>}
        <ellipse className={a.shade} cx="100" cy="148" rx="50" ry="17" fill="oklch(15% .03 280)" opacity=".24" />
        {self.outfit === 'hoodie' && <><path d="M60 156q40 30 80 0" fill="none" stroke={c.dark} strokeWidth="9" strokeLinecap="round" /><path d="M88 170v20M112 170v16" stroke={c.light} strokeWidth="4" strokeLinecap="round" /></>}
      </g>
      {self.outfit === 'scarf' && <><path d="M116 156l20 4 4 40h-22z" fill={c.dark} /><path d="M52 150q48 28 96 0l3 14q-50 32-102 0z" fill={c.light} /><path d="M52 157q48 28 97 0" stroke={c.dark} strokeWidth="3" fill="none" /></>}
    </g>
  );
}

/** A character. `who` 0 is you, with whatever you chose on the character page. */
export default function Avatar({ who = 0, self, live, away = false, title }: { who?: number; self?: Self; live?: boolean; away?: boolean; title?: string }) {
  const lab = useLab(), ref = useRef<SVGSVGElement>(null), id = useId().replace(/\W/g, '');
  usePuppet(ref, live && !away ? (who === 0 ? 'me' : who) : undefined);
  const c = self ?? (who === 0 ? lab.self : CAST[who % CAST.length]), h = HEADS[c.kind], k = shades(c.color), [ex, ey, er] = h.eye;
  const skin = c.kind === 'mushroom' ? shades('cream') : k;
  return (
    <svg ref={ref} viewBox="0 0 200 200" className={a.avatar} data-away={away || undefined} data-kind={c.kind} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <radialGradient id={`${id}h`} cx=".4" cy=".24" r=".85"><stop offset="0" stopColor={skin.light} /><stop offset=".42" stopColor={skin.base} /><stop offset="1" stopColor={skin.dark} /></radialGradient>
      <Body self={c} id={id} />
      <g className={a.head}>
        {c.hat === 'headphones' && <path className={a.on} d={band(h)} fill="none" stroke="oklch(94% .008 90)" strokeWidth="8" />}
        <g className={a.behind}><Ears of={c.ears} h={h} k={k} /></g>
        <path d={h.d} fill={`url(#${id}h)`} />
        <clipPath id={`${id}c`}><path d={h.d} /></clipPath>
        <g clipPath={`url(#${id}c)`}><g className={a.patch}>
          {c.kind === 'frog' && <ellipse cx="100" cy="142" rx="50" ry="26" fill={k.light} opacity=".75" />}
          {c.kind === 'cat' && <><ellipse cx="100" cy="126" rx="28" ry="20" fill={k.light} /><path d="M100 46v20M84 48l5 16M116 48l-5 16" stroke={k.dark} strokeWidth="6" strokeLinecap="round" /></>}
          {c.kind === 'bunny' && <ellipse cx="100" cy="128" rx="25" ry="17" fill="oklch(98% .008 85)" />}
          {c.kind === 'fox' && <path d="M22 104q40-8 62 16 8 8 16-8 8 16 16 8 22-24 62-16-20 52-78 52T22 104z" fill="oklch(97% .015 80)" />}
          {c.kind === 'robot' && <rect x="56" y="70" width="88" height="42" rx="16" fill="oklch(25% .03 260)" />}
          {c.kind === 'alien' && <g fill={k.dark} opacity=".45"><circle cx="80" cy="54" r="5" /><circle cx="118" cy="50" r="7" /><circle cx="102" cy="61" r="3.5" /></g>}
        </g></g>
        {c.kind === 'mushroom' && <g className={a.cap}><radialGradient id={`${id}m`} cx=".4" cy=".15" r=".95"><stop offset="0" stopColor={k.light} /><stop offset=".4" stopColor={k.base} /><stop offset="1" stopColor={k.dark} /></radialGradient><path d="M28 88c0-34 30-56 72-56s72 22 72 56c0 14-28 20-72 20s-72-6-72-20z" fill={`url(#${id}m)`} /><g fill="oklch(97% .015 85)"><ellipse cx="62" cy="70" rx="12" ry="10" /><ellipse cx="106" cy="55" rx="15" ry="10" /><ellipse cx="146" cy="78" rx="10" ry="9" /><ellipse cx="96" cy="88" rx="7" ry="5" /></g></g>}
        <g className={a.features}>
          <g fill={skin.blush} opacity={c.kind === 'robot' ? 0 : .32}>{both(s => <ellipse key={s} cx={100 + s * (100 - ex + 9)} cy={Math.max(ey + er + 7, h.mouth[0] - 6)} rx="9" ry="6" />)}</g>
          {both(s => <Eye key={s} of={c.eyes} x={100 + s * (100 - ex)} y={ey} r={er} side={s} k={k} />)}
          {!h.flat && c.kind !== 'robot' && c.eyes !== 'almond' && both(s => <path key={s} className={a.brow} d={`M${100 + s * (100 - ex) - 8} ${ey - er - 6}q8 -5 16 0`} fill="none" stroke={c.color === 'ink' ? k.light : k.deep} strokeWidth="3.4" strokeLinecap="round" />)}
          <Extra of={c.extra === 'mustache' ? 'none' : c.extra} h={h} />
        </g>
        <g className={a.snout}><Mouth of={c.mouth} y={h.mouth[0]} w={h.mouth[1]} k={k} />{c.kind === 'frog' && <path d="M94 93v2M106 93v2" stroke={k.deep} strokeWidth="4" strokeLinecap="round" />}{c.extra === 'mustache' && <Extra of="mustache" h={h} />}</g>
        <g className={a.on}><Hat of={c.hat} h={h} /></g>
      </g>
      {away && <g className={a.zz} fill="none" stroke="var(--text-secondary)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"><path d="M156 44h14l-14 16h14" /><path d="M176 20h10l-10 12h10" strokeWidth="4" /></g>}
    </svg>
  );
}

/** Where the character is. Fills its box; the middle always shows. */
export function Scene({ of }: { of: Self['scene'] }) {
  const books = (y: number, seed: number) => Array.from({ length: 44 }, (_, i) => { const n = (i * 37 + seed * 53) % 11, tall = 26 + n; return n === 4 ? null : <rect key={i} x={i * 9.2 + 1} y={y - tall} width={n % 3 ? 8 : 6.5} height={tall} fill={`oklch(${46 + n * 2}% ${.05 + n % 4 * .015} ${[30, 60, 250, 150, 20, 280][n % 6]})`} />; });
  return (
    <svg className={a.scene} viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">{{
      library: <><rect width="400" height="220" fill="oklch(36% .035 50)" />{[52, 104, 156, 208].map((y, i) => <g key={y}>{books(y, i + 1)}<rect y={y} width="400" height="6" fill="oklch(50% .06 58)" /></g>)}<rect width="400" height="220" fill="oklch(30% .05 50 / .28)" /></>,
      night: <><rect width="400" height="220" fill="oklch(31% .045 275)" /><rect x="60" y="14" width="280" height="150" rx="6" fill="oklch(24% .06 268)" /><circle cx="266" cy="52" r="17" fill="oklch(94% .05 95)" /><circle cx="258" cy="47" r="15" fill="oklch(24% .06 268)" />{Array.from({ length: 26 }, (_, i) => <circle key={i} cx={68 + i * 67 % 266} cy={22 + i * 41 % 96} r={i % 3 ? 1 : 1.7} fill="oklch(95% .02 90)" />)}<path d="M60 164v-26h26v-18h22v26h34v-38h26v30h40v-22h28v26h30v-14h26v22h48v14z" fill="oklch(19% .04 270)" />{Array.from({ length: 14 }, (_, i) => <rect key={i} x={66 + i * 53 % 262} y={148 + i * 7 % 12} width="3" height="4" fill="oklch(84% .12 85)" />)}<path d="M200 14v150M60 88h280" stroke="oklch(44% .045 275)" strokeWidth="6" /><rect x="60" y="14" width="280" height="150" rx="6" fill="none" stroke="oklch(44% .045 275)" strokeWidth="9" /></>,
      pond: <><rect width="400" height="220" fill="oklch(87% .06 205)" /><circle cx="306" cy="42" r="21" fill="oklch(95% .08 95)" /><path d="M0 108q50-42 104-14 40-38 92-6 52-34 98 2 50-26 106 10v120H0z" fill="oklch(70% .11 150)" /><path d="M0 128h400v92H0z" fill="oklch(66% .085 215)" /><path d="M20 148h60M300 144h70M120 168h40M250 186h70M40 196h50" stroke="oklch(80% .06 210)" strokeWidth="3" strokeLinecap="round" /><g fill="oklch(62% .14 145)"><path d="M62 172a28 8 0 1 0 28 8l-28 0zM318 166a30 9 0 1 0 30 9l-30 0z" /></g><path d="M96 132V72M104 134V86M302 130V66M294 132V84" stroke="oklch(50% .1 140)" strokeWidth="3" /><path d="M96 76V60M104 90V76M302 70V52M294 88V74" stroke="oklch(45% .07 50)" strokeWidth="8" strokeLinecap="round" /></>,
      space: <><rect width="400" height="220" fill="oklch(22% .055 285)" />{Array.from({ length: 60 }, (_, i) => <circle key={i} cx={i * 83 % 400} cy={i * 47 % 214} r={i % 7 ? .9 : 1.9} fill="oklch(94% .03 90)" opacity={.5 + i % 5 / 10} />)}<circle cx="292" cy="58" r="30" fill="oklch(70% .13 45)" /><path d="M264 48q28 10 56-2M263 64q30 10 58-1" stroke="oklch(62% .13 38)" strokeWidth="5" fill="none" /><ellipse cx="292" cy="58" rx="50" ry="10" transform="rotate(-16 292 58)" fill="none" stroke="oklch(84% .07 80)" strokeWidth="4" strokeDasharray="124 64" strokeDashoffset="-2" /><circle cx="96" cy="150" r="17" fill="oklch(66% .1 220)" /><circle cx="90" cy="146" r="4" fill="oklch(58% .1 220)" /></>,
      cafe: <><rect width="400" height="220" fill="oklch(80% .055 65)" /><path d="M0 134h400v86H0z" fill="oklch(52% .065 50)" />{[90, 200, 310].map((x, i) => <g key={x}><path d={`M${x} 0v${26 + i % 2 * 12}`} stroke="oklch(35% .03 50)" strokeWidth="2.5" /><g transform={`translate(${x} ${26 + i % 2 * 12})`}><path d="M-17 15Q-15 0 0 0t17 15z" fill="oklch(42% .06 160)" /><ellipse cy="16" rx="10" ry="6" fill="oklch(95% .1 92)" /></g></g>)}<rect x="28" y="74" width="66" height="44" rx="3" fill="oklch(36% .03 160)" /><path d="M38 88h34M38 97h44M38 106h26" stroke="oklch(92% .02 90)" strokeWidth="3" strokeLinecap="round" /><path d="M296 112h78" stroke="oklch(42% .06 48)" strokeWidth="6" /><path d="M308 94h15v15h-15zM332 98h12v11h-12zM352 90h13v19h-13z" fill="oklch(93% .02 85)" /></>,
    }[of]}</svg>
  );
}
