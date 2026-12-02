import { readFileSync } from 'node:fs';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * The files that may write HTML into the page (#623), with their reasons:
 * html-sinks.json, which src/test/html-sinks.test.ts keeps exact.
 */
const htmlSinks = Object.keys(
  JSON.parse(
    readFileSync(new URL('./html-sinks.json', import.meta.url), 'utf8'),
  ),
);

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

/** The raw network access the client may use only in network.ts (#560). */
const RAW_NETWORK = ['fetch', 'XMLHttpRequest', 'EventSource', 'WebSocket'].map(
  (name) => ({
    name,
    message: `The client reaches the server through its SDK and network.ts, not with ${name} (#560).`,
  }),
);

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
      // One import per module (#601); `import type` may stand apart.
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      'max-depth': ['error', 4],
      'sonarjs/cognitive-complexity': ['error', 10],
      'max-lines-per-function': [
        'error',
        { max: 50, skipBlankLines: true, skipComments: true },
      ],
    },
  },
  // No HTML into the page outside the files of html-sinks.json (#623): a
  // component escapes by itself, a string does not.
  {
    files: ['src/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/test/**', ...htmlSinks],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(innerHTML|outerHTML)$/]",
          "AssignmentExpression[left.type='MemberExpression'][left.property.value=/^(innerHTML|outerHTML)$/]",
          'CallExpression[callee.property.name=/^(insertAdjacentHTML|createContextualFragment)$/]',
          "CallExpression[callee.object.name='document'][callee.property.name=/^write(ln)?$/]",
        ].map((selector) => ({
          selector,
          message:
            'Writes HTML into the page: use a component (it escapes by itself), or list the file with its reason in html-sinks.json (#623).',
        })),
      ],
    },
  },
  {
    files: ['**/*.test.ts', 'e2e/**'],
    rules: { 'max-lines-per-function': 'off' },
  },
  // The client reaches the server only through its transport (#560):
  // src/client/network.ts is the one module that calls `fetch`; the game's
  // calls go through the SDK (sdk.gen.ts) or api.ts. The tests pass fakes.
  {
    files: ['src/client/**/*.ts'],
    ignores: ['src/client/network.ts', '**/*.test.ts'],
    rules: {
      'no-restricted-globals': ['error', ...RAW_NETWORK],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].flatMap((object) =>
          RAW_NETWORK.map(({ name, message }) => ({
            object,
            property: name,
            message,
          })),
        ),
        {
          object: 'navigator',
          property: 'sendBeacon',
          message: 'A beacon sends no header: use `lasting` of network.ts.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[computed=true][object.name=/^(window|globalThis|self)$/]',
          message:
            'No computed access to the global object: it would hide a raw network call (#560).',
        },
      ],
    },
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
