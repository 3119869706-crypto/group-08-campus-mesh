import { defineConfig, devices } from '@playwright/test'

const channel = process.env.PW_CHANNEL || undefined

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    ...(channel ? { channel } : {})
  },
  webServer: [
    {
      command: 'pnpm --filter @campusmesh/server exec tsx src/index.ts',
      url: 'http://127.0.0.1:3000/api/v1/health',
      timeout: 120_000,
      reuseExistingServer: !process.env.CI
    },
    {
      command: 'pnpm --filter @campusmesh/web exec vite --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      timeout: 120_000,
      reuseExistingServer: !process.env.CI
    }
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ]
})
