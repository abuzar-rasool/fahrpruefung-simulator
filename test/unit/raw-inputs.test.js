import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { readOnline } from '../../tools/add_city.js';
import { cached, emptySources } from '../../tools/build_street_facts.js';
import {
  assemble,
  checkCity,
  modulesOf,
  packSteps,
  runSteps,
  runTool,
  stepsNamed,
  whyAgain,
} from '../../tools/city_steps.js';
import {
  bringRaw,
  buildList,
  collect,
  differences,
  fitsBeside,
  keepRaw,
  resultText,
  runNamed,
  stoppedResult,
  serversOf,
} from '../../tools/city_builds.js';
import { bringBack, copyRaw, newFiles, oldCaches } from '../../tools/city_online.js';
import { parseAccidents } from '../../tools/city_accidents.js';
import { CACHE, ROOT, cityRecord, cityRecords, extractFile } from '../../tools/city_sources.js';
import {
  changedFiles,
  changedInputs,
  inputName,
  isSame,
  listInputs,
  rawEntries,
  rawFile,
  watchReads,
} from '../../tools/raw_inputs.js';

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-raw-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const DAY = Date.UTC(2026, 11, 24) / 1000;
const put = (dir, name, data) => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  fs.utimesSync(file, DAY, DAY);
  return file;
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
  const first = listInputs(await rawEntries(here, { home: one }));
  assert.deepEqual(first, listInputs(await rawEntries(there, { home: two })));
  assert.deepEqual(Object.keys(first), ['glowlane/houses']);
  const { files, bytes, loaded } = first['glowlane/houses'];
  assert.deepEqual([files, bytes, loaded], [2, 2, ['2026-12-24']]);
});

test('a changed, new or missing group of raw files is named', async (t) => {
  const dir = folder(t);
  const entriesOf = (files) =>
    rawEntries(
      Object.entries(files).map(([name, text]) => put(dir, name, text)),
      { cache: dir },
    );
  const known = await entriesOf({ 'a/1': 'x', 'b/1': 'x', 'c/1': 'x' });
  const now = await entriesOf({ 'a/1': 'x', 'b/1': 'y', 'd/1': 'x' });
  assert.deepEqual(changedInputs(listInputs(known), listInputs(now)), ['b', 'c', 'd']);
  assert.deepEqual(
    changedFiles(known, now).map(({ name }) => name),
    ['b/1'],
  );
});

test('only downloaded files count as raw data, not the finished builds beside them', () => {
  const watch = watchReads();
  try {
    for (const name of ['build/x/graph.json', 'loaded.json'])
      assert.throws(() => fs.readFileSync(path.join(CACHE, 'raw-inputs-test', name)));
    assert.deepEqual(watch.take().raw, []);
  } finally {
    watch.stop();
  }
  assert.equal(inputName(path.join(CACHE, 'dop20', 'a.png')), 'dop20/a.png');
  assert.equal(inputName(import.meta.filename), null);
});

const quiet = (steps, work, more = {}) => runSteps(steps, { record: { id: 'x' }, work, log: () => {}, ...more });

