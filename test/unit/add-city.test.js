import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pointAt } from '../../js/core/geo.js';
import { MAP } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { roamSpot } from '../../js/sim/roam.js';
import { publish } from '../../tools/add_city.js';
import { runSteps } from '../../tools/city_steps.js';
import { writeFits } from '../../tools/build_city_fits.js';
import { blankShare, checkPhotographs } from '../../tools/build_ground_cover.js';
import { regionOf } from '../../tools/build_street_facts.js';
import {
  STATES,
  bulkArchives,
  cityRecord,
  cityRecords,
  fallbacks,
  packDir,
  findsPhotoTrees,
  sourcesOf,
} from '../../tools/city_sources.js';
import { buildMapOf, describeCity, describePlaces } from '../../tools/register_city.js';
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
    { name: 'map', run: () => ran.push('map') },
    {
      name: 'ground',
      run: () => {
        if (broken) throw new Error('no network');
        ran.push('ground');
      },
    },
    { name: 'facts', run: () => ran.push('facts') },
  ];
  const build = (record) => runSteps(steps, { record: { id: 'x', ...record }, work, log: () => {} });
  await assert.rejects(build({}), /no network/);
  broken = false;
  await build({});
  assert.deepEqual(ran, ['map', 'ground', 'facts']);
  await build({ plates: ['X'], startConfirmed: false });
  assert.equal(ran.length, 3, 'plates and notes about the start do not change the map');
  await build({ seed: 8 });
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
  const place = { id: 'musterstadt', state: 'DE-SN' };
  const { buildings, aerial, trees, counts } = sourcesOf(place);
  assert.deepEqual([buildings, aerial ?? null, trees, counts ?? null], [null, null, null, null]);
  assert.equal(fallbacks(place).length, 3);
  assert.deepEqual(fallbacks(cityRecord('frankfurt')), []);
  assert.throws(() => sourcesOf({ id: 'musterstadt' }), /federal state/);
  assert.throws(() => sourcesOf({ ...place, lod2Bulk: ['a/b'] }), /no LoD2 source for DE-SN/);
  assert.throws(() => sourcesOf({ ...place, trees: 'frankfurt' }), /no tree register/);
  for (const state of Object.values(STATES)) assert.ok([32, 33].includes(state.utmZone) && state.holder);
});

test('photo trees never go into the OpenStreetMap table of a state that keeps its houses apart', () => {
  const aerial = { leaves: true };
  assert.equal(findsPhotoTrees({ aerial, trees: null, buildings: {} }), true);
  assert.equal(findsPhotoTrees({ aerial, trees: null, buildings: { apart: true } }), false);
  assert.equal(findsPhotoTrees({ aerial, trees: { credit: 'x' }, buildings: {} }), false);
});

test('an empty aerial photograph is noticed instead of turning a city into paving', () => {
  const white = Buffer.alloc(300, 255);
  const photo = Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) % 251));
  const cells = Array.from({ length: 100 }, (_, i) => i);
  assert.equal(blankShare(white, 3, cells), 1);
  assert.ok(blankShare(photo, 3, cells) < 0.05);
});

test('a block at the border of a state may be empty, a whole city may not', () => {
  const border = [
    { name: '0,0', cells: 1000, share: 0.6 },
    { name: '1,0', cells: 9000, share: 0 },
  ];
  assert.equal(checkPhotographs('x', 'Berlin', border).length, 1);
  assert.throws(() => checkPhotographs('x', 'Berlin', [{ name: '0,0', cells: 10, share: 1 }]), /really in Berlin/);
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

test('the record of a city describes a whole city and a small area', () => {
  const place = { state: 'DE-HE', lat: 50.105, lon: 8.76, start: { lat: 50.08686, lon: 8.77182 } };
  const offenbach = { ...place, id: 'offenbach', name: 'Offenbach am Main', relation: 1, plates: ['OF'] };
  const map = buildMapOf(offenbach, packDir('offenbach'));
  const whole = describeCity(offenbach, map);
  assert.deepEqual([whole.profile, whole.autobahn, whole.plates], ['exam', true, ['OF']]);
  const { city, places } = describePlaces(offenbach, map);
  assert.deepEqual([city.shortDe, city.de, city.state], ['Offenbach', 'Offenbach am Main', 6]);
  const [centre, start] = places;
  assert.equal(centre.lineDe, 'Ganze Stadt, Landstraßen und die A 3');
  assert.deepEqual([centre.testCentre, start.testCentre, start.start], [true, false, true]);
  const { x, z } = pointAt(map.geo, start.at);
  const spot = roamSpot(MAP, x, z);
  assert.equal(MAP.edges[spot.edgeId].kind, 'zone');
  assert.ok(spot.turnable);
  const middle = pointAt(map.geo, [place.lat, place.lon]);
  assert.ok(Math.hypot(x - middle.x, z - middle.z) < 300, 'near the middle of the city');
  const frankfurt = { ...place, id: 'frankfurt', name: 'Frankfurt' };
  const small = describeCity(frankfurt, buildMapOf(frankfurt, packDir('frankfurt')));
  assert.deepEqual([small.profile, small.autobahn, small.en], ['district', false, 'Frankfurt']);
});
