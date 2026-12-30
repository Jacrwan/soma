import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { dashboardV2Enabled } from './config/dashboardV2'
import { blogPlugin } from './config/blog'
import { schoolRaceEnabled } from './config/schoolRace'
import { roomsEnabled } from './config/rooms'

/** What's switched on, for the iPhone app: it can't be rebuilt the day a feature opens, so it reads /open.json (src/native/together.ts). `google` is the public id the website asks Google with. */
const openPlugin = (mode: string): Plugin => ({
  name: 'soma-open',
  generateBundle() {
    const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
    this.emitFile({ type: 'asset', fileName: 'open.json', source: JSON.stringify({ race: schoolRaceEnabled(env), rooms: roomsEnabled(env), google: env.VITE_GOOGLE_CLIENT_ID ?? null }) })
  },
})

export default defineConfig(({ mode }) => ({
  define: {
    __DASHBOARD_V2_ENABLED__: JSON.stringify(dashboardV2Enabled({
      ...loadEnv(mode, process.cwd(), ''),
      ...process.env,
    })),
    __SCHOOL_RACE_ENABLED__: JSON.stringify(schoolRaceEnabled({
      ...loadEnv(mode, process.cwd(), ''),
      ...process.env,
    })),
    __ROOMS_ENABLED__: JSON.stringify(roomsEnabled({
      ...loadEnv(mode, process.cwd(), ''),
      ...process.env,
    })),
  },
  plugins: [react(), blogPlugin(), openPlugin(mode)],
  worker: { format: 'es' },
  server: {
    host: true,
    proxy: {
      '/canvas-api': {
        target: 'https://djusd.instructure.com',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/canvas-api/, ''),
      },
    },
  },
}))
