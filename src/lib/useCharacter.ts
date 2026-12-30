import { useCallback, useEffect, useRef, useState } from 'react';
import { FIRST, readSelf, topColor, write, type Self } from './character';
import { SETTINGS_CHANGED, storage } from './storage';

/** The student's character. Each change is saved to their account as they make it, so other devices follow. */
export function useCharacter() {
  const [told, setTold] = useState(() => storage.getSomaSettings());
  const [saving, setSaving] = useState<'' | 'saving' | 'saved' | 'failed'>('');
  useEffect(() => {
    const read = () => setTold(storage.getSomaSettings());
    window.addEventListener(SETTINGS_CHANGED, read);
    return () => window.removeEventListener(SETTINGS_CHANGED, read);
  }, []);

  // One save at a time, and only the latest look: trying on ten hats isn't ten saves.
  const next = useRef<string | null>(null), busy = useRef(false);
  const save = useCallback(async (look: string) => {
    next.current = look;
    if (busy.current) return;
    busy.current = true; setSaving('saving');
    try {
      while (next.current !== null) { const now: string = next.current; next.current = null; await storage.saveSettings({ character: now }); }
      setSaving('saved');
    } catch { setSaving('failed'); }
    busy.current = false;
  }, []);
  const dress = useCallback((look: Self) => {
    const character = write(look);
    storage.setSomaSettings({ ...storage.getSomaSettings(), character });
    void save(character);
  }, [save]);

  const self = readSelf(told.character) ?? FIRST;
  return { self, top: topColor(told), dress, saving, again: () => void save(write(self)) };
}
