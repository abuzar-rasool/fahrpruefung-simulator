import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { runSteps } from '../../tools/add_city.js';
import { buildList, collect, differences, serversOf } from '../../tools/city_builds.js';
import { parseAccidents } from '../../tools/city_accidents.js';
import { CACHE, cityRecords, extractFile } from '../../tools/city_sources.js';
import { changedInputs, inputName, listInputs, watchReads } from '../../tools/raw_inputs.js';

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-raw-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const put = (dir, name, data) => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return [file, 0, Date.UTC(2026, 11, 24)];
};

test('the accidents of all years in one file read like the files of the statistical offices', () => {
  const fields =
    'UJAHR UKATEGORIE UTYP1 UART USTUNDE UWOCHENTAG UMONAT ULICHTVERH IstKrad IstGkfz IstRad IstPKW IstFuss'.split(' ');
  const values = [2024, 2, 3, 5, 17, 4, 11, 2, 0, 0, 1, 1, 0, 1];
  const office = [
    [...fields, 'IstStrassenzustand', 'XGCSWGS84', 'YGCSWGS84'].join(';'),
    [...values, '10,891234567000088', '49,902345678900012'].join(';'),
  ].join('\r\n');
  const copy = [
    [...fields, 'STRZUSTAND', 'LON', 'LAT'].join(','),
    [...values, '10.891234567', '49.902345678'].join(','),
  ].join('\n');
  const box = { s: 49, n: 50, w: 10, e: 11 };
  const [accident] = parseAccidents(office, box);
  assert.equal(accident.lat, 49.902345678);
  assert.ok(accident.severe && accident.dark && accident.wet && accident.bike);
  assert.deepEqual(parseAccidents(copy, box), [accident]);
});

test('every city names the servers of its raw data', () => {
  const servers = serversOf(cityRecords());
  for (const name of ['gdi.berlin.de', 'download1.bayernwolke.de', 'www.bast.de', 'data.mfdz.de'])
    assert.ok(servers.includes('https://' + name), name);
});

test('the list of raw files is the same on every computer, packed or not, and in any order', async (t) => {
  const [one, two] = [folder(t), folder(t)];
  const here = [put(one, 'glowlane/houses/a.gml', 'A'), put(one, 'glowlane/houses/b.gml', 'B')];
  const there = [put(two, 'glowlane/houses/b.gml', 'B'), put(two, 'glowlane/houses/a.gml.gz', zlib.gzipSync('A'))];
  const first = await listInputs(here, { home: one });
  assert.deepEqual(first, await listInputs(there, { home: two }));
  assert.deepEqual(Object.keys(first), ['glowlane/houses']);
  const { files, bytes, loaded } = first['glowlane/houses'];
  assert.deepEqual([files, bytes, loaded], [2, 2, ['2026-12-24']]);
});

test('a changed, new or missing group of raw files is named', async (t) => {
  const dir = folder(t);
  const listOf = (files) =>
    listInputs(
      Object.entries(files).map(([name, text]) => put(dir, name, text)),
      { home: dir },
    );
  const known = await listOf({ 'a/1': 'x', 'b/1': 'x', 'c/1': 'x' });
  assert.deepEqual(changedInputs(known, await listOf({ 'a/1': 'x', 'b/1': 'y', 'd/1': 'x' })), ['b', 'c', 'd']);
});

test('only downloaded files count as raw data, not the finished builds beside them', () => {
  const watch = watchReads();
  try {
    for (const name of ['build/x/graph.json', 'loaded.json'])
      assert.throws(() => fs.readFileSync(path.join(CACHE, 'raw-inputs-test', name)));
    assert.deepEqual(watch.take(), []);
  } finally {
    watch.stop();
  }
  assert.equal(inputName(path.join(CACHE, 'dop20', 'a.png')), 'dop20/a.png');
  assert.equal(inputName(import.meta.filename), null);
});

test('a step runs again, with all steps after it, when a raw file it read has changed', async (t) => {
  const work = folder(t);
  const raw = path.join(CACHE, `raw-inputs-test-${process.pid}.json`);
  fs.mkdirSync(CACHE, { recursive: true });
  t.after(() => fs.rmSync(raw, { force: true }));
  fs.writeFileSync(raw, 'one');
  const ran = [];
  const steps = [
    ['map', () => ran.push('map')],
    ['ground', () => ran.push('ground ' + fs.readFileSync(raw, 'utf8'))],
    ['fronts', () => ran.push('fronts')],
  ];
  const inputs = await runSteps(work, 'a', steps, () => {});
  assert.deepEqual(
    inputs.map(([file]) => file),
    [raw],
  );
  assert.deepEqual(await runSteps(work, 'a', steps, () => {}), inputs);
  fs.writeFileSync(raw, 'changed');
  await runSteps(work, 'a', steps, () => {});
  assert.deepEqual(ran, ['map', 'ground one', 'fronts', 'ground changed', 'fronts']);
});

test('the same city can be built twice, an unknown one stops the run', () => {
  const known = [{ id: 'bamberg' }, { id: 'berlin', cities: [{}] }];
  assert.deepEqual(buildList('bamberg, berlin bamberg', known), [
    { city: 'bamberg', copy: 1, cells: false },
    { city: 'berlin', copy: 1, cells: true },
    { city: 'bamberg', copy: 2, cells: false },
  ]);
  assert.throws(() => buildList('atlantis', known), /No record.*atlantis/);
  assert.throws(() => buildList(' ', known), /an empty list/);
});

test('two builds are compared file by file, and only the finished city is offered', (t) => {
  const dir = folder(t);
  const resultOf = (name, files) => {
    for (const [file, text] of Object.entries(files)) put(path.join(dir, name, 'build'), file, text);
    collect(path.join(dir, name, 'build'), path.join(dir, name));
    return path.join(dir, name);
  };
  const one = resultOf('one', { 'graph.json': 'a', 't_0_0.bin': 'b', 'raw.zip': 'secret' });
  const two = resultOf('two', { 'graph.json': 'a', 't_0_0.bin': 'c', 'validation.json': 'x' });
  assert.deepEqual(fs.readdirSync(path.join(one, 'city')).sort(), ['graph.json', 't_0_0.bin']);
  assert.deepEqual(differences(one, two), { all: 2, files: ['t_0_0.bin'], inputs: [] });
  assert.deepEqual(differences(one, one).files, []);
});

test('a street map of a fixed day has a file of its own', () => {
  const extract = 'europe/germany/berlin';
  assert.equal(path.basename(extractFile({ extract })), 'berlin.osm.pbf');
  assert.equal(path.basename(extractFile({ extract, extractDate: '261201' })), 'berlin-261201.osm.pbf');
});
