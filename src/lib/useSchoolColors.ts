import { useLayoutEffect } from 'react';
import { colorsFor, paintColors } from './schoolColors';
import { SETTINGS_CHANGED, storage } from './storage';

/** School colors while the app itself is on screen. The landing page, sign-in, team and legal pages keep Soma's. */
export function useSchoolColors() {
  useLayoutEffect(() => {
    const paint = () => paintColors(colorsFor(storage.getSomaSettings()));
    paint();
    window.addEventListener(SETTINGS_CHANGED, paint);
    return () => { window.removeEventListener(SETTINGS_CHANGED, paint); paintColors(null); };
  }, []);
}
