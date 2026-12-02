import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** The files `eslint .` skips; eslint.redos.config.js skips the same (#367). */
export const ignores = [
  '**/dist/**',
  '**/node_modules/**',
  '**/playwright-report/**',
  '**/test-results/**',
  'okf/**',
  // The documentation website has its own package and checks (ci.yml).
  'website/**',
  'coverage/**',
  'reports/**',
  '.stryker-tmp/**',
  'data/**',
  'src/test/legacy/**',
  // Agent worktrees inside the checkout hold other branches.
  '.claude/worktrees/**',
];

export default defineConfig(
  { ignores },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/client/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
  },
  // Quality gates, the same as in muffelblog (strict). Tests are excluded from
  // the length rule: a describe block is a list, not logic.
  {
    files: ['**/*.ts', '**/*.mjs', '**/*.js'],
    plugins: { sonarjs },
    rules: {
      complexity: ['error', 10],
      'max-depth': ['error', 4],
      'sonarjs/cognitive-complexity': ['error', 10],
      'max-lines-per-function': [
        'error',
        { max: 50, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  {
    files: ['**/*.test.ts', 'e2e/**'],
    rules: { 'max-lines-per-function': 'off' },
  },
  // Type-aware rules (#580, owner, 2026-12-01): the rules with few findings,
  // each fixed. `pnpm lint` generates the .gen.ts files first, so the types
  // are read from the current ones.
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Every case of a union is listed; a `default` does not cover the rest
      // (owner, 2026-12-01, #580).
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: false },
      ],
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  prettier,
);
