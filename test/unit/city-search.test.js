import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GERMAN_TOWNS, TOWNS_SOURCE } from '../../js/data/german-towns.js';
import { GERMANY_OUTLINE } from '../../js/data/germany-outline.js';
import { PLACE_CITIES } from '../../js/data/places.js';
import { OTHER_NAMES, STATES } from '../../js/data/town-names.js';
import { citiesFor } from '../../js/ui/area-map.js';
import { findCities, inOrder, kmBetween, nearestCity, officialName, readTowns } from '../../js/ui/city-search.js';
import { dotsPath, labelSides, landPath, spreadOut } from '../../js/ui/germany-map.js';
import { cityListHtml, hitListHtml } from '../../js/ui/start-screen.js';
import { sheetRows, townName, townsOf } from '../../tools/build_germany.js';

const towns = readTowns(GERMAN_TOWNS);
const CITIES = citiesFor('roam');
const played = { Hanau: 'hanau' };
const nameOf = ({ city, town }) => (city ? '*' + city.de : officialName(town));
const find = (query, cities = CITIES) => findCities(query, { cities, towns, played }).map(nameOf);

const madeUp = [
  ['berlin', 'Berlin', 11, [52.52, 13.41]],
  ['dresden', 'Dresden', 14, [51.05, 13.74]],
  ['essen', 'Essen', 5, [51.46, 7.01]],
  ['frankfurt', 'Frankfurt am Main', 6, [50.11, 8.68]],
  ['hamburg', 'Hamburg', 2, [53.55, 10]],
  ['koeln', 'Köln', 5, [50.94, 6.96]],
  ['leipzig', 'Leipzig', 14, [51.34, 12.38]],
  ['muenchen', 'München', 9, [48.14, 11.58]],
  ['nuernberg', 'Nürnberg', 9, [49.45, 11.08]],
  ['offenbach', 'Offenbach am Main', 6, [50.11, 8.76]],
  ['paderborn', 'Paderborn', 5, [51.72, 8.75]],
  ['ueberlingen', 'Überlingen', 8, [47.77, 9.16]],
].map(([id, name, state, at]) => ({
  id,
  de: name,
  en: name,
  shortDe: name.replace(' am Main', ''),
  shortEn: name.replace(' am Main', ''),
  state,
  at,
}));

test('the list holds all German towns once per state, with a place inside Germany', () => {
  assert.ok(towns.length > 2000, towns.length + ' towns');
  assert.equal(new Set(towns.map((town) => town.name + town.state)).size, towns.length);
  assert.equal(new Set(towns.map(officialName)).size, towns.length, 'every request names exactly one town');
  for (const { name, state, at } of towns) {
    assert.ok(STATES[state], name);
    assert.ok(at[0] > 47.2 && at[0] < 55.1 && at[1] > 5.8 && at[1] < 15.1, name + ' ' + at);
    assert.doesNotMatch(name, /,|\s\s|^\s|\s$/, name);
  }
  for (const name of ['Berlin', 'Hamburg', 'Bremen', 'Kempten (Allgäu)', 'Halle (Saale)', 'Arnis'])
    assert.ok(
      towns.some((town) => town.name === name),
      name,
    );
});

test('the source of the towns is named in the game and in the credits', () => {
  assert.match(TOWNS_SOURCE, /© Statistisches Bundesamt \(Destatis\), 20\d\d/);
  const [credit] = TOWNS_SOURCE.split(' · ');
  assert.ok(readFileSync(new URL('../../drive.html', import.meta.url), 'utf8').includes(credit));
  assert.ok(readFileSync(new URL('../../docs/CREDITS.md', import.meta.url), 'utf8').includes(credit));
});

test('every city of the game is in the register under the same name and state', () => {
  for (const { de, state } of PLACE_CITIES) assert.equal(towns.find((town) => town.name === de)?.state, state, de);
});

