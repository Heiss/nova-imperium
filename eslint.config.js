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

/** Computed access to the global object would hide a raw network call (#560). */
const COMPUTED_GLOBAL = {
  selector:
    'MemberExpression[computed=true][object.name=/^(window|globalThis|self)$/]',
  message:
    'No computed access to the global object: it would hide a raw network call (#560).',
};

/** The raw network access the client may use only in network.ts (#560). */
const RAW_NETWORK = ['fetch', 'XMLHttpRequest', 'EventSource', 'WebSocket'].map(
  (name) => ({
    name,
    message: `The client reaches the server through its SDK and network.ts, not with ${name} (#560).`,
  }),
);

/**
 * The selectors of the HTML sinks (#623): no HTML into the page outside the
 * files of html-sinks.json. `no-restricted-syntax` is one rule, so every block
 * that sets it must carry these for the files the sink block covers.
 */
const SINK_SELECTORS = [
  "AssignmentExpression[left.type='MemberExpression'][left.property.name=/^(innerHTML|outerHTML)$/]",
  "AssignmentExpression[left.type='MemberExpression'][left.property.value=/^(innerHTML|outerHTML)$/]",
  'CallExpression[callee.property.name=/^(insertAdjacentHTML|createContextualFragment)$/]',
  "CallExpression[callee.object.name='document'][callee.property.name=/^write(ln)?$/]",
].map((selector) => ({
  selector,
  message:
    'Writes HTML into the page: use a component (it escapes by itself), or list the file with its reason in html-sinks.json (#623).',
}));

/**
 * The ways to read the real clock, by their syntax tree: the bare forms and
 * the ones through `globalThis`, a computed name, a reference, a destructuring,
 * `Date()` without `new` and `Reflect.construct` (review of #559). A date made
 * of a value (`new Date(0)`, `Date.UTC`, `Date.parse`) is no read.
 */
const CLOCK_READS = [
  [
    "NewExpression[callee.name='Date'][arguments.length=0]",
    'no new Date() without an argument',
  ],
  [
    "NewExpression[callee.object.name=/^(globalThis|window|self|global)$/][callee.property.name='Date'][arguments.length=0]",
    'no new globalThis.Date() without an argument',
  ],
  ["CallExpression[callee.name='Date']", 'no Date() (it answers now)'],
  [
    "CallExpression[callee.object.name='Reflect'][callee.property.name='construct'][arguments.0.name='Date'][arguments.length=1]",
    'no Reflect.construct(Date) without arguments',
  ],
  [
    "CallExpression[callee.object.name='Reflect'][callee.property.name='construct'][arguments.0.name='Date'][arguments.1.type='ArrayExpression'][arguments.1.elements.length=0]",
    'no Reflect.construct(Date, []) without arguments',
  ],
  [
    "MemberExpression[object.name='Date'][property.name='now']",
    'no Date.now()',
  ],
  [
    "MemberExpression[object.name='Date'][property.value='now']",
    "no Date['now']()",
  ],
  [
    "MemberExpression[object.property.name='Date'][property.name='now']",
    'no globalThis.Date.now()',
  ],
  [
    "MemberExpression[object.property.name='Date'][property.value='now']",
    "no globalThis.Date['now']()",
  ],
  [
    "VariableDeclarator[init.name='Date'] > ObjectPattern > Property[key.name='now']",
    'no destructured now of Date',
  ],
  [
    "VariableDeclarator[init.property.name='Date'] > ObjectPattern > Property[key.name='now']",
    'no destructured now of globalThis.Date',
  ],
].map(([selector, message]) => ({ selector, message }));

/** The clock rule as options of `no-restricted-syntax`. */
const CLOCK_OPTIONS = CLOCK_READS.map(({ selector, message }) => ({
  selector,
  message: `Tests take the time from the injected clock or a fixed value (#552): ${message}.`,
}));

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
      'no-restricted-syntax': ['error', ...SINK_SELECTORS],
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
      'no-restricted-syntax': ['error', COMPUTED_GLOBAL],
    },
  },
  // `no-restricted-syntax` is one rule: the code of the client that the block
  // of the HTML sinks covers keeps those selectors beside the computed access
  // to the global object (review of #592).
  {
    files: ['src/client/**/*.ts'],
    ignores: ['src/client/network.ts', '**/*.test.ts', ...htmlSinks],
    rules: {
      'no-restricted-syntax': ['error', COMPUTED_GLOBAL, ...SINK_SELECTORS],
    },
  },
  // Tests do not read the real clock (owner, 2026-12-01, #552): the time
  // comes through the injected clock or a fixed value. The E2E server runs on
  // the real clock; its tests read it through `wallClock` and
  // `browserClock` of e2e/helpers.ts, the one place allowed to. e2e/seed/ is
  // no test: the command writes the database of the running server, on its
  // clock [V].
  {
    // Every file a test draws on: the tests, the helpers of src/test/ and of
    // the server, the E2E helpers and specs (review of #559).
    files: [
      '**/*.test.ts',
      'src/test/**/*.ts',
      'src/**/test-helpers.ts',
      'e2e/*.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...CLOCK_OPTIONS],
    },
  },
  // A helper of the tests in src/ is covered by the block of the HTML sinks
  // and by the one of the clock: `no-restricted-syntax` is one rule, so it
  // gets both lists (review of #559).
  {
    files: ['src/**/test-helpers.ts'],
    ignores: htmlSinks,
    rules: {
      'no-restricted-syntax': ['error', ...SINK_SELECTORS, ...CLOCK_OPTIONS],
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
