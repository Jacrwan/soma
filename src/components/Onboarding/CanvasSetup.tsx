import { useEffect, useState } from 'react';
import { storage } from '../../lib/storage';
import { CANVAS_CHANGED, deepSyncStatus, extensionPresent, pendingCanvasSites } from '../../lib/canvasExtension';
import { connectCanvasLink, includeExtras } from '../../lib/canvas';
import { currentCourses, feedAssignments, getFeed, leftOut } from '../../lib/canvasFeed';
import { subjectForCourse } from '../../lib/canvasDeepSync';
import { CANVAS_SITES } from '../../data/canvasSites';
import ExtensionSetup from './ExtensionSetup';
import styles from './ExtensionSetup.module.css';

/**
 * Bringing in Canvas: paste the calendar link, and the courses and their work
 * are in. It works on a phone. The Chrome extension comes second, for grades
 * and what's been handed in, and opens by itself when it's already here.
 * Used in sign-up, on an empty Deadlines page and in Settings.
 */

interface Props {
  /** The student's university by name, to open their own Canvas. */
  university?: string;
  /** Offer the extension below the link (Settings has its own row for it). */
  extension?: boolean;
  /** Save what the student answered so far, before the extension's reload. */
  onBeforeReload?: () => void;
  /** The extension's steps were open before that reload. */
  startOpen?: boolean;
}

