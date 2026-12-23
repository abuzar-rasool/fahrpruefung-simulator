import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { publish, runSteps } from '../../tools/add_city.js';
import { writeFits } from '../../tools/build_city_fits.js';
import { blankShare } from '../../tools/build_ground_cover.js';
import { regionOf } from '../../tools/build_street_facts.js';
import {
  STATES,
  bulkArchives,
  cityRecord,
  cityRecords,
  fallbacks,
  packDir,
  sourcesOf,
} from '../../tools/city_sources.js';
import { signGrid, signTiles } from '../../tools/mapillary_signs.js';

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-add-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const fill = (dir, files) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
};

test('a build that stopped goes on with the first missing step, and a changed record starts again', async (t) => {
  const work = folder(t);
  const ran = [];
  let broken = true;
  const steps = [
    ['map', () => ran.push('map')],
    [
      'ground',
      () => {
        if (broken) throw new Error('no network');
        ran.push('ground');
      },
    ],
    ['facts', () => ran.push('facts')],
  ];
  await assert.rejects(
    runSteps(work, 'a', steps, () => {}),
    /no network/,
  );
  broken = false;
  await runSteps(work, 'a', steps, () => {});
  assert.deepEqual(ran, ['map', 'ground', 'facts']);
  await runSteps(work, 'a', steps, () => {});
  assert.equal(ran.length, 3);
  await runSteps(work, 'b', steps, () => {});
  assert.deepEqual(ran.slice(3), ['map', 'ground', 'facts']);
});

test('publishing swaps the whole folder, keeps the old one and leaves build notes out', (t) => {
  const base = folder(t);
  const [from, to, previous] = ['new', 'town/v1', 'previous/town-1'].map((name) => path.join(base, name));
  fill(to, { 'graph.json': 'old', 'cover.bin': 'old', 't_0_0.bin': 'old', 't_9_9.bin': 'old' });
  fill(from, { 'graph.json': 'new', 'cover.bin': 'new', 't_0_0.bin': 'new', 'report.json': '{}' });
  assert.equal(publish(from, to, previous), previous);
  assert.deepEqual(fs.readdirSync(to).sort(), ['cover.bin', 'graph.json', 't_0_0.bin']);
  assert.equal(fs.readFileSync(path.join(to, 'graph.json'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(previous, 't_9_9.bin'), 'utf8'), 'old');
});

test('publishing never drops finished data: a build without the ground cover changes nothing', (t) => {
  const base = folder(t);
  const [from, to, previous] = ['new', 'town/v1', 'previous/town-1'].map((name) => path.join(base, name));
  fill(to, { 'graph.json': 'old', 'cover.bin': 'old', 'facts.json': 'old' });
  fill(from, { 'graph.json': 'new' });
  assert.throws(() => publish(from, to, previous), /no cover\.bin, facts\.json/);
  assert.deepEqual(fs.readdirSync(to).sort(), ['cover.bin', 'facts.json', 'graph.json']);
  assert.equal(fs.existsSync(previous), false);
});

test('the kerb corners of a new city are fitted from the finished build, before it is published or registered', (t) => {
  const dir = folder(t);
  const published = packDir('frankfurt-rebstock');
  for (const name of ['graph.json', 'facts.json']) {
    const data = JSON.parse(fs.readFileSync(path.join(published, name), 'utf8'));
    fs.writeFileSync(path.join(dir, name), JSON.stringify({ ...data, id: 'musterstadt' }));
  }
  writeFits(dir, 'musterstadt');
  const read = (from) => JSON.parse(fs.readFileSync(path.join(from, 'fits.json'), 'utf8'));
  assert.deepEqual(read(dir), read(published));
});

test('every registered city has one record with a known way to its sources', () => {
  const ids = cityRecords().map((record) => record.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const { id } of CITIES) {
    const record = cityRecord(id);
    sourcesOf(record);
    bulkArchives(record);
  }
  assert.throws(() => cityRecord('musterstadt'), /tools\/cities\.json/);
});

test('a state without an entry falls back to OpenStreetMap and never borrows the sources of Hessen', () => {
  const place = { id: 'musterstadt', state: 'DE-BY' };
  const { buildings, aerial, trees, counts } = sourcesOf(place);
  assert.deepEqual([buildings, aerial ?? null, trees, counts ?? null], [null, null, null, null]);
  assert.equal(fallbacks(place).length, 3);
  assert.deepEqual(fallbacks(cityRecord('frankfurt')), []);
  assert.throws(() => sourcesOf({ id: 'musterstadt' }), /federal state/);
  assert.throws(() => sourcesOf({ ...place, lod2Bulk: ['a/b'] }), /no LoD2 source for DE-BY/);
  assert.throws(() => sourcesOf({ ...place, trees: 'frankfurt' }), /no tree register/);
  for (const state of Object.values(STATES)) assert.ok([32, 33].includes(state.utmZone) && state.holder);
});

test('an empty aerial photograph is noticed instead of turning a city into paving', () => {
  const white = Buffer.alloc(300, 255);
  const photo = Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) % 251));
  const cells = Array.from({ length: 100 }, (_, i) => i);
  assert.equal(blankShare(white, 3, cells), 1);
  assert.ok(blankShare(photo, 3, cells) < 0.05);
});

test('real signs are fetched in tiles that neighbouring areas share', () => {
  const [a, b] = [
    { s: 49.9671, w: 9.1312, n: 49.9849, e: 9.1668 },
    { s: 49.9702, w: 9.1401, n: 49.9901, e: 9.1702 },
  ].map((box) => signTiles(signGrid(box)).map((tile) => `${tile.s},${tile.w}`));
  assert.ok(a.includes('49.965,9.13'));
  assert.ok(a.filter((tile) => b.includes(tile)).length >= 15);
});

test('a city takes its timetable day from its own region, not from cities far away', () => {
  const box = (s, w) => ({ s, w, n: s + 0.02, e: w + 0.02 });
  const offenbach = box(50.1, 8.75);
  assert.deepEqual(regionOf(box(50.12, 8.6), [offenbach, box(52.5, 13.4)]), { s: 50.1, w: 8.6, n: 50.14, e: 8.77 });
});
