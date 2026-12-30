import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Video } from 'lucide-react';
import type { CamState, useLine } from '../../lib/roomLine';
import type { Camera } from '../Character/Camera';
import { cams } from '../Character/pose';
import form from '../Friends/Friends.module.css';
import ui from '../shared/ui.module.css';
import styles from './Rooms.module.css';

/** Ties your real camera on show to the camera itself: off with it, and your own desk shows what the others see. */
export function useReal(cam: Camera, line: ReturnType<typeof useLine>) {
  const { live, status, video, on: start } = cam, { setCam, was } = line, on = line.cam === 'on', able = line.state === 'on', [asked, setAsked] = useState(false);
  useEffect(() => { if (!live) { setCam(null); setAsked(false); } }, [live, setCam]);
  useEffect(() => {
    const el = video.current;
    if (!on || !el) return;
    cams.set('me', el);
    return () => { cams.delete('me'); };
  }, [on, video]);
  const show = useCallback(() => { setAsked(false); const track = (video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0]; if (track) setCam(track); }, [video, setCam]);
  // Back from another page: the camera is as it was. Only this once: if it doesn't start, or they turn it off, showing their face is asked again.
  const again = useRef<'' | 'wait' | 'go'>('');
  useEffect(() => { if (was?.face) { again.current = was.cam ? 'wait' : ''; void start(); } }, [was, start]);
  useEffect(() => {
    if (!again.current) return;
    if (status === 'asking' || status === 'loading') again.current = 'go';
    else if (live && able) { again.current = ''; show(); }
    else if (!live && again.current === 'go') again.current = '';
  }, [status, live, able, show]);
  return {
    on, state: line.cam, able,
    /** The question is on screen. */
    asking: live && !on && (asked || line.cam === 'starting' || line.cam === 'plan'),
    ask: () => setAsked(true),
    show,
    hide: () => { setAsked(false); setCam(null); },
  };
}

const SAYS: Partial<Record<CamState, string>> = {
  full: 'Real cameras are paused for now, so everyone is their character. Voices still work.',
  failed: 'Your camera didn’t get through. Try again.',
};

/** Off, asked, on. Free for now; if the server says it needs a plan (ROOM_CAMERA in api/room.ts), this says so. */
export default function RealCamera({ real: { on, state, able, asking, ask, show, hide } }: { real: ReturnType<typeof useReal> }) {
  const navigate = useNavigate();
  if (on) return <button type="button" className={`${ui.btn} ${styles.alone}`} onClick={hide}>Back to my character</button>;
  if (!asking) return <>
    <button type="button" className={`${ui.btn} ${styles.alone}`} disabled={!able} onClick={ask}><Video size={15} aria-hidden="true" />Show my real camera</button>
    {SAYS[state] && <p role="status" className={form.note}>{SAYS[state]}</p>}
  </>;
  return state === 'plan'
    ? <div className={styles.ask} role="group" aria-label="Real camera">
        <p><b>Your real camera is part of Soma Premium.</b> Your character and your voice are free.</p>
        <div className={form.buttons}>
          <button type="button" className={ui.primary} onClick={() => navigate('/pricing')}>See plans</button>
          <button type="button" className={ui.btn} onClick={hide}>Keep my character</button>
        </div>
      </div>
    : <div className={styles.ask} role="group" aria-label="Real camera">
        <p><b>Show your real face?</b> Everyone here, and anyone who joins, sees you and what’s behind you until you switch back. Soma doesn’t record it, but someone could take a screenshot.</p>
        <div className={form.buttons}>
          <button type="button" className={ui.primary} disabled={state === 'starting' || !able} onClick={show}>{state === 'starting' ? 'Starting…' : 'Show my camera'}</button>
          <button type="button" className={ui.btn} onClick={hide}>Keep my character</button>
        </div>
      </div>;
}
