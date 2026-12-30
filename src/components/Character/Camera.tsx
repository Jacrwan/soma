import { useCallback, useEffect, useRef, useState } from 'react';
import { VideoOff } from 'lucide-react';
import type { Doing } from './pose';
import type { Points, Status, track } from './three/tracker';
import styles from './Character.module.css';

const SAYS: Record<Status | 'off', string> = {
  off: '', on: '',
  asking: 'Your browser is asking to use the camera',
  loading: 'Getting ready to follow your face',
  lost: 'Can’t see a face. Move into the light, or closer.',
  denied: 'The camera is blocked. Allow it from the icon in the address bar, then try again.',
  none: 'No camera found on this device.',
  failed: 'The camera didn’t start. Close other apps that use it, then try again.',
};

/** Your camera. Off until you turn it on, and off again when you leave the page. `desk`: in a room, where it also sees what you do. */
export function useCamera(desk = false) {
  const [status, setStatus] = useState<Status | 'off'>('off'), [doing, setDoing] = useState<Doing | null>(null);
  const video = useRef<HTMLVideoElement>(null), dots = useRef<HTMLCanvasElement>(null);
  const run = useRef<ReturnType<typeof track> | null>(null), turn = useRef(0);
  const stop = useCallback(() => { turn.current++; run.current?.stop(); run.current = null; }, []);
  const off = useCallback(() => { stop(); setStatus('off'); }, [stop]);
  const on = useCallback(async () => {
    stop();
    const mine = turn.current;
    setStatus('asking');
    const points = (p: Points | null) => {
      const el = dots.current, v = video.current;
      if (!el || !v) return;
      const c = el.getContext('2d')!;
      if (el.width !== v.videoWidth) { el.width = v.videoWidth; el.height = v.videoHeight; }
      c.clearRect(0, 0, el.width, el.height);
      if (p) { c.fillStyle = '#d8ff5e'; for (let i = 0; i < p.length; i += 3) { c.beginPath(); c.arc(p[i].x * el.width, p[i].y * el.height, el.width / 320, 0, 7); c.fill(); } }
    };
    try {
      const t = await import('./three/tracker');
      if (mine === turn.current && video.current) run.current = t.track(video.current, setStatus, points, desk ? setDoing : undefined);
    } catch { if (mine === turn.current) setStatus('failed'); }
  }, [stop, desk]);
  useEffect(() => stop, [stop]);
  return { status, doing, live: status === 'on' || status === 'lost', busy: status === 'asking' || status === 'loading', on, off, center: () => run.current?.center(), video, dots };
}
export type Camera = ReturnType<typeof useCamera>;

/** What your camera sees, drawn on your screen only. `shown` when you also chose to show the picture to your room. */
export function CameraView({ cam, shown = false }: { cam: Camera; shown?: boolean }) {
  const bare = !cam.live && cam.status !== 'loading';
  return (
    <div className={styles.camera} hidden={cam.status === 'off'} data-off={bare || undefined}>
      <video ref={cam.video} muted playsInline aria-label={shown ? 'Your camera, seen by everyone in the room' : 'Your camera, seen only by you'} />
      <canvas ref={cam.dots} hidden={shown} aria-hidden="true" />
      <p role="status">{SAYS[cam.status] && !(shown && cam.status === 'lost') && <>{bare && <VideoOff size={20} aria-hidden="true" />}{SAYS[cam.status]}</>}</p>
    </div>
  );
}
