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
const house = { rules: { 'no-comments': noComments } };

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
  { ignores: ['js/data/**', 'dist/**', 'dist-dev/**', 'node_modules/**', 'coverage/**', 'logs/**'] },
  js.configs.recommended,
  { files: ['**/*.js'], plugins: { house }, rules: { 'house/no-comments': 'error' } },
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
      'tools/ht_e2e.js',
      'tools/lighting-review.js',
      'tools/lighting-benchmark.js',
      'tools/views.js',
      'tools/citybench.js',
      'tools/cityload.js',
      'tools/botdrive.js',
      'tools/build_signs.js',
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-undef': 'off' },
  },
  {
    files: ['public/boot.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser } },
    rules: strict,
  },
  {
    files: ['tools/testbot.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