test('the search finds umlauts in every spelling', () => {
  for (const query of ['Köln', 'Koln', 'Koeln', 'KÖLN', ' köln ', 'Köln']) assert.equal(find(query)[0], 'Köln', query);
  for (const query of ['Weißwasser', 'Weisswasser']) assert.equal(find(query)[0], 'Weißwasser/O.L.', query);
  assert.equal(find('Muehldorf am Inn')[0], 'Mühldorf a.Inn');
  assert.equal(find('Budysin')[0], 'Bautzen / Budyšin');
});

test('the search finds towns under their foreign names', () => {
  for (const [query, name] of [
    ['Munich', 'München'],
    ['Muni', 'München'],
    ['Cologne', 'Köln'],
    ['Nuremberg', 'Nürnberg'],
    ['Aix la Chapelle', 'Aachen'],
    ['Monachium', 'München'],
    ['Francoforte', '*Frankfurt am Main'],
  ])
    assert.equal(find(query)[0], name, query);
  for (const name of Object.keys(OTHER_NAMES))
    assert.equal(towns.filter((town) => town.name === name).length, 1, name + ' is no official name');
});

test('short words, titles and abbreviations do not matter', () => {
  assert.equal(find('Neustadt an der Donau')[0], 'Neustadt a.d.Donau');
  assert.equal(find('Weiden in der Oberpfalz')[0], 'Weiden i.d.OPf.');
  assert.equal(find('Lutherstadt Wittenberg')[0], 'Wittenberg');
  assert.equal(find('Sankt Ingbert')[0], 'St. Ingbert');
  assert.equal(find('Castrop Rauxel')[0], 'Castrop-Rauxel');
});

test('towns that exist twice are told apart by their state', () => {
  assert.deepEqual(find('Lichtenau').slice(0, 2), ['Lichtenau, Nordrhein-Westfalen', 'Lichtenau, Baden-Württemberg']);
  assert.deepEqual(find('Halle').slice(0, 2), ['Halle (Saale)', 'Halle (Westf.)'], 'the register names them apart');
  const html = hitListHtml(findCities('Lichtenau', { cities: CITIES, towns }));
  assert.match(html, /Lichtenau, Bavaria|Lichtenau, Baden-Württemberg/);
});

test('towns of the game are found as places to drive, never as missing towns', () => {
  assert.deepEqual(find('Frankfurt'), ['*Frankfurt am Main', 'Frankfurt (Oder)']);
  assert.deepEqual(find('Frankfurt (Oder)'), ['Frankfurt (Oder)']);
  for (const { de } of CITIES) assert.ok(!find(de).includes(de), de);
  const [hanau] = findCities('Hanau', { cities: CITIES, towns, played });
  assert.equal(hanau.more, 'hanau');
  const html = hitListHtml([hanau]);
  assert.ok(html.includes('data-start="more:hanau"') && !html.includes('Noch nicht'));
});

test('nothing found says that only German cities are added, and never offers the typed text', () => {
  for (const query of ['Wien', 'xyz', '<p>x', '💡', 'Берлин']) {
    assert.deepEqual(find(query), [], query);
    assert.match(hitListHtml([]), /Wir ergänzen nur Städte in Deutschland\..*We only add cities in Germany\./);
  }
});

test('the best match comes first: the same name, then the start of the name, then the larger town', () => {
  assert.deepEqual(find('Ham').slice(0, 3), ['Hamburg', 'Hamm', 'Hameln']);
  assert.equal(find('Hamm')[0], 'Hamm');
  assert.equal(find('Offen')[0], '*Offenbach am Main', 'a city to drive in before one of the same fit');
});

