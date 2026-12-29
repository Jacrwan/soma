import type { FaceLandmarker, ImageSegmenter, NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import people from './selfie_segmenter_landscape.tflite?url';
import poses from './pose_landmarker_lite.task?url';
import { read, REST, type Face } from '../pose';
import { faceModel, files } from './tracker';

/**
 * Real video of you studying, with your head swapped for your character's.
 * The rule everything here follows: a frame is only ever used after your head
 * was found in it and hidden. No head found means no new frame, and after a
 * second the picture turns to a blur. Nothing keeps an uncovered frame.
 */
export type Head = { x: number; y: number; /** Half its height, hair included. */ r: number; face: Face };
export type Found = 'face' | 'body' | 'held' | 'hidden' | 'desk';
export type Shot = { pic: HTMLCanvasElement; mask: HTMLCanvasElement; head: Head | null; dim: number };
export const W = 640;

export type Eyes = { face: FaceLandmarker; body: PoseLandmarker; cut: ImageSegmenter };
export async function eyes(): Promise<Eyes> {
  const v = await import('@mediapipe/tasks-vision'), either = <T,>(make: (d: 'GPU' | 'CPU') => Promise<T>) => make('GPU').catch(() => make('CPU')), runningMode = 'VIDEO' as const;
  const [face, body, cut] = await Promise.all([
    either(delegate => v.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: faceModel, delegate }, runningMode, numFaces: 3, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true })),
    either(delegate => v.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: poses, delegate }, runningMode, numPoses: 1 })),
    either(delegate => v.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: people, delegate }, runningMode, outputConfidenceMasks: true, outputCategoryMask: false })),
  ]);
  return { face, body, cut };
}
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const c01 = (n: number) => Math.max(0, Math.min(1, n));

/** Where a head is, hair included, from the outline of the face. */
function fromFace(l: NormalizedLandmark[], w: number, h: number) {
  const p = (i: number) => [l[i].x * w, l[i].y * h], [tx, ty] = p(10), [cx, cy] = p(152), [ax, ay] = p(234), [bx, by] = p(454), tall = Math.hypot(tx - cx, ty - cy), wide = Math.hypot(ax - bx, ay - by), r = Math.max(tall * 1.36, wide * 1.4) / 2, k = 1 / (tall || 1);
  return { x: cx + (tx - cx) * k * r * .96, y: cy + (ty - cy) * k * r * .96, r };
}
/** Bent over a book the face is gone, but ears and shoulders still say where the head is. */
function fromBody(l: NormalizedLandmark[], w: number, h: number) {
  const p = (i: number) => ({ x: l[i].x * w, y: l[i].y * h, v: l[i].visibility ?? 0 }), nose = p(0), a = p(7), b = p(8), s = p(11), t = p(12); if (Math.max(nose.v, a.v, b.v) < .5 || nose.y < -h * .2 || nose.y > h * 1.1) return null;
  // Somebody at a desk has their ears no lower than their shoulders, even bent over a book; anything else is a guess.
  if (Math.min(s.v, t.v) < .5 || (a.y + b.y) / 2 > Math.max(s.y, t.y) + Math.abs(s.x - t.x) * .15 || Math.abs(nose.x - (s.x + t.x) / 2) > Math.abs(s.x - t.x) * 1.1 || Math.abs(s.x - t.x) < w * .08) return null;
  const ears = Math.hypot(a.x - b.x, a.y - b.y), across = Math.hypot(s.x - t.x, s.y - t.y), wide = Math.max(ears * 1.12, across * .4), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const down = (nose.y - my) / wide, turn = (nose.x - mx) / wide, r = wide * .78;
  return { x: mx + (nose.x - mx) * .25, y: my - r * .3, r, face: { ...REST, turn: Math.max(-1, Math.min(1, turn * 1.7)), nod: Math.max(-.6, Math.min(1.5, (down - .08) * 2.4)), roll: Math.max(-1, Math.min(1, Math.atan2(a.y - b.y, Math.abs(a.x - b.x) || 1) / .42)), left: .72, right: .72, gy: .5 } };
}

