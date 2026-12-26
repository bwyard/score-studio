import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packages = fileURLToPath(new URL('./packages', import.meta.url)).replaceAll('\\', '/')

export default defineConfig({
  resolve: { alias: [{ find: /^@score\/([a-z-]+)$/, replacement: `${packages}/$1/src/index.ts` }] },
  test: {
    include: ['packages/*/tests/**/*.test.ts'],
    // These fail when the computer has other work, so they run by themselves: pnpm test:speed.
    exclude: ['packages/*/tests/speed.test.ts'],
    // Only for a test that hangs. How long anything may take is up to the speed tests.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**'],
      // Its tests run in a real browser, with `pnpm test:window`.
      exclude: ['packages/ui/**'],
      thresholds: { statements: 90, branches: 85, functions: 90, lines: 90 },
    },
  },
})
