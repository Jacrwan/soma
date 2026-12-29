import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Shuffle, Video, VideoOff } from 'lucide-react';
import { COLORS, EXTRAS, EYES, HATS, KINDS, NATURAL, OUTFITS, SCENES, shuffle, type Color, type Kind, type Self } from '../../lib/character';
import { useCharacter } from '../../lib/useCharacter';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Avatar, { Scene, canDraw } from './Avatar';
import { CameraView, useCamera } from './Camera';
import { act, usePointerFace, type Act } from './pose';
import styles from './Character.module.css';

const FACES: [Act, string][] = [['talk', 'Talk'], ['smile', 'Smile'], ['gasp', 'Surprised'], ['sad', 'Sad'], ['cry', 'Cry'], ['mad', 'Angry'], ['wink', 'Wink'], ['yawn', 'Yawn']];
const TABS = ['Character', 'Face', 'Outfit', 'Scene'] as const;
type Part = Exclude<keyof Self, 'kind' | 'color' | 'cloth'>;
const PARTS: Record<string, [Part, string, Record<string, string>][]> = {
  Face: [['eyes', 'Eyes', EYES], ['extra', 'Glasses', EXTRAS]],
  Outfit: [['hat', 'Hat', HATS], ['outfit', 'Top', OUTFITS]],
  Scene: [['scene', 'Behind you', SCENES]],
};
const swatch = (id: Color) => { const [, l, c, h] = COLORS[id]; return `oklch(${l}% ${c} ${h})`; };

/**
 * Your character (2026-12-29): who a study room shows in place of your face.
 * Saved with the student's settings. The camera is read in this tab
 * (three/tracker.ts); no picture is sent or kept.
 */
export default function CharacterPage() {
  const { self, top, dress, saving, again } = useCharacter();
  const stage = useRef<HTMLDivElement>(null), cam = useCamera();
  const [tab, setTab] = useState<typeof TABS[number]>('Character'), [drawn, setDrawn] = useState(true);
  usePointerFace(stage);
  useEffect(() => { let live = true; void canDraw().then(ok => { if (live) setDrawn(ok); }); return () => { live = false; }; }, []);
  const put = (part: Partial<Self>) => dress({ ...self, ...part });

  return (
    <div className={frame.frame}>
      <PageHeader title="Your character" description="In a study room, people see this instead of your face.">
        <p role="status" className={styles.saved}>{saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : ''}</p>
      </PageHeader>
      {saving === 'failed' && <p role="alert" className={styles.failed}>Couldn’t save your character. <button type="button" className={ui.textBtn} onClick={again}>Try again</button></p>}
      <div className={styles.page}>
        <section aria-label="Preview">
          <div className={styles.stage} ref={stage}><Scene of={self.scene} /><Avatar live self={self} top={top.fill} title={`Your character: ${KINDS[self.kind]}`} /></div>
          {drawn ? (
            <div className={styles.try} data-cam={cam.status !== 'off' || undefined}>
              <CameraView cam={cam} />
              <div>
                {cam.live || cam.busy ? (
                  <div className={styles.faces}>
                    <button type="button" className={ui.btn} onClick={cam.off}><VideoOff size={15} aria-hidden="true" />Turn camera off</button>
                    {cam.live && <button type="button" className={ui.btn} onClick={cam.center}>Look straight, then recenter</button>}
                  </div>
                ) : <>
                  <button type="button" className={ui.primary} onClick={() => void cam.on()}><Video size={15} aria-hidden="true" />Try it with your camera</button>
                  <div className={styles.faces} role="group" aria-label="Pull a face">{FACES.map(([id, name]) => <button key={id} type="button" className={ui.btn} onClick={() => act(id)}>{name}</button>)}</div>
                </>}
                <p className={styles.note}>{cam.live ? 'Turn, blink, smile, talk. The picture never leaves this device.' : 'Your camera is read on this device and never sent. Without it, the head follows your pointer or finger.'}</p>
              </div>
            </div>
          ) : <p className={styles.note}>This browser can’t show characters in 3D, so you see a letter here. You can still choose one. It may help to turn on hardware acceleration in your browser’s settings.</p>}
        </section>

        <section aria-label="Change your character">
          <div className={styles.tabs}>
            <div className={styles.seg} role="group" aria-label="Part to change">{TABS.map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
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
        </section>
      </div>
    </div>
  );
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
