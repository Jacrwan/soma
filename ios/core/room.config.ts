import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The study room for the iPhone app (src/native/room.tsx): `npm run ios`.
 * Unlike the core it is a page with files of its own, because reading a face
 * takes models and a worker. The app serves them from its own bundle
 * (ios/Soma/Room/RoomWeb.swift); nothing is fetched from the website but /api.
 */
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
export default defineConfig(({ mode }) => ({
  root, publicDir: false, base: '/',
  define: { __DASHBOARD_V2_ENABLED__: 'true', __SCHOOL_RACE_ENABLED__: 'true', __ROOMS_ENABLED__: 'true', 'process.env.NODE_ENV': '"production"' },
  plugins: [react(), {
    name: 'soma-native-session', enforce: 'pre',
    resolveId(source, importer) {
      if (mode === 'demo' || !/(^|\/)supabase$/.test(source) || importer?.includes('node_modules')) return null;
      return resolve(root, 'src/native/supabase.ts');
    },
  }],
  worker: { format: 'es' },
  build: {
    outDir: resolve(root, 'ios/Soma/Core/room'), emptyOutDir: mode !== 'demo', target: 'safari17', minify: true, reportCompressedSize: false, assetsDir: '', cssCodeSplit: false, assetsInlineLimit: 0, modulePreload: false,
    rollupOptions: { input: resolve(root, 'src/native/room.tsx'), output: { entryFileNames: mode === 'demo' ? 'room-demo.js' : 'room.js', chunkFileNames: `${mode === 'demo' ? 'demo-' : ''}[name]-[hash].js`, assetFileNames: a => a.names.some(n => n.endsWith('.css')) ? (mode === 'demo' ? 'room-demo.css' : 'room.css') : '[name]-[hash][extname]' } },
  },
}));
