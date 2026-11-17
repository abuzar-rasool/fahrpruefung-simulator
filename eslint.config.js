// ESLint (flat config). The game is plain ES modules: every name a file uses must be imported or be a browser global,
// so a missing import, an unused import or variable and dead code are errors.
import js from '@eslint/js';
import globals from 'globals';

const strict = {
  'no-unused-vars': ['error', { vars: 'all', args: 'none', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-cond-assign': 'off', 'no-fallthrough': 'off', 'no-case-declarations': 'off',
  'prefer-const': 'error', 'no-var': 'error', eqeqeq: ['error', 'smart'],
};

export default [
  { ignores: ['js/vendor/**', 'js/data/**', 'dist/**', 'node_modules/**', 'coverage/**', 'logs/**'] },
  js.configs.recommended,
  { // the game, in the browser; three.js is the one classic global (js/vendor)
    files: ['js/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.browser, THREE: 'readonly' } },
    rules: strict,
  },
  { // tests and tools run in Node
    files: ['test/**/*.js', 'tools/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: { ...globals.node } },
    rules: strict,
  },
  { // browser tests: the functions given to page.evaluate() run inside the game page (game names via dev/debug.js)
    files: ['test/e2e/**/*.js', 'test/helpers/browser.js', 'tools/ht_e2e.js', 'tools/botdrive.js', 'tools/build_signs.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-undef': 'off' },
  },
  { // the test bot is evaluated inside the page (dev/debug.js puts the game's exports on window)
    files: ['tools/testbot.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser } },
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
