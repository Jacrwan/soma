import { useEffect, useRef } from 'react';
import '../../../extension/session-picker.js';

/**
 * The three-day session picker (extension/session-picker.js), shared with the
 * Chrome extension's Canvas card so both place sessions the same way. It
 * renders into a shadow root here so its styles and the app's stay apart.
 */
export type PickerSession = { id?: string | null; start: string; minutes: number; title?: string };
export type PickerOpts = {
  days: { date: string; window: [number, number] | null }[];
  blocks: { start: string; end: string; label: string; kind: 'block' | 'event' }[];
  sessions: PickerSession[];
  total: number;
  onSave: (sessions: PickerSession[], how: { split: boolean }) => Promise<void> | void;
  onCancel: () => void;
};
type Mount = { mount: (root: ShadowRoot, opts: PickerOpts & { dark: boolean }) => void };

export default function SessionPicker(props: PickerOpts) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const el = host.current;
    const picker = (globalThis as unknown as { somaSessionPicker?: Mount }).somaSessionPicker;
    if (!el || !picker) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.replaceChildren();
    picker.mount(root, {
      ...latest.current,
      dark: document.documentElement.dataset.theme === 'dark',
      onSave: (s, how) => latest.current.onSave(s, how),
      onCancel: () => latest.current.onCancel(),
    });
    // Mounted once per opening: the picker keeps its own state while open.
  }, []);
  return <div ref={host} data-testid="session-picker" />;
}