const dueLabel = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function WhatCameIn() {
  const feed = getFeed();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!feed) return null;
  const courses = currentCourses(feed), left = leftOut(feed), subjects = storage.getSubjects(), now = Date.now();
  const work = feedAssignments(feed).filter(a => Date.parse(a.dueAt) > now).sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  async function add() {
    setBusy(true); setError('');
    try { await includeExtras(); } catch { setError('Could not add them. Please retry.'); } finally { setBusy(false); }
  }

  return (
    <div className={styles.body} role="status">
      <span className={styles.title}>Canvas is connected</span>
      {courses.length > 0 ? (
        <>
          <p className={styles.text}>
            {courses.length} {courses.length === 1 ? 'course' : 'courses'}, {work.length} {work.length === 1 ? 'thing' : 'things'} due ahead.
            {work.length > 0 && ' Soma is putting study time for the next three weeks on your calendar.'}
          </p>
          <ul className={styles.courses}>
            {courses.slice(0, 6).map(c => {
              const subject = subjectForCourse(subjects, c.id, c.name);
              return (
                <li key={c.id}>
                  <span className={styles.dot} style={{ background: subject?.color ?? 'var(--accent)' }} aria-hidden="true" />
                  <span className={styles.courseName}>{subject?.name ?? c.name}</span>
                </li>
              );
            })}
            {courses.length > 6 && <li className={styles.more}>and {courses.length - 6} more</li>}
          </ul>
          {work.length > 0 && (
            <div className={styles.next}>
              <span className={styles.nextTitle}>Due next</span>
              {work.slice(0, 3).map(a => (
                <div key={a.id} className={styles.due}>
                  <span className={styles.dueName}>{a.name}</span>
                  <span className={styles.dueWhen}>{dueLabel(a.dueAt)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className={styles.text}>Nothing is due yet. Soma checks every two hours and adds your courses when your teachers post work.</p>
      )}
      {left.length > 0 && (
        <p className={styles.hint}>
          Left out because {left.length === 1 ? 'it looks' : 'they look'} like orientation or training: {list(left.map(c => c.name))}.{' '}
          <button type="button" className={styles.linkBtn} onClick={() => void add()} disabled={busy}>{busy ? 'Adding…' : left.length === 1 ? 'Add it' : 'Add them'}</button>
        </p>
      )}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
  );
}

export default function CanvasSetup({ university, extension = true, onBeforeReload, startOpen = false }: Props) {
  const here = () => deepSyncStatus().length > 0 || pendingCanvasSites().length > 0 || !!extensionPresent();
  const [linked, setLinked] = useState(() => !!storage.getCanvasFeedLink() && !!getFeed());
  const [open, setOpen] = useState(() => startOpen || here());
  const [, reread] = useState(0);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => {
      setLinked(!!storage.getCanvasFeedLink() && !!getFeed());
      if (here()) setOpen(true);
      reread(n => n + 1);
    };
    void storage.whenTokensLoaded().then(refresh);
    window.addEventListener(CANVAS_CHANGED, refresh);
    window.addEventListener('soma_subjects_changed', refresh);
    return () => { window.removeEventListener(CANVAS_CHANGED, refresh); window.removeEventListener('soma_subjects_changed', refresh); };
  }, []);

  const site = CANVAS_SITES[university ?? storage.getSomaSettings().university?.name ?? ''];
  const canvas = site?.name ?? 'Canvas';

  async function connect(value = pasted) {
    if (busy || !value.trim()) return;
    setBusy(true); setError('');
    try { await connectCanvasLink(value); setPasted(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not connect. Please retry.'); }
    finally { setBusy(false); }
  }

  return (
    <div className={styles.wrap}>
      {linked ? <WhatCameIn /> : (
        <ol className={styles.list}>
          <li className={styles.item}>
            <span className={`${styles.mark} ${styles.active}`} aria-hidden="true">1</span>
            <div className={styles.body}>
              <span className={styles.title}>Open your {canvas} calendar</span>
              {site && (
                <div className={styles.row}>
                  <a className={styles.secondary} href={`https://${site.host}/calendar`} target="_blank" rel="noopener noreferrer">Open {canvas}</a>
                </div>
              )}
              <p className={styles.hint}>{site ? '' : 'Sign in to Canvas and choose Calendar. '}Use a browser: the Canvas app doesn’t show the link.</p>
            </div>
          </li>
          <li className={styles.item}>
            <span className={`${styles.mark} ${styles.active}`} aria-hidden="true">2</span>
            <div className={styles.body}>
              <span className={styles.title}>Copy the Calendar Feed link</span>
              <p className={styles.text}>Choose <strong>Calendar Feed</strong> at the bottom right of the page (on a phone, scroll all the way down), then copy the link it shows.</p>
            </div>
          </li>
          <li className={styles.item}>
            <span className={`${styles.mark} ${styles.active}`} aria-hidden="true">3</span>
            <div className={styles.body}>
              <label className={styles.title} htmlFor="canvas-link">Paste it here</label>
              <form className={styles.row} onSubmit={e => { e.preventDefault(); void connect(); }}>
                <input
                  id="canvas-link"
                  className={styles.input}
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={`https://${site?.host ?? 'yourschool.instructure.com'}/feeds/calendars/…`}
                  value={pasted}
                  onChange={e => { setPasted(e.target.value); setError(''); }}
                  aria-invalid={!!error}
                  aria-describedby="canvas-link-note"
                />
                <button type="submit" className={styles.primary} disabled={busy || !pasted.trim()}>{busy ? 'Reading Canvas…' : 'Connect'}</button>
              </form>
              {error && <p role="alert" className={styles.error}>{error}</p>}
              <p id="canvas-link-note" className={styles.hint}>Soma can only read what’s in it. It can’t change anything in Canvas or see your password or grades.</p>
            </div>
          </li>
        </ol>
      )}

      {extension && (
        <div className={styles.extension}>
          <button type="button" className={styles.linkBtn} aria-expanded={open} onClick={() => setOpen(v => !v)}>
            {linked ? 'Add grades and what you’ve handed in, with the Chrome extension' : 'Use the Chrome extension instead'}
          </button>
          {!open && <p className={styles.hint}>{linked ? 'Optional, and only on a computer.' : 'Only on a computer. It also brings in grades and what you’ve handed in.'}</p>}
          {open && <ExtensionSetup onBeforeReload={onBeforeReload} />}
        </div>
      )}
    </div>
  );
}
