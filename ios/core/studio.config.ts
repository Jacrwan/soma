import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** The 3D characters for the iPhone app, as one script: `npm run ios`. No account, no network, nothing about anyone. */
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
export default defineConfig({
  root, publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: resolve(root, 'ios/Soma/Core'), emptyOutDir: false, target: 'safari17', minify: true, reportCompressedSize: false,
    lib: { entry: resolve(root, 'src/native/studio.ts'), formats: ['iife'], name: 'SomaStudio', fileName: () => 'studio.js' },
  },
});