test('only the steps run again whose raw data or files really changed', async (t) => {
  const work = folder(t);
  const raw = path.join(CACHE, `raw-inputs-test-${process.pid}.json`);
  fs.mkdirSync(CACHE, { recursive: true });
  t.after(() => fs.rmSync(raw, { force: true }));
  fs.writeFileSync(raw, 'one');
  const ran = [];
  const write = (dir, name, text) => fs.writeFileSync(path.join(dir, name), text);
  const read = (file) => fs.readFileSync(file, 'utf8');
  const steps = [
    {
      name: 'map',
      run({ dir }) {
        ran.push('map');
        write(dir, 'graph.json', 'streets');
        write(dir, 't_0_0.bin', read(raw));
      },
    },
    {
      name: 'kerbs',
      needs: ['map'],
      reads: /^graph\.json$/,
      run({ dir }) {
        ran.push('kerbs ' + fs.readdirSync(dir));
        write(dir, 'fits.json', read(path.join(dir, 'graph.json')));
      },
    },
    {
      name: 'ground',
      needs: ['map'],
      reads: /^t_/,
      run({ dir }) {
        ran.push('ground');
        write(dir, 't_0_0.bin', read(path.join(dir, 't_0_0.bin')) + ' green');
      },
    },
  ];
  await quiet(steps, work);
  assert.deepEqual(ran.splice(0), ['map', 'kerbs graph.json', 'ground'], 'a step sees only the files it names');
  const city = path.join(work, 'x');
  assemble({ id: 'x', state: 'DE-HE' }, work, city);
  assert.deepEqual(fs.readdirSync(city).sort(), ['fits.json', 'graph.json', 't_0_0.bin']);
  assert.equal(read(path.join(city, 't_0_0.bin')), 'one green');

  await quiet(steps, work);
  assert.deepEqual(ran.splice(0), []);
  fs.utimesSync(raw, DAY, DAY);
  await quiet(steps, work);
  assert.deepEqual(ran.splice(0), [], 'the same data loaded again changes nothing');
  fs.writeFileSync(raw, 'two');
  await quiet(steps, work);
  assert.deepEqual(ran.splice(0), ['map', 'ground'], 'the streets are the same, so the kerbs stay');
  fs.rmSync(raw);
  assert.deepEqual(await quiet(steps, work), [], 'finished steps do not need their raw data again');
  await quiet(steps.slice(1), work, { fresh: true });
  assert.equal(ran.length, 2);
});

test('a step that fails is not done, and the finished steps stay', async (t) => {
  const work = folder(t);
  const broken = { name: 'facts', needs: ['map'], run: () => Promise.reject(new Error('server down')) };
  const map = { name: 'map', run: ({ dir }) => fs.writeFileSync(path.join(dir, 'graph.json'), '{}') };
  await assert.rejects(quiet([map, broken], work), /server down/);
  const ctx = { record: { id: 'x' }, work };
  assert.equal(await whyAgain(map, ctx), null);
  assert.equal(await whyAgain(broken, ctx), 'new');
});

test('a change of one tool starts only the steps that use it', () => {
  const users = (name) =>
    packSteps(cityRecord('bamberg'))
      .filter(({ code, leaveOut }) => modulesOf(code, leaveOut).includes(path.join(ROOT, name)))
      .map((step) => step.name);
  assert.deepEqual(users('tools/build_ground_cover.js'), ['ground']);
  assert.deepEqual(users('tools/city_bays.js'), ['bays']);
  assert.deepEqual(users('tools/city_check.js'), []);
  assert.deepEqual(users('tools/city_result.js'), []);
  assert.deepEqual(users('js/sim/examiner.js'), []);
  assert.deepEqual(users('js/core/kerbs.js').includes('kerbs'), true);
  const [check] = stepsNamed(['check'], cityRecord('bamberg'));
  assert.ok(modulesOf(check.code, check.leaveOut).includes(path.join(ROOT, 'js/sim/examiner.js')));
});

test('raw data move to another machine and back without a new download', async (t) => {
  const [here, parcel, there] = [folder(t), folder(t), folder(t)];
  const file = path.join(CACHE, `raw-inputs-test-move-${process.pid}`, 'houses.gml');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  put(path.dirname(file), 'houses.gml', 'houses');
  assert.equal(keepRaw([file], parcel), 6);
  const folders = { cache: there, home: here };
  assert.equal(bringRaw(parcel, folders), 1);
  const [entry] = await rawEntries([file]);
  assert.equal(fs.readFileSync(rawFile(entry.name, folders), 'utf8'), 'houses');
  assert.ok(await isSame(entry, folders));
  fs.rmSync(rawFile(entry.name, folders));
  put(there, entry.name, 'other');
  assert.equal(await isSame(entry, folders), false);
});

