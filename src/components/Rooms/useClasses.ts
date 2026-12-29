import { useEffect, useState } from 'react';
import { storage } from '../../lib/storage';

const now = () => storage.getSubjects().filter(s => !s.archived);
/** The student's own classes, also when this is the first page they open. */
export function useClasses() {
  const [classes, setClasses] = useState(now);
  useEffect(() => {
    let live = true;
    const sync = () => { if (live) setClasses(now()); };
    storage.loadSubjects().then(sync).catch(sync);
    window.addEventListener('soma_subjects_changed', sync);
    return () => { live = false; window.removeEventListener('soma_subjects_changed', sync); };
  }, []);
  return classes;
}
