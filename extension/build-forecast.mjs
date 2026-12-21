// Bundles the app's workload forecast (src/lib/forecast.ts, pure) into
// extension/forecast.js, with the estimator and scheduler it uses, so the
// extension's forecast is the app's. The extension has no build step of its own: run
// `npm run build:extension-forecast` after changing forecast.ts, estimator.ts or taskScheduler.ts and commit
// the result. tests/forecast.spec.ts fails while the two differ.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const BANNER = '// GENERATED from src/lib/forecast.ts by extension/build-forecast.mjs. Do not edit by hand.';

export async function bundle() {
  const r = await build({
    entryPoints: [join(here, '..', 'src', 'lib', 'forecast.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'somaForecast',
    target: 'chrome110', charset: 'utf8', legalComments: 'none', banner: { js: BANNER },
  });
  return r.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(here, 'forecast.js'), await bundle());
  console.log('extension/forecast.js written');
}
