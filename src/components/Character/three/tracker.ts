import type { FaceLandmarker, NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import wasm from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import loader from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import model from './face_landmarker.task?url';
import body from './pose_landmarker_lite.task?url';
import { REST, corners, me, read, settle, type Level } from '../pose';

/**
 * Your real camera, read on this device. Frames go to the face model in this
 * tab and nowhere else; what comes out is the handful of numbers in `Face`.
 * The model and its code are served by Soma, not fetched from Google.
 */
export type Status = 'asking' | 'loading' | 'on' | 'lost' | 'denied' | 'none' | 'failed';
export type Points = { x: number; y: number }[];
const files = { wasmLoaderPath: loader, wasmBinaryPath: wasm };
/** Opens the camera into `video`. Says why if it can't. */
async function open(video: HTMLVideoElement, width: number, height: number): Promise<MediaStream | Status> {
  if (!navigator.mediaDevices?.getUserMedia) return 'none';
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: width }, height: { ideal: height } } }); video.srcObject = s; await video.play().catch(() => {}); return s; }
  catch (e) { return (e as Error).name === 'NotAllowedError' ? 'denied' : (e as Error).name === 'NotFoundError' ? 'none' : 'failed'; }
}
let ready: Promise<FaceLandmarker> | undefined;
const load = () => ready ??= (async () => {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision'), make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  return make('GPU').catch(() => make('CPU'));
})().catch(e => { ready = undefined; throw e; });

let backup: Promise<PoseLandmarker | null> | undefined;
/** Finds shoulders and ears when there's no face to read. Fetched the first time somebody looks down. */
const loadBody = () => backup ??= (async () => {
  const { PoseLandmarker } = await import('@mediapipe/tasks-vision'), make = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: body, delegate }, runningMode: 'VIDEO', numPoses: 1 });
  return make('GPU').catch(() => make('CPU'));
})().catch(() => { backup = undefined; return null; });
/** Bent over a book the face is gone, but ears and shoulders still say where the head is. */
function fromBody(l: NormalizedLandmark[], w: number, h: number) {
  const p = (i: number) => ({ x: l[i].x * w, y: l[i].y * h, v: l[i].visibility ?? 0 }), nose = p(0), a = p(7), b = p(8), s = p(11), t = p(12); if (Math.max(nose.v, a.v, b.v) < .5 || nose.y < -h * .2 || nose.y > h * 1.1) return null;
  // Somebody at a desk has their ears no lower than their shoulders, even bent over a book; anything else is a guess.
  if (Math.min(s.v, t.v) < .5 || (a.y + b.y) / 2 > Math.max(s.y, t.y) + Math.abs(s.x - t.x) * .15 || Math.abs(nose.x - (s.x + t.x) / 2) > Math.abs(s.x - t.x) * 1.1 || Math.abs(s.x - t.x) < w * .08) return null;
  const ears = Math.hypot(a.x - b.x, a.y - b.y), across = Math.hypot(s.x - t.x, s.y - t.y), wide = Math.max(ears * 1.12, across * .4), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const down = (nose.y - my) / wide, turn = (nose.x - mx) / wide;
  return { ...REST, turn: Math.max(-1, Math.min(1, turn * 1.7)), nod: Math.max(-.6, Math.min(1.5, (down - .08) * 2.4)), roll: Math.max(-1, Math.min(1, Math.atan2(a.y - b.y, Math.abs(a.x - b.x) || 1) / .42)), left: .72, right: .72, gy: .5 };
}

export function track(video: HTMLVideoElement, say: (s: Status) => void, points: (p: Points | null) => void) {
  let stream: MediaStream | undefined, over = false, frame = 0, last = -1, gone = 0, since = 0, state: Status = 'asking'; const level: Level = { nod: 0, turn: 0 }; let seen = 0, shape: PoseLandmarker | null = null;
  const to = (s: Status) => { if (s !== state || s === 'asking') { state = s; if (!over) say(s); } };
  // The video has the camera a moment before `stream` does, so leaving right then turns it off too.
  const stop = () => { over = true; cancelAnimationFrame(frame); for (const from of [stream, video.srcObject as MediaStream | null]) from?.getTracks().forEach(t => t.stop()); video.srcObject = null; me.seen = null; points(null); };
  (async () => {
    to('asking');
    const got = await open(video, 640, 480); if (typeof got === 'string') return to(got);
    stream = got; if (over) return stop(); to('loading');
    const eye = await load().catch(e => { console.error('Face tracking could not start', e); return null; }); if (over) return; if (!eye) { stop(); over = false; to('failed'); return; }
    // On a slow computer one reading can take longer than a frame. Then it rests for longer than it worked, so the page still answers a click.
    let rest = 0; const timed = <T,>(read: () => T) => { const from = performance.now(), got = read(), now = performance.now(); if (now - from > 25) rest = now + (now - from) * 1.5; return got; };
    const look = () => {
      if (over) return; frame = requestAnimationFrame(look); if (performance.now() < rest) return; if (video.currentTime === last || video.readyState < 2) return; last = video.currentTime;
      const r = timed(() => eye.detectForVideo(video, performance.now())), m = r.facialTransformationMatrixes[0]?.data, b = r.faceBlendshapes[0]?.categories;
      if (!m || !b) {
        if (gone === 2) void loadBody().then(p => { shape = p; });
        // Head down over a book: no face, but the ears and shoulders still say which way it points. This picture isn't mirrored; your character is.
        const l = timed(() => shape?.detectForVideo(video, performance.now()).landmarks[0]), h = l && fromBody(l, video.videoWidth, video.videoHeight);
        if (h) { gone = 3; since = performance.now(); me.seen = { ...h, turn: -h.turn, roll: -h.roll, nod: Math.min(1.1, h.nod) }; points(null); to('on'); return; }
        if (!gone++) since = performance.now();
        if (gone > 2 && performance.now() - since > 400) { me.seen = { ...REST, nod: .3 }; points(null); to('lost'); } return;
      }
      gone = 0; const s: Record<string, number> = Object.fromEntries(b.map(c => [c.categoryName, c.score])); s.corners = corners(r.faceLandmarks[0], video.videoWidth, video.videoHeight);
      const f = read(s, m, level);
      // The first second sets what "straight ahead" and a resting face are, since laptops look up at you. Starting out bent over a book still counts as looking down.
      if (seen++ < 24) { level.nod += (Math.min(.5, f.raw.nod) - level.nod) / Math.min(seen, 24); level.turn += (f.raw.turn - level.turn) / Math.min(seen, 24); settle(level, s, seen); }
      me.seen = f; points(r.faceLandmarks[0]); to('on');
    };
    look();
  })();
  return { stop, center: () => { seen = 0; } };
}
