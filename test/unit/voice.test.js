import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { VOICE } from '../../js/data/voice.js';

const ROOT = path.join(import.meta.dirname, '..', '..');

test('every sentence the examiner can say has a recording in German and English, and the files exist', () => {
  const phrases = JSON.parse(
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'phrases.js')], { encoding: 'utf8' }),
  );
  const missing = phrases.filter(([de, en]) => !VOICE.de[de] || !VOICE.en[en]).map(([de]) => de);
  assert.deepEqual(missing, [], 'run tools/make_voices.py for the new sentences');
  for (const lang of ['de', 'en'])
    for (const file of Object.values(VOICE[lang]))
      assert.ok(fs.existsSync(path.join(ROOT, 'public', 'audio', file)), file);
});