/** One person's picture. `take` reads a frame and keeps it only once the head is hidden. */
export function sitter(see: Eyes) {
  let raw = canvas(W, 360), shot: Shot = { pic: canvas(W, 360), mask: canvas(256, 144), head: null, dim: 1 }, last = -1e9, at: Head | null = null, seen = 0; const level = { nod: 0, turn: 0 }, tiny = canvas(5, 5), small = canvas(256, 144), hint = small.getContext('2d', { willReadFrequently: true })!;
  const smear = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    const t = tiny.getContext('2d')!; t.imageSmoothingQuality = 'high'; t.drawImage(raw, x - r, y - r, r * 2, r * 2, 0, 0, 5, 5); c.save(); c.beginPath(); c.ellipse(x, y, r * .92, r, 0, 0, 7); c.clip(); c.imageSmoothingEnabled = true; c.drawImage(tiny, x - r, y - r, r * 2, r * 2); c.restore();
  };
  return {
    get shot() { return shot; },
    center() { seen = 0; },
    /** `deskOnly`: you said your head is out of the picture, so a frame without one is fine. */
    take(video: HTMLVideoElement, now: number, deskOnly: boolean, mirror = true): Found {
      const h = Math.round(W * video.videoHeight / video.videoWidth); if (raw.height !== h) { raw = canvas(W, h); shot = { ...shot, pic: canvas(W, h), head: null }; at = null; last = -1e9; }
      const c = raw.getContext('2d')!; c.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? W : 0, 0); c.drawImage(video, 0, 0, W, h); c.setTransform(1, 0, 0, 1, 0, 0);
      // The picture is flipped like a mirror first, so faces are read flipped too: swap what is left and right.
      const f = see.face.detectForVideo(raw, now), all = f.faceLandmarks.map((l, i) => ({ ...fromFace(l, W, h), i })).sort((a, b) => b.r - a.r); let head: Head | null = null, found: Found = 'face';
      const mine = at && all.length > 1 ? all.reduce((a, b) => Math.hypot(a.x - at!.x, a.y - at!.y) / a.r < Math.hypot(b.x - at!.x, b.y - at!.y) / b.r ? a : b) : all[0];
      if (mine) {
        const s = Object.fromEntries(f.faceBlendshapes[mine.i].categories.map(k => [k.categoryName, k.score])), v = read(s, f.facialTransformationMatrixes[mine.i].data, { nod: 0, turn: 0 });
        if (seen++ < 24 && Math.abs(v.raw.nod) < .7) level.nod += (v.raw.nod - level.nod) / Math.min(seen, 24);
        // read() answers for a mirror. This head is worn in the picture itself, so its sideways parts turn back.
        const face = { ...v, turn: -v.turn, roll: -v.roll, gx: -v.gx, left: v.right, right: v.left, nod: v.nod - level.nod * .5 }, bent = c01(v.raw.nod - .15), a = Math.max(-1.2, Math.min(1.2, face.roll * .42));
        // Looking down shows more of the crown: grow, and lean back over it.
        head = { x: mine.x + Math.sin(a) * mine.r * bent * .42, y: mine.y - Math.cos(a) * mine.r * bent * .42, r: mine.r * (1 + bent * .22), face };
      } else { const l = see.body.detectForVideo(raw, now).landmarks[0], b = l && fromBody(l, W, h); if (b) { head = b; found = 'body'; } }
      if (!head && !deskOnly) {
        if (now - last < 1000 && shot.head) return 'held';
        const p = shot.pic.getContext('2d')!, t = canvas(16, 9); const q = t.getContext('2d')!; q.imageSmoothingQuality = 'high'; q.drawImage(raw, 0, 0, 16, 9); p.imageSmoothingEnabled = true; p.imageSmoothingQuality = 'high'; p.drawImage(t, 0, 0, W, h); shot.head = null; at = null; shot.mask.getContext('2d')!.clearRect(0, 0, 256, 144); return 'hidden';
      }
      const p = shot.pic.getContext('2d')!; p.drawImage(raw, 0, 0); if (head) { last = now; smear(p, head.x + Math.sin(head.face.roll * .42) * head.r * .5, head.y - Math.cos(head.face.roll * .42) * head.r * .5, head.r * 1.2); smear(p, head.x, head.y, head.r * 1.12); } for (const o of all) if (o !== mine) smear(p, o.x, o.y, o.r * 1.2);
      // The worn head glides; what hides the real one never waits.
      if (head) { const e = at && Math.hypot(at.x - head.x, at.y - head.y) < head.r ? .55 : 1; at = at ? { x: at.x + (head.x - at.x) * e, y: at.y + (head.y - at.y) * e, r: at.r + (head.r - at.r) * (e === 1 ? 1 : .18), face: head.face } : head; } else at = null;
      hint.drawImage(shot.pic, 0, 0, 256, 144);
      see.cut.segmentForVideo(small, now, r => {
        const m = r.confidenceMasks?.[0]; if (!m) return; const v = m.getAsFloat32Array(), im = new ImageData(m.width, m.height); for (let i = 0; i < v.length; i++) im.data[i * 4 + 3] = c01((v[i] - .35) / .4) * 255;
        if (shot.mask.width !== m.width) { shot.mask.width = m.width; shot.mask.height = m.height; } const q = shot.mask.getContext('2d')!; q.putImageData(im, 0, 0);
        // Hair that stands taller than the character isn't part of the cut-out at all.
        if (head) { const k = m.width / W; q.clearRect((head.x - head.r * 1.6) * k, 0, head.r * 3.2 * k, (head.y - head.r * .1) * k); }
      });
      let sum = 0; const d = hint.getImageData(0, 0, 256, 144).data; for (let i = 0; i < d.length; i += 388) sum += d[i] * .3 + d[i + 1] * .6 + d[i + 2] * .1;
      shot.head = at; shot.dim += (c01(sum / (d.length / 388) / 150) - shot.dim) * .1; return head ? found : 'desk';
    },
  };
}
/** A few seconds of covered frames, so the mockup can fill other seats with you, a moment ago. */
export function memory(seconds: number, every = 100) {
  const kept: Shot[] = [], size = Math.ceil(seconds * 1000 / every); let n = 0, last = 0;
  return {
    keep(s: Shot, now: number) { if (now - last < every) return; last = now; const o = kept[n % size] ??= { pic: canvas(480, 270), mask: canvas(256, 144), head: null, dim: 1 }, k = 480 / W, h = Math.round(s.pic.height * k); if (o.pic.height !== h) o.pic.height = h; o.pic.getContext('2d')!.drawImage(s.pic, 0, 0, 480, h); o.mask.width = s.mask.width; o.mask.height = s.mask.height; o.mask.getContext('2d')!.drawImage(s.mask, 0, 0); o.head = s.head && { ...s.head, x: s.head.x * k, y: s.head.y * k, r: s.head.r * k }; o.dim = s.dim; n++; },
    ago(ms: number): Shot | null { const i = n - 1 - Math.round(ms / every); return i >= 0 && i > n - 1 - size ? kept[i % size] : null; },
    clear() { kept.length = 0; n = 0; },
  };
}