test('raw data leave room in the cache for the normal tests', () => {
  const caches = [
    { key: 'city-data-berlin-map-1-1', size_in_bytes: 3e9 },
    { key: 'node-cache-Linux', size_in_bytes: 6e9 },
  ];
  assert.equal(fitsBeside(1.9e9, caches), true);
  assert.equal(fitsBeside(2.1e9, caches), false);
});

test('only older entries of the same city, part and branch are removed from the cache', () => {
  const entry = (id, key, ref = 'refs/heads/wip/a') => ({ id, key, ref, created_at: `2026-12-25T0${id}` });
  const caches = [
    entry(1, 'city-step-frankfurt-map-100-1'),
    entry(2, 'city-step-frankfurt-map-101-1'),
    entry(3, 'city-step-frankfurt-kalbach-map-90-1'),
    entry(4, 'city-data-frankfurt-map-100-1'),
    entry(5, 'city-step-frankfurt-map-102-1', 'refs/heads/wip/b'),
    entry(6, 'city-raw-berlin-51604038551'),
    entry(7, 'node-cache-Linux-x64'),
  ];
  assert.deepEqual(
    oldCaches(caches, 'refs/heads/wip/a').map(({ id }) => id),
    [1],
  );
});

test('the short result says if the city is ready, what was made and what changed', () => {
  const reports = [
    { name: 'map', why: null },
    { name: 'ground', why: 'its tool changed', seconds: 99 },
  ];
  const found = { id: 'bamberg', ready: true, faults: [], has: { trees: 5 }, build: 'anywhere', notes: ['few trees'] };
  assert.deepEqual(resultText(found, reports, ['2026-12-25'], []), [
    'bamberg: ready',
    'On the map: trees 5',
    'Build: anywhere',
    '  note     few trees',
    'Made now: ground (its tool changed, 99 s)',
    'Not changed: map',
    'Raw data loaded: 2026-12-25',
    'No raw data changed since the build before.',
  ]);
  const looks = [{ what: 'A guess', todo: 'Ask', places: [] }];
  const text = resultText({ ...found, looks, notes: ['A guess. Ask', 'few trees'] }, reports, [], []).join('\n');
  assert.equal(text.split('A guess').length, 2, 'a point to look at is not said again as a note');
  const faults = [{ what: 'a trap', todo: 'open it', places: [] }];
  const bad = resultText({ ...found, ready: false, faults }, reports, [], ['a.pbf']);
  assert.deepEqual(
    [...bad.slice(0, 3), bad.at(-1)],
    ['bamberg: not ready, 1 fault', '1. a trap', '   What to do: open it', 'Raw data that changed: a.pbf'],
  );
});

