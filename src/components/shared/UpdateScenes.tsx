import type { CSSProperties } from 'react';
import { Check, ChevronRight, Pin } from 'lucide-react';
import styles from './UpdateScenes.module.css';

/**
 * The little animations on the update card's slides: the real interface in
 * miniature, drawn and moved with CSS, so nothing is downloaded. Each plays
 * only while its slide is on screen. Its resting look is its last frame, which
 * is all that shows with reduced motion. Decorative: the slide's words say it.
 */
export default function UpdateScene({ scene }: { scene: 'rows' | 'plan' | 'loose' | 'together' | 'brief' | 'chat' }) {
  return <div className={styles.scene} data-scene={scene} aria-hidden="true">{SCENES[scene]}</div>;
}

const SCENES = {
  rows: <div className={styles.day}>
    {[['2:25', 'Problem set 7', '25 min'], ['3:00', 'Flashcards', '30 min'], ['5:00', 'Chapter 9', '45 min']].map(([t, n, m], i) => <div key={n} className={i === 1 ? styles.looked : undefined} style={{ '--i': i } as CSSProperties}>
      <span>{t}</span><i data-tone={i} /><b>{n}</b>{i === 1 && <em><u>Focus</u><u><Check size={12} /></u></em>}<small>{m}</small>
    </div>)}
  </div>,
  plan: <>
    <div className={styles.hour} style={{ top: 22 }}>1 PM</div><div className={styles.hour} style={{ top: 112 }}>5 PM</div>
    <div className={styles.ghost} />
    <div className={`${styles.block} ${styles.mover}`}><b>Lab 11</b><span className={styles.why}>You hadn’t started it</span></div>
    <div className={styles.undo}>Put it back</div>
  </>,
  brief: <div className={styles.list}>
    {[['Announcement', 'Missing homework'], ['Graded', 'Project 4 · 38 / 40'], ['Date moved', 'Quiz 9 is now Friday']].map(([a, b], i) => <div key={a} className={styles.news} style={{ '--i': i } as CSSProperties}><small>{a}</small><b>{b}</b></div>)}
  </div>,
  loose: <div className={styles.ask}>
    <p><b>16.5</b> has 20 min left from yesterday.</p>
    <div><u className={styles.fill}>Plan it at 4:30</u><u>It’s done</u><u>Leave it</u><small>1 of 3<ChevronRight size={13} /></small></div>
  </div>,
  together: <div className={styles.both}>
    <small>30 min overlap</small>
    <div><span>1:00–2:15</span><b>Lecture</b></div>
    <div><span>1:45–2:45</span><b>Lab 11</b><Pin size={14} className={styles.pin} /></div>
  </div>,
  chat: <div className={styles.talk}>
    <div className={`${styles.say} ${styles.me}`}>start on the math homework tonight</div>
    <div className={styles.typing}><i /><i /><i /></div>
    <div className={`${styles.say} ${styles.soma}`}>Got it. 16.6 and 16.7 at 8, since that’s where you left off.</div>
  </div>,
};