test('the last city comes first and the others follow by name, with 2, 12 or 50 cities', () => {
  const ids = (list) => list.map(({ id }) => id);
  assert.deepEqual(ids(inOrder(CITIES, 'frankfurt')), ['frankfurt', 'bamberg', 'offenbach', 'paderborn']);
  assert.deepEqual(ids(inOrder(madeUp, 'offenbach')).slice(0, 3), ['offenbach', 'berlin', 'dresden']);
  assert.deepEqual(ids(inOrder(madeUp, '')).slice(-2), ['paderborn', 'ueberlingen'], 'Ü is sorted as U');
  const many = towns.slice(0, 50).map(({ name }) => ({ ...madeUp[0], id: name, de: name }));
  const html = cityListHtml(many, 'Bonn');
  assert.equal(html.match(/data-start="city:/g).length, 50);
  assert.ok(html.indexOf('city:Bonn') < html.indexOf('city:Aachen'));
});

test('the nearest city is measured on the map, not in degrees', () => {
  const near = (name, cities) => nearestCity(towns.find((town) => town.name === name).at, cities).id;
  assert.equal(near('Hamburg', CITIES), 'paderborn');
  assert.equal(near('Mainz', CITIES), 'frankfurt');
  assert.equal(near('Bonn', madeUp), 'koeln');
  assert.equal(near('Bremen', madeUp), 'hamburg');
  assert.ok(Math.abs(kmBetween([52.52, 13.41], [48.14, 11.58]) - 504) < 8);
});

test('the outline of Germany is drawn from its largest piece to its islands', () => {
  assert.ok(GERMANY_OUTLINE.length > 5 && GERMANY_OUTLINE[0].length > 300);
  assert.equal(landPath(GERMANY_OUTLINE).match(/M/g).length, GERMANY_OUTLINE.length);
  assert.equal(dotsPath(towns.slice(0, 3)).match(/h0/g).length, 3);
  const [lats, lons] = [0, 1].map((i) => GERMANY_OUTLINE.flat().map((point) => point[i]));
  for (const { name, at } of towns)
    assert.ok(
      at[0] >= Math.min(...lats) &&
        at[0] <= Math.max(...lats) &&
        at[1] >= Math.min(...lons) &&
        at[1] <= Math.max(...lons),
      name,
    );
});

test('lights of neighbouring cities stay apart, and their names never cover each other', () => {
  const pins = [
    { id: 'a', name: 'Frankfurt', x: 200, y: 300 },
    { id: 'b', name: 'Offenbach', x: 204, y: 301, chosen: true },
    { id: 'c', name: 'Darmstadt', x: 203, y: 308 },
    { id: 'd', name: 'Same place', x: 203, y: 308 },
  ];
  const apart = spreadOut(pins);
  for (const [i, a] of apart.entries())
    for (const b of apart.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 24, a.id + b.id);
  const sides = labelSides(apart, 390);
  assert.ok(sides.get('b'), 'the chosen city always has its name');
  const boxes = apart
    .filter(({ id }) => sides.get(id))
    .map((pin) => {
      const [near, far] = [16, 16 + pin.name.length * 8.4].map((way) => pin.x + sides.get(pin.id) * way);
      return { left: Math.min(near, far), right: Math.max(near, far), y: pin.y };
    });
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      assert.ok(a.right <= b.left || b.right <= a.left || Math.abs(a.y - b.y) >= 20, JSON.stringify([a, b]));
});

test('the tool takes towns from the register and leaves villages out', () => {
  const cell = (column, text) => `<c r="${column}7" t="s"><v>${text}</v></c>`;
  const strings = ['60', '63', 'Boizenburg/ Elbe, Stadt', '64', 'Averlak', '10,72', '53,37', '13', 'x &amp; y'];
  const row = (kind, name) =>
    `<row r="7">${cell('A', 0)}${cell('B', kind)}${cell('C', 7)}${cell('H', name)}<c r="J7"><v>10800</v></c>` +
    `${cell('O', 5)}${cell('P', 6)}</row>`;
  const rows = sheetRows(row(1, 2) + row(3, 4), strings);
  assert.deepEqual(townsOf(rows), [{ name: 'Boizenburg/Elbe', state: 13, at: [53.37, 10.72], people: 10800 }]);
  assert.equal(townName('Lübben (Spreewald) / Lubin (Błota), Stadt'), 'Lübben (Spreewald) / Lubin (Błota)');
});
