import type { CSSProperties } from 'react';
import styles from './UpdateScenes.module.css';

/**
 * The little animations on the update card's slides: the real interface in
 * miniature, drawn and moved with CSS, so nothing is downloaded. Each plays
 * only while its slide is on screen. Its resting look is its last frame, which
 * is all that shows with reduced motion. Decorative: the slide's words say it.
 */
export default function UpdateScene({ scene }: { scene: 'plan' | 'due' | 'brief' | 'less' | 'chat' }) {
  return <div className={styles.scene} data-scene={scene} aria-hidden="true">{SCENES[scene]}</div>;
}

const SCENES = {
  plan: <>
    <div className={styles.hour} style={{ top: 22 }}>1 PM</div><div className={styles.hour} style={{ top: 112 }}>5 PM</div>
    <div className={styles.ghost} />
    <div className={`${styles.block} ${styles.mover}`}><b>Lab 11</b><span className={styles.why}>You hadn’t started it</span></div>
    <div className={styles.undo}>Undo</div>
  </>,
  due: <>
    <div className={`${styles.block} ${styles.essay}`}><b>Essay 2</b><span>7:00 PM</span><em className={styles.chip}>Due 10 PM</em></div>
    <div className={styles.finish}><svg viewBox="0 0 20 20" width="18" height="18"><path className={styles.tick} d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>Finish assignment</div>
    <div className={styles.cursor} />
  </>,
  brief: <div className={styles.list}>
    {[['Announcement', 'Missing homework'], ['Graded', 'Project 4 · 38 / 40'], ['Date moved', 'Quiz 9 is now Friday']].map(([a, b], i) => <div key={a} className={styles.news} style={{ '--i': i } as CSSProperties}><small>{a}</small><b>{b}</b></div>)}
  </div>,
  less: <>
    {[0, 1, 2, 3].map(i => <div key={i} className={styles.pile} style={{ '--i': i } as CSSProperties}><i /><i /><u /></div>)}
    <div className={styles.row}><span>Yesterday</span><b>16.5 is still open</b><u>Finished</u></div>
  </>,
  chat: <div className={styles.talk}>
    <div className={`${styles.say} ${styles.me}`}>start on the math homework tonight</div>
    <div className={styles.typing}><i /><i /><i /></div>
    <div className={`${styles.say} ${styles.soma}`}>Got it. 16.6 and 16.7 at 8, since that’s where you left off.</div>
  </div>,
};
