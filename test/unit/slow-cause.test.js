import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { slowCause } from '../../js/ui/slow-cause.js';

const slow = {
  renderer: 'webgpu',
  webgpuOffered: true,
  chip: 'intel gen-12lp',
  slowSeconds: 90,
  slowSide: 'graphics',
};

test('a slow drive names one cause, the one that is easiest to fix first', () => {
  const table = [
    [{ chip: 'Google SwiftShader', slowSide: 'script' }, 'software'],
    [{ chip: 'ANGLE (Microsoft Basic Render Driver)' }, 'software'],
    [{ slowSide: 'screen', renderer: 'webgl', webgpuOffered: false }, 'saver'],
    [{ slowSide: 'script' }, 'busy'],
    [{ slowSide: 'other' }, 'busy'],
    [{ renderer: 'webgl', webgpuOffered: false }, 'webgpu'],
    [{ renderer: 'webgl' }, 'graphics'],
    [{}, 'graphics'],
  ];
  for (const [change, id] of table) assert.equal(slowCause({ ...slow, ...change })?.id, id, JSON.stringify(change));
});

test('a smooth or only shortly slow drive gets no hint, also on a weak computer', () => {
  assert.equal(slowCause({ ...slow, chip: 'SwiftShader', slowSeconds: 0 }), null);
  assert.equal(slowCause({ ...slow, slowSeconds: 29 }), null);
  assert.equal(slowCause({ ...slow, slowSide: null }), null);
  assert.equal(slowCause({}), null);
});

test('every cause has one sentence and one step in German and in English', () => {
  for (const change of [
    { chip: 'llvmpipe' },
    { slowSide: 'screen' },
    { slowSide: 'script' },
    { renderer: 'webgl', webgpuOffered: false },
    {},
  ]) {
    const { text, step } = slowCause({ ...slow, ...change });
    for (const [de, en] of [text, step]) {
      assert.notEqual(de, en);
      for (const line of [de, en]) assert.match(line, /^[A-Z][^.!?]+\.$/);
    }
  }
});

test('the step for weak graphics uses the names that stand in the settings', () => {
  const page = fs.readFileSync(new URL('../../drive.html', import.meta.url), 'utf8');
  const row = page.split('\n').find((line) => line.includes('for="oGfx"'));
  const [, titleDe, titleEn] = row.match(/<strong><span class="de">(.*?)<\/span><span class="en">(.*?)<\/span>/);
  const [, lowDe, lowEn] = row.match(/value="low" data-de="(.*?)" data-en="(.*?)"/);
  const [de, en] = slowCause(slow).step;
  assert.ok(de.includes(`„${titleDe}“ auf „${lowDe}“`), de);
  assert.ok(en.includes(`“${titleEn}” to “${lowEn}”`), en);
});
