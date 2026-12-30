import { useState, type CSSProperties } from 'react';
import { Shuffle } from 'lucide-react';
import { COLORS, EXTRAS, EYES, HATS, KINDS, NATURAL, OUTFITS, SCENES, shuffle, type Color, type Kind, type Self } from '../../lib/character';
import type { useCharacter } from '../../lib/useCharacter';
import ui from '../shared/ui.module.css';
import Avatar, { Scene } from './Avatar';
import styles from './Character.module.css';

const TABS = ['Character', 'Face', 'Outfit', 'Scene'] as const;
type Part = Exclude<keyof Self, 'kind' | 'color' | 'cloth'>;
const PARTS: Record<string, [Part, string, Record<string, string>][]> = {
  Face: [['eyes', 'Eyes', EYES], ['extra', 'Glasses', EXTRAS]],
  Outfit: [['hat', 'Hat', HATS], ['outfit', 'Top', OUTFITS]],
  Scene: [['scene', 'Behind you', SCENES]],
};
const swatch = (id: Color) => { const [, l, c, h] = COLORS[id]; return `oklch(${l}% ${c} ${h})`; };

/** Everything there is to pick, on its own page and beside a room. A room has its own places, so there it's without the scene. */
export default function Choose({ who: { self, top, dress }, scene = true }: { who: ReturnType<typeof useCharacter>; scene?: boolean }) {
  const [tab, setTab] = useState<typeof TABS[number]>('Character'), tabs = scene ? TABS : TABS.slice(0, 3);
  const put = (part: Partial<Self>) => dress({ ...self, ...part });
  return (
    <>
      <div className={styles.tabs}>
        <div className={ui.seg} role="group" aria-label="Part to change">{tabs.map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
        <button type="button" className={ui.btn} onClick={() => dress(shuffle())} aria-label="Surprise me" title="Surprise me"><Shuffle size={15} aria-hidden="true" /><span>Surprise me</span></button>
      </div>
      {tab === 'Character' && <>
        <ul className={styles.kinds}>{(Object.keys(KINDS) as Kind[]).map(k => (
          <li key={k}><button type="button" aria-pressed={self.kind === k} onClick={() => put({ kind: k, ...NATURAL[k] })}>
            <Avatar self={{ ...self, kind: k, ...NATURAL[k], hat: 'none', extra: 'none' }} top={top.fill} />{KINDS[k]}
          </button></li>
        ))}</ul>
        <Colors label="Color" value={self.color} onPick={color => put({ color })} />
      </>}
      {PARTS[tab]?.map(([part, label, all]) => (
        <fieldset key={part} className={styles.parts} data-scene={part === 'scene' || undefined}><legend>{label}</legend>
          {Object.entries(all).map(([id, name]) => (
            <button key={id} type="button" aria-pressed={self[part] === id} onClick={() => put({ [part]: id })}>
              <span className={styles.thumb}>{part === 'scene' ? <Scene of={id as Self['scene']} /> : <Avatar self={{ ...self, [part]: id }} top={top.fill} />}</span>{name}
            </button>
          ))}
        </fieldset>
      ))}
      {tab === 'Outfit' && <Colors label="Top color" value={self.cloth} school={top} onPick={cloth => put({ cloth })} onSchool={() => put({ cloth: 'school' })} />}
    </>
  );
}

/** Whether it's saved, and what to do when it isn't. */
export function Saving({ who: { saving, again } }: { who: ReturnType<typeof useCharacter> }) {
  return saving === 'failed'
    ? <p role="alert" className={styles.failed}>Couldn’t save your character. <button type="button" className={ui.textBtn} onClick={again}>Try again</button></p>
    : <p role="status" className={styles.saved}>{saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : ''}</p>;
}

function Colors({ label, value, school, onPick, onSchool }: { label: string; value: Self['cloth']; school?: { name: string; fill: string }; onPick: (c: Color) => void; onSchool?: () => void }) {
  const one = (name: string, color: string, on: boolean, pick?: () => void) => <button key={name} type="button" aria-pressed={on} aria-label={name} title={name} style={{ '--c': color } as CSSProperties} onClick={pick} />;
  return (
    <fieldset className={styles.colors}><legend>{label}</legend>
      {school && one(school.name, school.fill, value === 'school', onSchool)}
      {(Object.keys(COLORS) as Color[]).map(id => one(COLORS[id][0], swatch(id), value === id, () => onPick(id)))}
    </fieldset>
  );
}
