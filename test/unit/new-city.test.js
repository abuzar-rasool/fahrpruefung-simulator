import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { KINDS } from '../../tools/city_junctions.js';
import { motorwayChoices } from '../../tools/city_region.js';
import { chooseCity, plateLetters, rankOf, shortName, slug, smallestExtract } from '../../tools/new_city.js';
import {
  addToBoot,
  addToCities,
  addToCredits,
  addToForm,
  addToJunctions,
  addToPlaces,
  addToReadme,
  linesOf,
  setJunctions,
} from '../../tools/register_city.js';

const read = (...names) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', ...names), 'utf8');
const KEY = 'de:amtlicher_gemeindeschluessel';

test('the name of a city becomes an address and a short name', () => {
  assert.equal(slug('Mülheim an der Ruhr'), 'muelheim-an-der-ruhr');
  assert.equal(slug('Gießen'), 'giessen');
  assert.equal(shortName('Frankfurt am Main'), 'Frankfurt');
  assert.equal(shortName('Bad Homburg vor der Höhe'), 'Bad Homburg');
  assert.equal(shortName('Freiburg im Breisgau'), 'Freiburg');
  assert.equal(shortName('Bamberg'), 'Bamberg');
});

test('one boundary is taken, several are listed with their numbers', () => {
  const place = (id, key) => ({ type: 'relation', id, tags: { name: 'Neustadt', [KEY]: key } });
  assert.equal(chooseCity([place(7, '09461000')], 'Neustadt').id, 7);
  assert.throws(
    () => chooseCity([place(7, '09461000'), place(8, '06531016')], 'Neustadt'),
    /--relation=8 {2}Neustadt, DE-HE/,
  );
  assert.throws(() => chooseCity([], 'Neustadt'), /knows no city/);
});

test('the smallest download that holds the whole city is taken', () => {
  const area = (id, size) => ({
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [0, 0],
            [size, 0],
            [size, size],
            [0, size],
            [0, 0],
          ],
        ],
      ],
    },
    properties: { urls: { pbf: `https://download.geofabrik.de/europe/${id}-latest.osm.pbf` } },
  });
  const index = { features: [area('land', 50), area('part', 10), area('tiny', 3)] };
  assert.equal(
    smallestExtract(
      index,
      [2, 3, 4, 5].map((v) => [v, v]),
    ),
    'europe/part',
  );
  assert.throws(
    () =>
      smallestExtract(
        index,
        [2, 60].map((v) => [v, v]),
      ),
    /holds the whole city/,
  );
});

test('an office for driving licences comes before other offices of the test centres', () => {
  const names = ['DEKRA', 'TÜV Nord', 'Dr. Stüven', 'TÜV Süd – Bereich Fahrerlaubnis'];
  assert.deepEqual(names.sort((a, b) => rankOf(a) - rankOf(b)).slice(0, 2), [
    'TÜV Süd – Bereich Fahrerlaubnis',
    'TÜV Nord',
  ]);
});

test('the plates name the city first and then the nearest areas, each once', () => {
  const area = (id, name, license_plate_code, lat) => ({
    id,
    tags: { name, license_plate_code },
    center: { lat, lon: 10 },
  });
  const areas = [area(2, 'Süd', 'SO', 49.5), area(3, 'Land', 'BA', 50.01), area(4, 'Nord', 'NO;ALT', 50.2)];
  const own = { id: 1, tags: { name: 'Bamberg', [KEY]: '09461000' } };
  const state = { id: 9, tags: { name: 'Hamburg', [KEY]: '02000000' } };
  assert.equal(plateLetters(state, areas, { lat: 50, lon: 10 })[0], 'HH');
  assert.deepEqual(plateLetters(own, [...areas, area(1, 'Bamberg', 'BA', 50.4)], { lat: 50, lon: 10 }), [
    'BA',
    'NO',
    'ALT',
    'SO',
  ]);
});

test('the Autobahn of the mock test has exits near the start, in the order of driving', () => {
  const to = (lat, lon) => ({ x: lon * 1000, z: -lat * 1000 });
  const exit = (id, ref, lon) => ({ type: 'node', id, lat: 0, lon, tags: { highway: 'motorway_junction', ref } });
  const elements = [
    { type: 'way', id: 1, nodes: [1, 2, 3, 4], tags: { highway: 'motorway', ref: 'A 7' } },
    exit(1, '9', 0),
    exit(2, '10', 3),
    exit(3, '11', 6),
    exit(4, '12', 30),
    exit(5, '1', 1),
  ];
  const choices = motorwayChoices(elements, to, (x) => x < 20000, { x: 0, z: 0 });
  assert.deepEqual(choices[0], { ref: 'A 7', exits: ['9', '10', '11'] });
  assert.ok(choices.some(({ exits }) => exits.join() === '10,9'));
  assert.ok(choices.every(({ exits }) => !exits.includes('12') && !exits.includes('1')));
  assert.deepEqual(
    motorwayChoices([], to, () => true, { x: 0, z: 0 }),
    [],
  );
});

