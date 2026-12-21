/**
 * What the extension's planner (extension/schedule.js) gets from the app, as
 * one bundle (extension/scheduler.js, build-scheduler.mjs): the scheduler
 * itself, plus the shared preparation it needs to read a task the way the
 * app's runner does (Stage 4E): Focus time by task id first (D6), sittings
 * held by the account's pins and day holds (D2), and the runner's
 * deterministic sitting ids (D1). Pure: nothing here touches storage.
 */
export * from './taskScheduler';
export { loggedFor, logIsFor, prepSittings } from './planPrep';
export { pinKey, dayKey, heldOn } from './pinKeys';
export { sittingIdFor, basisOfRows } from './sittingIds';
// Stage 4E Phase B: the extension checks a snapshot exactly as the app does before uploading it.
export { normalizeSnapshot, sameCanvasStudent } from './canvasDeepSync';
// Stage 4E: the same adoption and handed-in decisions as the website runner, on the extension's synced snapshots.
export { mergeDeepSync } from './canvasDeepSync';
export { toAdopt, adoptedTask, adoptionIdFor, handedInToClose } from './canvasLifecycle';
