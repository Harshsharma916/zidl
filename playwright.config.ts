import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  webServer: {
    command: 'npm run dev',
    port: 4173,
    timeout: 120_000,
    // Blank beats anything in sdk/.env.development: this run has no key and no server.
    env: { VITE_ZIDL_API_BASE: '', VITE_ZIDL_KEY: '' },
  },
  use: {
    baseURL: 'http://localhost:4173',
    launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] },
  },
})
