import js from '@eslint/js';
import globals from 'globals';

const noComments = {
  meta: {
    type: 'suggestion',
    messages: {
      comment:
        'No comments in code: say it with names and small functions; explanations belong in docs/, the commit message or the pull request.',
    },
  },
  create: (context) => ({
    Program() {
      for (const c of context.sourceCode.getAllComments())
        if (c.type !== 'Shebang') context.report({ loc: c.loc, messageId: 'comment' });
    },
  }),
};
const GROWING_CALLS = new Set(['push', 'unshift', 'splice', 'concat']);
const isShort = (list) =>
  list.type === 'ArrayExpression' && list.elements.every((item) => item?.type !== 'SpreadElement');
const noSpreadLists = {
  meta: {
    type: 'problem',
    messages: {
      spread:
        'A list that grows with the map runs out of stack when each item is an argument: use addAll from js/core/util.js.',
    },
  },
  create: (context) => ({
    CallExpression({ callee, arguments: args }) {
      if (callee.type !== 'MemberExpression' || !GROWING_CALLS.has(callee.property.name)) return;
      for (const arg of args)
        if (arg.type === 'SpreadElement' && !isShort(arg.argument)) context.report({ node: arg, messageId: 'spread' });
    },
  }),
};
const house = { rules: { 'no-comments': noComments, 'no-spread-lists': noSpreadLists } };

const strict = {
  'no-unused-vars': ['error', { vars: 'all', args: 'none', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-cond-assign': 'off',
  'no-fallthrough': 'off',
  'no-case-declarations': 'off',
  'prefer-const': 'error',
  'one-var': ['error', 'never'],
  'no-var': 'error',
  eqeqeq: ['error', 'smart'],
};

export default [
  {
    ignores: [
      '.claude/**',
      'js/data/**',
      'dist/**',
      'dist-dev/**',
      'node_modules/**',
      'coverage/**',
      'logs/**',
      'private/**',
    ],
  },
  js.configs.recommended,
  { files: ['**/*.js'], plugins: { house }, rules: { 'house/no-comments': 'error' } },
  { files: ['js/**/*.js', 'tools/**/*.js'], rules: { 'house/no-spread-lists': 'error' } },
  {
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.browser } },
    rules: strict,
  },
  {
    files: ['test/**/*.js', 'tools/**/*.js', 'eslint.config.js', 'vite.config.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.node } },
    rules: strict,
  },
  {
    files: [
      'test/e2e/**/*.js',
      'test/helpers/browser.js',
      'test/helpers/analytics.js',
      'test/helpers/lighting.js',
      'test/helpers/interruptions.js',
      'test/helpers/phone.js',
      'test/helpers/visible-texts.js',
      'tools/ht_e2e.js',
      'tools/lighting-review.js',
      'tools/lighting-benchmark.js',
      'tools/citybench.js',
      'tools/cityload.js',
      'tools/speed_test.js',
      'tools/botdrive.js',
      'tools/build_signs.js',
      'tools/build_share_picture.js',
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-undef': 'off' },
  },
  {
    files: ['public/boot.js', 'public/landing/start.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser } },
    rules: strict,
  },
  {
    files: ['public/sw.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.serviceworker } },
    rules: strict,
  },
  {
    files: ['tools/testbot.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
