import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import wasm from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import loader from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import model from './face_landmarker.task?url';
import { REST, me, read } from '../pose';

/**
 * Your real camera, read on this device. Frames go to the face model in this
 * tab and nowhere else; what comes out is the handful of numbers in `Face`.
 * The model and its code are served by Soma, not fetched from Google.
 */
export type Status = 'asking' | 'loading' | 'on' | 'lost' | 'denied' | 'none' | 'failed';
export type Points = { x: number; y: number }[];
export const files = { wasmLoaderPath: loader, wasmBinaryPath: wasm }, faceModel = model;
/** Opens the camera into `video`. Says why if it can't. */
export async function open(video: HTMLVideoElement, width: number, height: number): Promise<MediaStream | Status> {
  if (!navigator.mediaDevices?.getUserMedia) return 'none';
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: width }, height: { ideal: height } } }); video.srcObject = s; await video.play().catch(() => {}); return s; }
  catch (e) { return (e as Error).name === 'NotAllowedError' ? 'denied' : (e as Error).name === 'NotFoundError' ? 'none' : 'failed'; }
}
let ready: Promise<FaceLandmarker> | undefined;
const load = () => ready ??= (async () => {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision'), make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  return make('GPU').catch(() => make('CPU'));
})().catch(e => { ready = undefined; throw e; });

export function track(video: HTMLVideoElement, say: (s: Status) => void, points: (p: Points | null) => void) {
  let stream: MediaStream | undefined, over = false, frame = 0, last = -1, gone = 0, state: Status = 'asking'; const level = { nod: 0, turn: 0 }; let seen = 0;
  const to = (s: Status) => { if (s !== state || s === 'asking') { state = s; if (!over) say(s); } };
  const stop = () => { over = true; cancelAnimationFrame(frame); stream?.getTracks().forEach(t => t.stop()); video.srcObject = null; me.seen = null; points(null); };
  (async () => {
    to('asking');
    const got = await open(video, 640, 480); if (typeof got === 'string') return to(got);
    stream = got; if (over) return stop(); to('loading');
    const eye = await load().catch(e => { console.error('Face tracking could not start', e); return null; }); if (over) return; if (!eye) { stop(); over = false; to('failed'); return; }
    const look = () => {
      if (over) return; frame = requestAnimationFrame(look); if (video.currentTime === last || video.readyState < 2) return; last = video.currentTime;
      const r = eye.detectForVideo(video, performance.now()), m = r.facialTransformationMatrixes[0]?.data, b = r.faceBlendshapes[0]?.categories;
      if (!m || !b) { if (++gone > 12) { me.seen = { ...REST, nod: .3 }; points(null); to('lost'); } return; }
      gone = 0; const f = read(Object.fromEntries(b.map(c => [c.categoryName, c.score])), m, level);
      // The first second sets what "straight ahead" is, since laptops look up at you.
      if (seen++ < 24) { level.nod += (f.raw.nod - level.nod) / Math.min(seen, 24); level.turn += (f.raw.turn - level.turn) / Math.min(seen, 24); }
      me.seen = f; points(r.faceLandmarks[0]); to('on');
    };
    look();
  })();
  return { stop, center: () => { seen = 0; } };
}
