import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { storage } from '../../lib/storage';
import { markSeenHere, seenHere, shouldShow, UPDATE, updatesOff } from '../../lib/updates';
import styles from './UpdateCard.module.css';

/**
 * What's new, once (lib/updates.ts): the first load after an update, for
 * accounts that were here before it. Counted as seen when it opens, on the
 * account too, so a refresh or another device doesn't bring it back. `onDone`
 * once there's nothing to show or it was closed: the invite popup waits for it.
 */
export default function UpdateCard({ user, onDone }: { user: User; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let gone = false;
    if (updatesOff() || seenHere(user.id) || !shouldShow(user, undefined)) { done.current(); return; }
    storage.getSettings().then(s => {
      if (gone) return;
      if (!shouldShow(user, s.updateSeen)) { markSeenHere(user.id); done.current(); return; }
      markSeenHere(user.id);
      setOpen(true);
      void storage.saveSettings({ updateSeen: UPDATE.id }).catch(() => { /* this browser remembers it */ });
    }).catch(() => { if (!gone) done.current(); });   // shows on a later load instead
    return () => { gone = true; };
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { setOpen(false); done.current(); };
  useEffect(() => {
    if (!open) return;
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  return (
    <div className={styles.overlay} onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className={styles.box} role="dialog" aria-modal="true" aria-labelledby="update-title">
        <h2 id="update-title" className={styles.title}>{UPDATE.title}</h2>
        <ul className={styles.list}>
          {UPDATE.items.map(i => <li key={i.name}><strong>{i.name}</strong><span>{i.body}</span></li>)}
        </ul>
        <div className={styles.foot}>
          <p>Soma is in open beta. Found something off? Use the chat bubble.</p>
          <button ref={button} type="button" className={styles.primary} onClick={close}>Got it</button>
        </div>
      </div>
    </div>
  );
}
