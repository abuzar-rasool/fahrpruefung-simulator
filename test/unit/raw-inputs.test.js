import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { runSteps } from '../../tools/add_city.js';
import { buildList, collect, differences } from '../../tools/city_builds.js';
import { CACHE, extractFile } from '../../tools/city_sources.js';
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
  assert.deepEqual(buildList('bamberg, berlin bamberg', ['bamberg', 'berlin']), [
    { city: 'bamberg', copy: 1 },
    { city: 'berlin', copy: 1 },
    { city: 'bamberg', copy: 2 },
  ]);
  assert.throws(() => buildList('atlantis', ['bamberg']), /No record.*atlantis/);
  assert.throws(() => buildList(' ', ['bamberg']), /an empty list/);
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
