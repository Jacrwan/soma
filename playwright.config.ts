import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: 0,
  timeout: 15_000,
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:5179', headless: true,
    // The update card (lib/updates.ts) would sit over every test; update-card.spec.ts turns it back on.
    // Blocks over for today are folded (todays-plan.spec.ts checks that); the rest run at any hour.
    storageState: { cookies: [], origins: [{ origin: 'http://127.0.0.1:5179', localStorage: [{ name: 'soma_updates_off', value: '1' }, { name: 'soma_plan_earlier', value: '1' }, { name: 'soma_week_off', value: '1' }] }] },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5179',
    url: 'http://127.0.0.1:5179',
    env: {
      DASHBOARD_V2: 'true',
      DASHBOARD_V2_DATA_MODE: 'mock',
      VITE_SUPABASE_URL: 'https://soma-regression.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'regression-test-key',
      VITE_DEVELOPER_EMAIL: '',
    },
  },
});
