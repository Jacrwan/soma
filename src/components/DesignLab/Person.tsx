/** Stands in for real camera video in the window-seats mockup. The avatars themselves are characters: Avatar.tsx. */
const PEOPLE = [
  { skin: '#c98d66', hair: '#2b211d', top: '#3f6b8c', cut: 'short', extra: 'phones' },
  { skin: '#f0c7a2', hair: '#6b3b22', top: '#b5573d', cut: 'long', extra: '' },
  { skin: '#8a5a3c', hair: '#1d1716', top: '#5a7d4f', cut: 'curls', extra: 'glasses' },
  { skin: '#f3d3b5', hair: '#1f1d24', top: '#7a5c9e', cut: 'bob', extra: '' },
  { skin: '#b97a50', hair: '#231a17', top: '#c08a2e', cut: 'cap', extra: '' },
  { skin: '#eebf9b', hair: '#b4703a', top: '#4a6670', cut: 'bun', extra: 'glasses' },
] as const;

export default function Person({ who = 0, turn = 0, tilt = 0, blink = false, away = false, title }: { who?: number; turn?: number; tilt?: number; blink?: boolean; away?: boolean; title?: string }) {
  const p = PEOPLE[who % PEOPLE.length], x = turn * 5, y = tilt * 4;
  const hair = { short: 'M31 45c-2-20 9-27 20-27s22 7 19 27c-3-9-7-13-12-14-8 2-19 1-24 4-2 3-2 6-3 10z', long: 'M27 74c-1-14 0-27 2-36 3-14 12-20 21-20s19 6 21 20c2 9 3 22 2 36-3 3-8 3-10 1V44c-4-6-8-10-14-12-6 4-11 7-13 13v30c-2 2-6 2-9-1z', curls: 'M30 46c-7-3-6-12 0-14-1-8 7-12 12-10 4-6 13-6 16-1 7-2 13 4 11 10 6 3 6 12 1 15-2-6-4-10-8-12-8 3-18 2-24 0-4 3-6 7-8 12z', bob: 'M29 60c-3-12-3-23 0-30 4-9 12-12 21-12s18 3 21 12c3 7 3 18 0 30-3 2-6 1-7-1V40c-10 0-19-1-26-5-2 6-2 14-2 24-2 2-5 3-7 1z', cap: 'M30 38c0-13 9-20 20-20s20 7 20 20c-12-3-28-3-40 0z', bun: 'M31 45c-2-17 7-25 14-26a7 7 0 1 1 10 0c8 1 17 9 14 26-3-8-7-12-11-14-7 3-17 3-22 5-3 2-4 5-5 9z' }[p.cut];
  return (
    <svg viewBox="0 0 100 100" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ opacity: away ? .45 : 1 }}>
      <path d="M14 104c0-21 15-30 36-30s36 9 36 30z" fill={p.top} />
      <path d={`M42 64h16v12c-3 6-13 6-16 0z`} fill={p.skin} style={{ filter: 'brightness(.86)' }} />
      <g transform={`translate(${x * .7} ${y * .7}) rotate(${turn * 5} 50 66)`}>
        {p.cut === 'long' && <path d="M29 42h42v34c-12 5-30 5-42 0z" fill={p.hair} />}
        <ellipse cx={31.5 - x * .3} cy="49" rx="4" ry="5.5" fill={p.skin} /><ellipse cx={68.5 - x * .3} cy="49" rx="4" ry="5.5" fill={p.skin} />
        <path d="M32 42c0-15 8-21 18-21s18 6 18 21c0 17-8 28-18 28S32 59 32 42z" fill={p.skin} />
        <g transform={`translate(${x} ${y})`}>
          {away ? <g stroke="#2a211e" strokeWidth="1.8" strokeLinecap="round"><path d="M39 49h6M55 49h6" /></g> : <>
            <ellipse cx="42" cy="48" rx="2.3" ry={blink ? .4 : 2.9} fill="#2a211e" /><ellipse cx="58" cy="48" rx="2.3" ry={blink ? .4 : 2.9} fill="#2a211e" />
          </>}
          <path d="M38 42.5c2-1.6 5-1.6 7-.4M55 42.100c2-1.200 5-1.200 7 .4" stroke={p.hair} strokeWidth="1.7" fill="none" strokeLinecap="round" />
          <path d="M50 50c1 3 1.500 4 0 5M46 61c2.500 1.800 5.500 1.800 8 0" stroke="#2a211e" strokeOpacity=".65" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          {p.extra === 'glasses' && <g fill="none" stroke="#2a211e" strokeWidth="1.6"><circle cx="42" cy="48.500" r="6" /><circle cx="58" cy="48.500" r="6" /><path d="M48 48.500h4" /></g>}
        </g>
        <path d={hair} fill={p.cut === 'cap' ? p.top : p.hair} />
        {p.cut === 'cap' && <path d={`M${30 + x} 38c12-4 28-4 ${44} 1 0 3-2 4-5 4-11-3-25-3-37-1z`} fill={p.top} style={{ filter: 'brightness(.8)' }} />}
        {p.extra === 'phones' && <g><path d="M30 48c-2-22 8-32 20-32s22 10 20 32" fill="none" stroke="#e9e6e0" strokeWidth="3.4" /><rect x="26" y="43" width="7" height="14" rx="3.500" fill="#e9e6e0" /><rect x="67" y="43" width="7" height="14" rx="3.500" fill="#e9e6e0" /></g>}
      </g>
    </svg>
  );
}
