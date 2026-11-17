import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('the analytics app_version matches package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const src = fs.readFileSync(path.join(ROOT, 'js', 'app', 'analytics.js'), 'utf8');
  assert.equal(src.match(/APP_VERSION = '([^']+)'/)[1], pkg.version);
});
