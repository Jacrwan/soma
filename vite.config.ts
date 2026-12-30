import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { dashboardV2Enabled } from './config/dashboardV2'
import { blogPlugin } from './config/blog'
import { schoolRaceEnabled } from './config/schoolRace'
import { roomsEnabled } from './config/rooms'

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
  plugins: [react(), blogPlugin()],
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
