import { mergeConfig } from 'vitest/config'
import base from './vitest.config.js'

// Breaks are looked for in a copy of the repository, once for each of them. These tests start other
// programs or compare written files, which is slow there or does not work. Those that go through every example would take
// hours.
export default mergeConfig(base, {
  test: { exclude: ['packages/play/tests/**', 'packages/resolver/tests/docs.test.ts', 'packages/studio/tests/same-as-command-line.test.ts', 'packages/bar-plan/tests/generated.test.ts', ...['generated', 'words', 'examples', 'any-text', 'speed', 'ranges'].map(name => `packages/reference/tests/${name}.test.ts`)] },
})
