import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CITY_BASELINE_FILE, CITY_METRICS, measureCity, readCity, readRef, worse } from '../helpers/fidelity.js';

test('the reference holds the real A 3 junctions, streets, signals and LoD2 buildings of Offenbach', () => {
  const ref = readRef();
  assert.deepEqual(Object.keys(ref.exits).sort(), ['52', '53']);
  assert.ok(ref.ways.filter((w) => w.city).length > 2000, 'city streets');
  assert.ok(
    ref.ways.some((w) => w.c === 'motorway' && /A 3/.test(w.ref || '')),
    'A 3',
  );
  assert.ok(ref.signals.length > 400, 'signals');
  assert.ok(ref.buildings.length > 3000, 'LoD2 buildings');
});

test('the whole-city graph is nowhere further from the real world than the stored city baseline', () => {
  const base = JSON.parse(fs.readFileSync(CITY_BASELINE_FILE, 'utf8'));
  const now = measureCity();
  const lost = Object.keys(CITY_METRICS)
    .filter((name) => worse(name, now[name], base[name], CITY_METRICS))
    .map((name) => `${name}: ${base[name]} → ${now[name]} ${CITY_METRICS[name].unit}`);
  assert.deepEqual(lost, [], 'city fidelity got worse (see node tools/fidelity.js city)');
  const better = Object.keys(CITY_METRICS).filter((name) => worse(name, base[name], now[name], CITY_METRICS));
  assert.deepEqual(better, [], 'city fidelity got better: store it with node tools/fidelity.js city-write');
});

test('the whole-city graph has the shape the city fidelity check reads, so new real-world data cannot go unmeasured', () => {
  const city = readCity();
  const wire = 'new city data: wire it into measureCity (test/helpers/fidelity.js) and store a new city baseline';
  assert.deepEqual(
    Object.keys(city).sort(),
    [
      'advisory',
      'areas',
      'attribution',
      'bans',
      'bikes',
      'centre',
      'conds',
      'de',
      'duals',
      'edges',
      'en',
      'exits',
      'gate',
      'geo',
      'id',
      'junctions',
      'lanes',
      'lefts',
      'lights',
      'lit',
      'markings',
      'medians',
      'msigns',
      'names',
      'noThrough',
      'nodes',
      'outline',
      'placements',
      'relation',
      'schools',
      'signalCrossings',
      'site',
      'start',
      'streetPoints',
      'style',
      'turns',
      'version',
      'ways',
      'zones',
    ],
    wire,
  );
});
