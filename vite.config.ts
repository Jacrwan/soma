import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { dashboardV2Enabled } from './config/dashboardV2'
import { blogPlugin } from './config/blog'

export default defineConfig(({ mode }) => ({
  define: {
    __DASHBOARD_V2_ENABLED__: JSON.stringify(dashboardV2Enabled({
      ...loadEnv(mode, process.cwd(), ''),
      ...process.env,
    })),
    // /design-lab (src/components/DesignLab) is left out of production builds.
    __DESIGN_LAB_ENABLED__: JSON.stringify(process.env.VERCEL_ENV !== 'production'),
  },
  plugins: [react(), blogPlugin()],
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
