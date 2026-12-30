import { useEffect, useRef, useState } from 'react';
import { Video, VideoOff } from 'lucide-react';
import { KINDS } from '../../lib/character';
import { useCharacter } from '../../lib/useCharacter';
import PageHeader from '../shared/PageHeader';
import frame from '../shared/PageHeader.module.css';
import ui from '../shared/ui.module.css';
import Avatar, { Scene, canDraw } from './Avatar';
import { CameraView, useCamera } from './Camera';
import Choose from './Choose';
import Faces from './Faces';
import { usePointerFace } from './pose';
import styles from './Character.module.css';

/**
 * Your character (2026-12-29): who a study room shows in place of your face.
 * Saved with the student's settings. The camera is read in this tab
 * (three/tracker.ts); no picture is sent or kept.
 */
export default function CharacterPage() {
  const who = useCharacter(), { self, top, saving, again } = who;
  const stage = useRef<HTMLDivElement>(null), cam = useCamera();
  const [drawn, setDrawn] = useState(true);
  usePointerFace(stage);
  useEffect(() => { let live = true; void canDraw().then(ok => { if (live) setDrawn(ok); }); return () => { live = false; }; }, []);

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
                  <Faces />
                </>}
                <p className={styles.note}>{cam.live ? 'Turn, blink, smile, talk. The picture never leaves this device.' : 'Your camera is read on this device and never sent. Without it, the head follows your pointer or finger.'}</p>
              </div>
            </div>
          ) : <p className={styles.note}>This browser can’t show characters in 3D, so you see a letter here. You can still choose one. It may help to turn on hardware acceleration in your browser’s settings.</p>}
        </section>

        <section aria-label="Change your character">
          <Choose who={who} />
        </section>
      </div>
    </div>
  );
}
