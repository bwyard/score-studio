import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'
import { songPackages } from './build/packages.ts'
import { roomPage } from './build/room-page.ts'
import { commandLine, songCases } from './tests/command-line.ts'

export default defineConfig({
  root: import.meta.dirname,
  plugins: [svelte(), tailwindcss(), roomPage()],
  resolve: { alias: songPackages },
  // All at once, because a test is loaded again when one of these is found later.
  optimizeDeps: { entries: ['src/**/*.{ts,svelte}', 'tests/**/*.ts', '../../packages/ui/src/**/*.{ts,svelte}'], include: ['vitest-browser-svelte'] },
  test: {
    include: ['tests/**/*.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
      commands: { commandLine, songCases },
    },
  },
})
