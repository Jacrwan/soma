import { ObjectDetector } from '@mediapipe/tasks-vision';
import wasm from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm?url';
import loader from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.js?url';
import model from './efficientdet_lite2.tflite?url';
import type { Thing } from '../doing';

/**
 * Finds a phone, a book or a laptop in one small picture from the camera, away
 * from the page so the room never stutters. Pictures come from this tab, are
 * looked at and dropped; only what was found and where goes back to the page.
 */
const IS: Record<string, Thing['is']> = { 'cell phone': 'phone', book: 'book', laptop: 'laptop' };
const page = self as unknown as Worker;
// On the processor, not the graphics chip: that one is busy drawing the room.
const eye = ObjectDetector.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath: wasm }, { baseOptions: { modelAssetPath: model, delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: .25, maxResults: 12, categoryAllowlist: Object.keys(IS) });
eye.then(() => page.postMessage('ready'), e => { console.error('Object finding could not start', e); page.postMessage('failed'); });
page.onmessage = async ({ data }: MessageEvent<ImageBitmap>) => {
  const { width: w, height: h } = data; let things: Thing[] = [];
  try { things = (await eye).detect(data).detections.flatMap(({ boundingBox: b, categories: [c] }) => b && c && IS[c.categoryName] ? [{ is: IS[c.categoryName], sure: c.score, x: (b.originX + b.width / 2) / w, y: (b.originY + b.height / 2) / h, size: b.width * b.height / w / h }] : []); }
  finally { data.close(); page.postMessage(things); }
};
