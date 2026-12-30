import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Builds the iPhone app's copy of Soma's planning code (src/native/core.ts) as
 * one script: `npm run ios`. With --mode demo, the made-up student from
 * `npm run demo` instead, for trying the app without an account.
 */
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
export default defineConfig(({ mode }) => ({
  root,
  publicDir: false,
  define: { __DASHBOARD_V2_ENABLED__: 'true', __SCHOOL_RACE_ENABLED__: JSON.stringify(process.env.SCHOOL_RACE === 'on' || mode === 'demo'), __ROOMS_ENABLED__: JSON.stringify(process.env.ROOMS === 'on' || mode === 'demo'), 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    // The real app signs in natively (src/native/supabase.ts); the demo keeps the website's stand-in.
    name: 'soma-native-session', enforce: 'pre',
    resolveId(source, importer) {
      if (mode === 'demo' || !/(^|\/)supabase$/.test(source) || importer?.includes('node_modules')) return null;
      return resolve(root, 'src/native/supabase.ts');
    },
  }],
  build: {
    outDir: resolve(root, 'ios/Soma/Core'), emptyOutDir: false, target: 'safari16', minify: true, reportCompressedSize: false,
    lib: { entry: resolve(root, 'src/native/core.ts'), formats: ['iife'], name: 'SomaCoreBundle', fileName: () => mode === 'demo' ? 'core-demo.js' : 'core.js' },
  },
}));
