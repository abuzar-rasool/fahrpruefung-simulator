import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MODES, OPENING_LINES, PRACTICE_MODES, continueLabel, modeOf, practiceModeOf } from '../../js/ui/modes.js';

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

test('the voice download fetches the opening sentences of exam, learning and practice modes', () => {
  assert.deepEqual(OPENING_LINES, [MODES.exam.first, MODES.train.first, MODES.free.first]);
  const preload = readFileSync(new URL('../../js/app/preload.js', import.meta.url), 'utf8');
  for (const m of Object.values(MODES))
    assert.ok(!preload.includes(m.first[0]), 'preload.js keeps no copy of: ' + m.first[0]);
});

test('practice modes cover learning and free practice, defaulting to learning', () => {
  assert.deepEqual(PRACTICE_MODES, ['train', 'free']);
  assert.equal(practiceModeOf('train'), 'train');
  assert.equal(practiceModeOf('free'), 'free');
  assert.equal(practiceModeOf('exam'), 'train');
  assert.equal(practiceModeOf(undefined), 'train');
});

test('the page writes no fixed key letter: keys come from the bindings of this keyboard', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const drive = html.slice(html.indexOf('<div id="drive"'), html.indexOf('<div id="tRotate">'));
  assert.ok(drive.length > 500, 'found the drive block');
  const menus = html.replace(drive, '').replace(/<style>[\s\S]*?<\/style>/, '');
  assert.deepEqual(menus.match(/<kbd[^>]*>\s*(?!Esc\b|Enter\b)[^<\s][^<]*<\/kbd>/g) || [], []);
  assert.deepEqual(menus.replace(/<svg[\s\S]*?<\/svg>/g, '').match(/\([A-Z]\)|\b[A-Z]\/[A-Z]\/[A-Z]\b/g) || [], []);
});
