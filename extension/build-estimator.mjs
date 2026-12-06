// Bundles the app's assignment estimator (src/lib/estimator.ts, pure) into
// extension/estimator.js, so the extension estimates by exactly the
// same rules as the app. The extension has no build step of its own: run
// `npm run build:extension-estimator` after changing the estimator and commit
// the result. tests/estimator.spec.ts fails while the two differ.
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const BANNER = '// GENERATED from src/lib/estimator.ts by extension/build-estimator.mjs. Do not edit by hand.';

export async function bundle() {
  const r = await build({
    entryPoints: [join(here, '..', 'src', 'lib', 'estimator.ts')],
    bundle: true, write: false, format: 'iife', globalName: 'somaEstimator',
    target: 'chrome110', charset: 'utf8', legalComments: 'none', banner: { js: BANNER },
  });
  return r.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(here, 'estimator.js'), await bundle());
  console.log('extension/estimator.js written');
}
