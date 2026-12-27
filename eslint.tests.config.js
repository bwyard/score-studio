import tseslint from 'typescript-eslint'

/** Tests are free in how they are written. Only a promise nobody waits for is wrong: its failure is told of another test, or of none. */
export default tseslint.config({
  files: ['packages/*/tests/**/*.ts', 'packages/ui/src/test/**/*.ts', 'apps/*/{tests,e2e}/**/*.ts'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      project: ['tsconfig.tests.json', 'packages/ui/tsconfig.json', 'apps/studio/tsconfig.json'],
      tsconfigRootDir: import.meta.dirname,
      extraFileExtensions: ['.svelte'],
    },
  },
  linterOptions: { reportUnusedDisableDirectives: 'off' },
  rules: { '@typescript-eslint/no-floating-promises': 'error' },
}, { ignores: ['**/dist/**', '**/build/**', '**/*.config.ts', '**/*.js', '**/*.mjs', '**/src-tauri/**'] })