test('the line under the name says what the city has', () => {
  assert.equal(
    linesOf({ whole: true, land: true, tram: true, autobahn: 'A 73' }).lineDe,
    'Ganze Stadt, Landstraßen, Straßenbahnen und die A 73',
  );
  assert.equal(linesOf({ whole: true }).lineEn, 'Whole city');
});

test('a new city finds its place in every file that names the cities', async (t) => {
  const load = (text) => import('data:text/javascript,' + encodeURIComponent(text));
  const city = { id: 'neu-stadt', city: 'neu-stadt', pick: 'neu-stadt-city', de: 'Neu', en: 'Neu', plates: ['N'] };

  await t.test('the registry and the junctions', async () => {
    const { CITIES } = await load(addToCities(read('js', 'data', 'cities.js'), city));
    assert.deepEqual(CITIES.at(-1), city);
    const made = await load(addToJunctions(read('js', 'data', 'hotspots.js'), 'neu-stadt', [{ id: 'a' }]));
    assert.deepEqual(made.JUNCTIONS['neu-stadt'], [{ id: 'a' }]);
    assert.ok(made.PATTERN_HINTS.following);
  });

  await t.test('a later build replaces the junctions of its own city only', async () => {
    const old = read('js', 'data', 'hotspots.js');
    for (const id of Object.keys(JUNCTIONS)) {
      const made = await load(setJunctions(old, id, [{ id: 'a' }]));
      assert.deepEqual(made.JUNCTIONS, { ...JUNCTIONS, [id]: [{ id: 'a' }] });
    }
  });

  await t.test('the places to start', async () => {
    const first = { city: { id: 'neu-stadt', area: 'neu-stadt' }, places: [{ id: 'test-neu-stadt' }, { id: 'a' }] };
    const second = { city: { id: 'alt', area: 'alt' }, places: [{ id: 'b' }] };
    const text = addToPlaces(addToPlaces(read('js', 'data', 'places.js'), first), second);
    const { AREAS, PLACES, PLACE_CITIES } = await load(text);
    assert.deepEqual(
      AREAS.slice(-2).map(({ id }) => id),
      ['neu-stadt', 'alt'],
    );
    assert.deepEqual(PLACE_CITIES.at(-2), first.city);
    assert.deepEqual(
      PLACES.slice(-3).map(({ id }) => id),
      ['test-neu-stadt', 'a', 'b'],
    );
  });

  await t.test('the loading screen, the forms, the README and the credits', () => {
    const boot = addToBoot(read('public', 'boot.js'), 'neu-stadt', 'Neu');
    assert.match(boot.match(/const REAL = \{([^}]*)\}/)[1], /"neu-stadt": "Neu"/);
    for (const form of ['bug_report.yml', 'false_fault.yml'])
      assert.match(
        addToForm(read('.github', 'ISSUE_TEMPLATE', form), 'Neu'),
        /\n {8}- Neu – whole city\n {8}- Generated/,
      );
    assert.match(addToReadme(read('README.md'), 'Neu'), /^You drive in .*, \*\*Neu\*\* \(whole city\) and \*\*/m);
    assert.match(
      addToCredits(read('docs', 'CREDITS.md'), 'neu-stadt', 'Neu', ['LoD2 · A']),
      /towns\/neu-stadt\/v1.*LoD2 · A\.\n\n## Start/,
    );
  });
});

test('the lines of the practice junctions are short and each one is used once', () => {
  const lines = Object.values(KINDS).flatMap(({ lines: both }) => both);
  assert.equal(new Set(lines.map(([de]) => de)).size, lines.length);
  for (const line of lines.flat()) {
    assert.ok(line.length <= 72, line);
    assert.doesNotMatch(line, /\d|gefährlich|dangerous|Unfall|accident/i);
  }
  const used = Object.values(JUNCTIONS)
    .flat()
    .map(({ hint }) => hint);
  for (const hint of used) assert.ok(KINDS[hint], hint);
});
