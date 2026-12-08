import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import {
  ALL_SEEDS,
  SAMPLE,
  STYLES,
  TOWNS_FILE,
  hash,
  readJson,
  townData,
  townFingerprint,
} from '../helpers/fingerprint.js';

const REWRITE = 'if the change of the town is wanted, run node tools/fingerprint.js write and commit the file';

test('the stored fingerprints hold every generated town: seeds 1 to 200 in each of the four styles', () => {
  const stored = readJson(TOWNS_FILE);
  assert.deepEqual(Object.keys(stored).sort(), [...STYLES].sort());
  for (const style of STYLES)
    assert.deepEqual(
      Object.keys(stored[style]).map(Number),
      ALL_SEEDS,
      `style ${style} does not hold seeds 1 to ${ALL_SEEDS.length}`,
    );
});

test('a sample of generated towns is byte-identical to the stored fingerprints', () => {
  const stored = readJson(TOWNS_FILE);
  const changed = SAMPLE.filter(([style, seed]) => townFingerprint(seed, style) !== stored[style][seed]);
  assert.deepEqual(changed, [], `these towns changed (${REWRITE}); npm run test:towns checks all of them`);
});

test('the fingerprint changes when one speed limit of one street changes', () => {
  townFingerprint(7, 'klein');
  const before = hash(JSON.stringify(townData()));
  const edge = MAP.edgeList[MAP.edgeList.length >> 1];
  edge.limit += 10;
  const after = hash(JSON.stringify(townData()));
  edge.limit -= 10;
  assert.notEqual(after, before);
  assert.equal(hash(JSON.stringify(townData())), before);
});
