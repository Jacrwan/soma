// Bundles the app's task scheduler (src/lib/taskScheduler.ts, pure), with the
// shared preparation the extension's planner needs (src/lib/schedulerBundle.ts), into
// extension/scheduler.js, so the extension places sittings by exactly the
// same rules as the app. The extension has no build step of its own: run
// `npm run build:extension-scheduler` after changing the scheduler and commit
// the result. tests/extension-schedule.spec.ts fails while the two differ.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const BANNER = '// GENERATED from src/lib/schedulerBundle.ts (taskScheduler.ts + planPrep, pinKeys, sittingIds) by extension/build-scheduler.mjs. Do not edit by hand.';

export async function bundle() {
  const r = await build({
    entryPoints: [join(here, '..', 'src', 'lib', 'schedulerBundle.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'somaScheduler',
    target: 'chrome110', charset: 'utf8', legalComments: 'none', banner: { js: BANNER },
  });
  return r.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(here, 'scheduler.js'), await bundle());
  console.log('extension/scheduler.js written');
}
