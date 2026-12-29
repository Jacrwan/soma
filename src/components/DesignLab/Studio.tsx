import { useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Shuffle, Video, VideoOff } from 'lucide-react';
import Avatar, { Scene } from './Avatar';
import { CameraView, useCamera } from './Camera';
import { COLORS, EXTRAS, EYES, HATS, KINDS, NATURAL, OUTFITS, SCENES, shuffle, type Kind, type Self } from './character';
import { useLab } from './lab';
import { Frame, Title } from './parts';
import { act, usePointerFace, type Act } from './pose';
import s from './Lab.module.css';
import c from './Studio.module.css';

const FACES: [Act, string][] = [['talk', 'Talk'], ['smile', 'Smile'], ['gasp', 'Surprised'], ['sad', 'Sad'], ['cry', 'Cry'], ['mad', 'Angry'], ['wink', 'Wink'], ['yawn', 'Yawn']];
/** Pulls a face on your character, for a mockup with no camera to see one. */
export function Faces() {
  return <div className={c.faces} role="group" aria-label="Pull a face">{FACES.map(([id, name]) => <button key={id} className={s.ghost} onClick={() => act(id)}>{name}</button>)}</div>;
}
const swatch = (id: keyof typeof COLORS) => { const [, l, ch, h] = COLORS[id]; return `oklch(${l}% ${ch} ${h})`; };

type Part = Exclude<keyof Self, 'kind' | 'color' | 'cloth'>;
const TABS: { name: string; parts: [Part, string, Record<string, string>][] }[] = [
  { name: 'Face', parts: [['eyes', 'Eyes', EYES], ['extra', 'Glasses', EXTRAS]] },
  { name: 'Outfit', parts: [['hat', 'Hat', HATS], ['outfit', 'Top', OUTFITS]] },
  { name: 'Scene', parts: [['scene', 'Behind you', SCENES]] },
];

export default function Studio() {
  const lab = useLab(), stage = useRef<HTMLDivElement>(null), { search } = useLocation(), [tab, setTab] = useState('Character'), cam = useCamera();
  usePointerFace(stage);
  const me = lab.self, put = (p: Partial<Self>) => lab.dress({ ...me, ...p });
  const colors = (value: string, on: (id: never) => void, school: boolean, label: string) => (
    <fieldset className={c.colors}><legend>{label}</legend>
      {school && <button aria-pressed={value === 'school'} aria-label={`${lab.home.name} color`} title={`${lab.home.name} color`} style={{ '--c': 'var(--home)' } as CSSProperties} onClick={() => on('school' as never)} />}
      {(Object.keys(COLORS) as (keyof typeof COLORS)[]).map(id => <button key={id} aria-pressed={value === id} aria-label={COLORS[id][0]} title={COLORS[id][0]} style={{ '--c': swatch(id) } as CSSProperties} onClick={() => on(id as never)} />)}
    </fieldset>
  );
  const open = TABS.find(t => t.name === tab);
  return (
    <Frame page="Your character" nav="rail">
      <Title side={<Link className={s.btn} to={`/design-lab/rooms-2${search}`}>Use it in a room</Link>}>Your character</Title>
      <div className={c.page}>
        <section className={c.live} aria-label="Live preview">
          <div className={c.stage} ref={stage}><Scene of={me.scene} /><Avatar live title={`Your character: ${KINDS[me.kind]}`} /></div>
          <div className={c.try} data-cam={cam.status !== 'off' || undefined}>
            <CameraView cam={cam} />
            <div>
              {cam.live || cam.busy
                ? <><button className={s.ghost} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>{cam.live && <button className={s.ghost} onClick={cam.center}>Look straight, then recenter</button>}</>
                : <><button className={s.btn} onClick={cam.on}><Video size={15} aria-hidden="true" />Try it with your camera</button><Faces /></>}
              <p className={s.quiet}>{cam.live ? 'Turn, blink, smile, talk. The picture never leaves this device.' : 'Your camera is read on this device and never sent. Without it, your pointer turns the head.'}</p>
            </div>
          </div>
        </section>
        <section className={c.edit}>
          <div className={c.tabs}>
            <div className={s.seg} role="group" aria-label="Part to change">{['Character', ...TABS.map(t => t.name)].map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
            <button className={s.ghost} onClick={() => lab.dress(shuffle())} aria-label="Surprise me"><Shuffle size={15} aria-hidden="true" /><span>Surprise me</span></button>
          </div>
          {!open && <>
            <ul className={c.kinds}>{(Object.keys(KINDS) as Kind[]).map(k => <li key={k}><button aria-pressed={me.kind === k} onClick={() => put({ kind: k, ...NATURAL[k] })}><Avatar self={{ ...me, kind: k, ...NATURAL[k], hat: 'none', extra: 'none' }} />{KINDS[k]}</button></li>)}</ul>
            {colors(me.color, id => put({ color: id }), false, 'Color')}
          </>}
          {open?.parts.map(([part, label, all]) => (
            <fieldset key={part} className={c.parts} data-scene={part === 'scene' || undefined}><legend>{label}</legend>
              {Object.entries(all).map(([id, name]) => <button key={id} aria-pressed={me[part] === id} onClick={() => put({ [part]: id })}>
                <span className={c.thumb}>{part === 'scene' ? <Scene of={id as Self['scene']} /> : <Avatar self={{ ...me, [part]: id }} />}</span>{name}
              </button>)}
            </fieldset>
          ))}
          {tab === 'Outfit' && colors(me.cloth, id => put({ cloth: id }), true, 'Top color')}
        </section>
      </div>
    </Frame>
  );
}
