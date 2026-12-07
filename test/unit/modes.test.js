import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODES, OPENING_LINES, continueLabel, modeOf } from '../../js/ui/modes.js';

test('the menu always offers the test, first as a start and later as a welcome back', () => {
  const first = continueLabel({});
  assert.equal(first.mode, 'exam');
  assert.deepEqual(first.kicker, ['Bereit?', 'Ready?']);
  for (const lastMode of ['exam', 'train', 'free', 'demo']) {
    const back = continueLabel({ lastMode });
    assert.equal(back.mode, 'exam', lastMode);
    assert.deepEqual(back.kicker, ['Willkommen zurück', 'Welcome back'], lastMode);
  }
});

test('the welcome back names the result of the last test', () => {
  const c = continueLabel({ lastMode: 'exam', lastRun: { mode: 'exam', verdict: 'fail' } });
  assert.deepEqual(c.sub, ['Zuletzt nicht bestanden', 'Last time not passed']);
  assert.deepEqual(continueLabel({ lastMode: 'exam' }).sub, MODES.exam.name);
});

test('an unknown mode is named and opened as the test', () => {
  assert.equal(modeOf('nonsense'), MODES.exam);
});

test('the voice download fetches exactly the opening sentence of every mode', () => {
  assert.deepEqual(
    OPENING_LINES,
    Object.values(MODES).map((m) => m.first),
  );
  const preload = readFileSync(new URL('../../js/app/preload.js', import.meta.url), 'utf8');
  for (const [de] of OPENING_LINES) assert.ok(!preload.includes(de), 'preload.js keeps no copy of: ' + de);
});
