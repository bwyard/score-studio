import tseslint from 'typescript-eslint'
import tsdoc from 'eslint-plugin-tsdoc'

export default tseslint.config(
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { tsdoc },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
      'complexity': ['error', 10],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'tsdoc/syntax': 'error',
    },
  },
  // Songs can call rk4 directly, so its arguments stay as they are.
  { files: ['packages/math/src/rk4.ts'], rules: { 'max-params': 'off' } },
  { ignores: ['**/dist/**', '**/coverage/**', '**/tests/**', '**/*.js', '**/*.mjs'] },
)
