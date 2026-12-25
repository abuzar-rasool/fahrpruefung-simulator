import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP_VERSION } from '../../js/app/usage.js';
import config from '../../vite.config.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('the analytics app_version matches package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const src = fs.readFileSync(path.join(ROOT, 'js', 'app', 'usage.js'), 'utf8');
  assert.equal(src.match(/APP_VERSION = '([^']+)'/)[1], pkg.version);
});

test('the loading screen shows the version from the first moment, without a script', () => {
  const { transformIndexHtml } = config.plugins.find(({ name }) => name === 'version-in-page');
  const page = transformIndexHtml(fs.readFileSync(path.join(ROOT, 'drive.html'), 'utf8'));
  const [loadingScreen] = page.match(/<div id="boot"[^]*?<canvas/);
  assert.ok(loadingScreen.includes(`>v${APP_VERSION}<`));
});
