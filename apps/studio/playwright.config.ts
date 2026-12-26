import { defineConfig, devices } from '@playwright/test'

const address = 'http://localhost:4421'

// As the app has it on Linux. On a Mac the keys are others.
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: process.env['CI'] !== undefined,
  retries: 0,
  workers: 4,
  reporter: 'list',
  use: { baseURL: address, trace: 'off' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1120, height: 780 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], userAgent: LINUX, viewport: { width: 1120, height: 780 } } },
  ],
  // The built window, with the policy that Tauri gives it.
  webServer: { command: 'pnpm preview', url: address, reuseExistingServer: false },
})