test('a city is found by its id or its German or English name, twice if wanted, and an unknown one stops the run', () => {
  const known = [
    { id: 'bamberg', name: 'Bamberg' },
    { id: 'muenchen', name: 'München', nameEn: 'Munich', cities: [{}] },
  ];
  const builds = buildList('bamberg, Munich bamberg', known);
  assert.deepEqual(
    builds.map(({ city, copy, joined }) => [city, copy, joined]),
    [
      ['bamberg', 1, false],
      ['muenchen', 1, true],
      ['bamberg', 2, false],
    ],
  );
  assert.equal(new Set(builds.flatMap(({ lanes }) => JSON.parse(lanes))).size, 4, 'never more than four machines');
  const [small, large, second] = builds.map(({ lanes }) => JSON.parse(lanes));
  assert.ok(![...small, ...second].includes(large[0]), 'a small city does not wait for the map of a large one');
  assert.notEqual(small[0], second[0]);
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

test('a second download says how many files are different', (t) => {
  const [before, now] = [folder(t), folder(t)];
  assert.equal(newFiles(before, now), null);
  put(before, 'checksums.txt', 'aa  graph.json\nbb  t_0_0.bin\n');
  put(now, 'checksums.txt', 'aa  graph.json\ncc  t_0_0.bin\n');
  assert.deepEqual(newFiles(before, now), { all: 2, other: 1 });
});

test('only a complete and ready download from GitHub can be published', (t) => {
  const dir = folder(t);
  put(path.join(dir, 'build'), 'graph.json', 'streets');
  collect(path.join(dir, 'build'), dir);
  put(dir, 'inputs.json', '{"files":{}}');
  put(dir, 'check.json', '{"problems":[]}');
  assert.deepEqual(readOnline(dir), { dir: path.join(dir, 'city'), inputs: { files: {} } });
  put(dir, 'check.json', '{"problems":["a trap"]}');
  assert.throws(() => readOnline(dir), /not ready: a trap/);
  put(path.join(dir, 'city'), 'graph.json', 'half');
  assert.throws(() => readOnline(dir), /not complete: graph\.json/);
});

test('a web page or an error in place of the raw data is asked for again and never kept', async (t) => {
  const file = path.join(folder(t), 'counts.csv');
  const answers = ['<!DOCTYPE html>\n<html>Wartung</html>', '{"remark": "runtime error"}', 'DZ_Nr;DTV_Kfz_W_Q\n1;2'];
  const asked = [];
  const answer = async () => {
    asked.push(answers[asked.length]);
    return new Response(asked.at(-1));
  };
  assert.equal(await cached(file, false, answer, 6, 0), file);
  assert.equal(asked.length, 3);
  assert.equal(fs.readFileSync(file, 'utf8'), answers[2]);
  fs.rmSync(file);
  await assert.rejects(
    cached(file, false, async () => new Response(answers[0]), 2, 0),
    /No answer/,
  );
  assert.equal(fs.existsSync(file), false);
});

test('the time of an answer is not kept, so that the same borders have the same checksum', async (t) => {
  const file = path.join(folder(t), 'borders.json');
  const body = '{"numberReturned":1,"timeStamp":"2026-12-24T10:42:51.486Z","name":"Würzburg"}';
  await cached(file, false, async () => new Response(body), 1, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"numberReturned":1,"name":"Würzburg"}');
});

test('the dated copy takes a raw file from another worktree when its content is the one that GitHub used', async (t) => {
  const dir = folder(t);
  const [here, there, home, to] = ['here', 'there', 'home', 'copy'].map((name) => path.join(dir, name));
  put(here, 'photos/a.png', 'a newer picture');
  put(there, 'photos/a.png', 'picture');
  put(there, 'photos/b.png', 'other');
  const files = ['a', 'b', 'c'].map((name) => ({
    name: `photos/${name}.png`,
    sha256: createHash('sha256').update('picture').digest('hex'),
  }));
  assert.deepEqual(await copyRaw(files, to, [here, there], home), {
    kept: 1,
    missing: ['photos/c.png'],
    other: ['photos/b.png'],
  });
  assert.equal(fs.readFileSync(path.join(to, 'photos/a.png'), 'utf8'), 'picture');
});

test('a build that stopped says which step stopped and why, and keeps the steps before it', async (t) => {
  const work = folder(t);
  const record = { id: 'bamberg' };
  const steps = [
    { name: 'map', run: ({ dir }) => put(dir, 'graph.json', 'streets') },
    {
      name: 'facts',
      needs: ['map'],
      run: () => {
        throw new Error('These sources gave nothing: traffic counts 2025 (BASt)');
      },
    },
    { name: 'kerbs', needs: ['map', 'facts'], run: () => {} },
  ];
  await assert.rejects(runNamed(steps.slice(0, 2), { record, work, log: () => {} }), /gave nothing/);
  const { ready, faults } = stoppedResult(record, work, steps);
  assert.equal(ready, false);
  assert.deepEqual(
    faults.map(({ what }) => what),
    ['The step facts stopped: These sources gave nothing: traffic counts 2025 (BASt)'],
  );
  assert.equal(stoppedResult(record, work, steps.slice(0, 1)), null);
  const [without] = stoppedResult(record, work, [steps[0], steps[2]]).faults;
  assert.equal(without.what, 'These steps gave no files: kerbs');
});

test('a source that gives nothing is named, each year of the traffic counts on its own', () => {
  const table = 'DZ_Nr;Land_Code;DTV_Kfz_W_Q;Koor_WGS84_N;Koor_WGS84_E\n1;BY;5000;49,9;10,9';
  const sources = {
    accidents: [{}],
    elements: [{}],
    oneways: [{}],
    timetable: { stops: { a: {} } },
    counts: null,
    stationTables: [table, table],
    land: 'BY',
  };
  assert.deepEqual(emptySources(sources), []);
  assert.deepEqual(emptySources({ ...sources, stationTables: [table, '<html>'], accidents: [] }), [
    'accidents (Unfallatlas)',
    'traffic counts 2025 (BASt)',
  ]);
  assert.deepEqual(emptySources({ ...sources, oneways: [], counts: { features: [] } }), [
    'one-way streets (OpenStreetMap)',
    'traffic counts of the city',
  ]);
});

test('a tool that stops gives its own reason and not only the command', (t) => {
  const dir = folder(t);
  put(dir, 'good.mjs', '');
  put(dir, 'bad.mjs', "import assert from 'node:assert';\nassert.equal(1, 2, '8,7 worker roads');");
  t.mock.method(process.stderr, 'write', () => true);
  runTool(path.join(dir, 'good.mjs'));
  assert.throws(() => runTool(path.join(dir, 'bad.mjs')), /^Error: bad\.mjs: AssertionError.*: 8,7 worker roads$/);
});

test('the dated copy takes a file that differs only in the time of the answer, and stores it without the time', async (t) => {
  const dir = folder(t);
  const [cache, home, to] = ['cache', 'home', 'copy'].map((name) => path.join(dir, name));
  put(cache, 'borders.json', '{"count":1,"timeStamp":"2026-12-24T10:42:51.486Z","name":"Ulm"}');
  const body = '{"count":1,"name":"Ulm"}';
  const files = [{ name: 'borders.json', sha256: createHash('sha256').update(body).digest('hex') }];
  assert.deepEqual(await copyRaw(files, to, [cache], home), { kept: 1, missing: [], other: [] });
  assert.equal(fs.readFileSync(path.join(to, 'borders.json'), 'utf8'), body);
});

test('the check of a joined map gets its cells beside the city files, and they are back afterwards', (t) => {
  const dir = path.join(folder(t), 'ulm');
  put(dir, 'graph.json', '{}');
  put(dir, 'cells/world.json', '{}');
  const seen = [];
  const result = (id, { dir: from, cells }) => {
    seen.push(...fs.readdirSync(from), ...fs.readdirSync(cells));
    return { id, faults: [], notes: [] };
  };
  checkCity({ dir, record: { id: 'ulm', cities: [{}] } }, result);
  assert.deepEqual(seen, ['graph.json', 'world.json']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['cells', 'check.json', 'graph.json']);
});

test('a failed download is not called a build without a city', (t) => {
  t.mock.method(console, 'log', () => {});
  const run = `raw-inputs-test-${process.pid}`;
  const gh = (names) => (args) => {
    if (args[0] === 'api') return JSON.stringify({ artifacts: names.map((name) => ({ name })) });
    throw new Error('not logged in');
  };
  assert.throws(() => bringBack(gh(['city-ulm-1']), 'a/b', run), /download failed.*city:bring -- raw-inputs-test/);
  assert.doesNotThrow(() => bringBack(gh(['part-ulm-1-map']), 'a/b', run));
});
