'use strict';
// Lints the game scripts the way the browser runs them: all files from index.html, in order, in one shared
// global scope (plain <script> tags, no modules). So a name used in one file and defined in another is fine,
// but a name defined nowhere, a duplicate top-level name or dead code is reported with its real file and line.
//   node tools/lint.js        (npm run lint)
const fs = require('node:fs');
const path = require('node:path');
const { ESLint } = require('eslint');
const js = require('@eslint/js');
const globals = require('globals');

const ROOT = path.join(__dirname, '..');
const DATA = /\/data\//;   // generated model/texture data: only their top-level names matter
const files = [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="(js\/[^"?]+)/g)].map((m) => m[1]).filter((f) => !f.includes('/vendor/'));

let code = '', map = [];
const dataGlobals = {};
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (DATA.test(f)) { for (const m of src.matchAll(/^const ([A-Z_]+)\s*=/gm)) dataGlobals[m[1]] = 'readonly'; continue; }
  map.push([code.split('\n').length, f]);
  code += src.replace(/^'use strict';/m, '') + '\n';
}
const where = (line) => { let at = map[0]; for (const m of map) if (m[0] <= line) at = m; return `${at[1]}:${line - at[0] + 1}`; };

(async () => {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [js.configs.recommended, {
      languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser, ...dataGlobals, THREE: 'readonly' } },
      rules: {
        'no-unused-vars': ['error', { vars: 'all', args: 'none', caughtErrors: 'none' }],
        'no-empty': 'off', 'no-cond-assign': 'off', 'no-fallthrough': 'off', 'no-case-declarations': 'off',
        'no-func-assign': 'off',   // seedui.js / livelog.js wrap global functions on purpose
      },
    }],
  });
  const [res] = await eslint.lintText(code, { filePath: 'game.js' });
  // Known and intended: typeof-guarded test hooks
  const msgs = res.messages.filter((m) => !(m.ruleId === 'no-undef' && /'(module|FAHR_SEED)'/.test(m.message)));
  for (const m of msgs) console.log(`${where(m.line)}  ${m.ruleId || 'parse'}  ${m.message}`);
  console.log(msgs.length ? `\n${msgs.length} problem(s) in ${files.length} files` : `lint: ${files.length} files clean`);
  process.exitCode = msgs.length ? 1 : 0;
})();
