import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import { FIT_TABLE, fitCode, fitKey, useFitTable } from '../../js/core/kerbs.js';
import { CITY_GRAPH, useCity } from '../helpers/fingerprint.js';

const FITS = path.join(path.dirname(CITY_GRAPH), 'fits.json');

const close = () => {
  useFitTable(null);
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
};

test('the stored corner fits of the city give the same kerbs as fitting each junction live', () => {
  try {
    const table = JSON.parse(fs.readFileSync(FITS, 'utf8'));
    useFitTable(table);
    assert.ok(FIT_TABLE.table, 'the stored table has the version of js/core/kerbs.js (node tools/build_city_fits.js)');
    useCity(7, 'exam');
    const ids = MAP.nodeList.filter((n) => n.real && n.arms.length >= 2).map((n) => n.id);
    const sample = ids.filter((_, k) => k % 9 === 0).concat(MAP.route.map((st) => st.node));
    const stored = new Map(sample.map((id) => [id, [fitKey(MAP.nodes[id]), fitCode(MAP.nodes[id])]]));
    const matched = ids.filter((id) => table.fits[id] && table.fits[id][0] === fitKey(MAP.nodes[id])).length;
    assert.ok(
      matched >= ids.length * 0.97,
      `${matched} of ${ids.length} junctions match the stored keys; run node tools/build_city_fits.js write`,
    );
    useFitTable(null);
    MAP.built = false;
    useCity(7, 'exam');
    for (const [id, [key, code]] of stored) {
      const n = MAP.nodes[id];
      assert.equal(fitKey(n), key, id);
      assert.deepEqual(fitCode(n), code, id);
    }
  } finally {
    close();
  }
});
