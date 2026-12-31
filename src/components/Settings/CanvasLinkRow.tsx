import { useEffect, useState } from 'react';
import { storage } from '../../lib/storage';
import { CANVAS_CHANGED } from '../../lib/canvasExtension';
import { checkCanvasLink, disconnectCanvasLink } from '../../lib/canvas';
import { currentCourses, feedAssignments, getFeed } from '../../lib/canvasFeed';
import { formatDateTime } from '../../lib/timeFormat';
import CanvasSetup from '../Onboarding/CanvasSetup';
import { Doing, useMoment } from '../shared/Motion';
import styles from './SettingsTab.module.css';

/** The Canvas calendar link: connect it, read it now, or disconnect it. */
export default function CanvasLinkRow() {
  const [, reread] = useState(0);
  // The link itself comes from the account; until it's here, what this browser read from it says enough.
  const [known, setKnown] = useState(() => !!storage.getCanvasFeedLink());
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'check' | 'disconnect' | null>(null);
  const [error, setError] = useState(''), [checked, sayChecked] = useMoment();

  useEffect(() => {
    const refresh = () => reread(n => n + 1);
    void storage.whenTokensLoaded().then(() => { setKnown(true); refresh(); });
    window.addEventListener(CANVAS_CHANGED, refresh);
    return () => window.removeEventListener(CANVAS_CHANGED, refresh);
  }, []);

  const link = storage.getCanvasFeedLink() || (!known && !!getFeed()), feed = link ? getFeed() : null;

  async function check() {
    setBusy('check'); setError('');
    try { await checkCanvasLink(true); sayChecked(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not read Canvas. Please retry.'); }
    finally { setBusy(null); }
  }

  async function disconnect() {
    if (!window.confirm('Disconnect your Canvas link from Soma? Its assignments leave Deadlines. Your courses and tasks stay, and you can connect it again.')) return;
    setBusy('disconnect'); setError('');
    try { await disconnectCanvasLink(); setOpen(false); }
    catch { setError('Could not disconnect it. Please retry.'); }
    finally { setBusy(null); }
  }

  const courses = feed ? currentCourses(feed).length : 0, work = feed ? feedAssignments(feed).length : 0;
  const problem = error || feed?.problem;
  return (
    <div className={`${styles.integrationRow} ${styles.gcalSection}`} data-testid="canvas-link">
      <div className={styles.gcalSectionHeader}>
        <div className={styles.integrationInfo}>
          <span className={styles.integrationLabel}>Canvas link</span>
          <span className={styles.integrationDescription}>
            {!link ? 'One pasted link for your courses, assignments and due dates. Works on any phone or computer.'
              : !feed ? 'Reading Canvas…'
                : `${feed.host}: ${courses} ${courses === 1 ? 'course' : 'courses'}, ${work} ${work === 1 ? 'assignment' : 'assignments'}. Read ${formatDateTime(new Date(feed.readAt))}, and again every two hours.`}
          </span>
          {problem && <span role="alert" className={styles.integrationErrorText}>{problem}</span>}
        </div>
        <div className={styles.integrationActions}>
          {link ? (
            <>
              <button className={styles.connectBtn} onClick={() => void check()} disabled={busy !== null || !known}><Doing busy={busy === 'check'} working="Reading…" done={checked} worked="Checked">Check now</Doing></button>
              <button className={styles.disconnectBtn} onClick={() => void disconnect()} disabled={busy !== null || !known}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button>
            </>
          ) : (
            <button className={styles.connectBtn} disabled={!known} aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Cancel' : 'Add link'}</button>
          )}
        </div>
      </div>
      {!link && open && <CanvasSetup extension={false} />}
    </div>
  );
}
