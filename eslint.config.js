import tseslint from 'typescript-eslint'
import svelte from 'eslint-plugin-svelte'
import tsdoc from 'eslint-plugin-tsdoc'

const RUNES = /^\$(state|derived|props)$/

const only = [
  {
    selector: `VariableDeclaration[kind='let'] > VariableDeclarator:not([init.callee.name=${RUNES}]):not([init.callee.object.name=${RUNES}])`,
    message: 'Use const. Only a rune can be a let.',
  },
  { selector: 'TSInterfaceDeclaration', message: 'Use type.' },
  { selector: 'ClassDeclaration:not([superClass.name=/Error$/])', message: 'Use functions. Only an error is a class.' },
]

export default tseslint.config(
  ...tseslint.configs.strictTypeChecked,
  ...svelte.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname, extraFileExtensions: ['.svelte'] },
    },
    plugins: { tsdoc },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
      'complexity': ['error', 10],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'tsdoc/syntax': 'error',
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: { 'prefer-const': 'off', 'svelte/prefer-const': ['error', { destructuring: 'all' }] },
  },
  { files: ['apps/**', 'packages/{perform,studio,ui}/**'], rules: { 'no-restricted-syntax': ['error', ...only] } },
  // Songs can call rk4 directly, so its arguments stay as they are.
  { files: ['packages/math/src/rk4.ts'], rules: { 'max-params': 'off' } },
  { ignores: ['**/dist/**', '**/coverage/**', '**/tests/**', '**/e2e/**', '**/build/**', '**/src/test/*.ts', '**/src-tauri/**', '**/*.config.ts', '**/*.js', '**/*.mjs'] },
)
