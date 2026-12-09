import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import { useFitTable } from '../../js/core/kerbs.js';
import { CITY_GRAPH, useCity } from '../helpers/fingerprint.js';
import { roadCheck, summary } from '../helpers/roadcheck.js';

const CEILING = { walkOver: 463, overlaps: 131, holes: 102, walkGaps: 1776, folds: 0, jumps: 185 };

test('the city road surface: no footpath on the carriageway, no folded junction fills, no growth in gaps and overlaps', () => {
  try {
    useFitTable(JSON.parse(fs.readFileSync(path.join(path.dirname(CITY_GRAPH), 'fits.json'), 'utf8')));
    useCity(7, 'exam');
    const r = roadCheck(MAP);
    const counts = summary(r);
    for (const [k, max] of Object.entries(CEILING)) {
      const worst = r[k]
        .slice(0, 5)
        .map((c) => `${c.key} at ${c.x.toFixed(0)},${c.z.toFixed(0)} (${c.area.toFixed(1)})`)
        .join('; ');
      assert.ok(counts[k] <= max, `${k}: ${counts[k]} > ${max}; worst: ${worst}`);
    }
  } finally {
    useFitTable(null);
    MAP.city = false;
    MAP.town = undefined;
    MAP.built = false;
  }
});
