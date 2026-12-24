import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { mapOf, tryWorlds, worldOf } from '../../js/core/place-maps.js';
import { SIM } from '../../js/core/state.js';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { AREAS, PLACES, PLACE_BY_ID } from '../../js/data/places.js';
import { drivesFreely, placeSpot, testStarts } from '../../js/sim/place-spots.js';
import { streamDrive } from '../../js/sim/world-drive.js';
import { CITY_LIST, citiesFor, onlyCity, placesIn, streetsOf } from '../../js/ui/area-map.js';
import { practiceJunctions, useFacts } from '../../js/ui/hotspots.js';
import { lastStop } from '../../js/ui/last-stop.js';
import { cityAndPart } from '../../js/ui/place-name.js';
import {
  currentPlace,
  pickedPlace,
  rememberPlace,
  startsElsewhere,
  townPending,
  wantedWorld,
} from '../../js/ui/seedui.js';
import { bakeWorld, cellText, streetMap } from '../../tools/split_world.js';
import { joinedCities } from '../helpers/world.js';

const ids = (list) => list.map(({ id }) => id);
const saved = { ...SIM.opt };
Object.defineProperty(globalThis, 'localStorage', { value: { setItem() {}, getItem: () => null }, configurable: true });

test.afterEach(() => {
  tryWorlds('');
  Object.assign(SIM.opt, saved);
  MAP.world = null;
});

async function settle(drive, at) {
  for (let i = 0; i < 5000; i++) {
    await Promise.resolve();
    drive.work(() => true);
    if (drive.error) throw drive.error;
    if (drive.ready(at)) return;
  }
  assert.fail('the map never arrived');
}

async function openJoined(from, graph = joinedCities(), facts = null) {
  const { world, records, overview } = bakeWorld(graph, { testCount: 1, facts });
  const files = new Map(world.keys.map((key) => [key, cellText(records, key)]));
  const drive = streamDrive(world, (key) => files.get(key), null, from);
  drive.jump();
  await settle(drive, drive.centre);
  return { drive, world, overview };
}

test('Frankfurt and Offenbach are one map, and Munich opens only in a trial address', () => {
  assert.deepEqual(ids(AREAS.filter(({ connected }) => connected)), ['rhein-main']);
  const munich = PLACE_BY_ID.muenchen;
  for (const search of ['', '?seed=3&world=rhein-main&place=rebstock']) {
    tryWorlds(search);
    for (const place of PLACES.filter(({ city }) => ['frankfurt', 'offenbach'].includes(city)))
      assert.equal(mapOf(place), 'rhein-main', place.id);
    assert.equal(mapOf(PLACE_BY_ID['tuev-paderborn']), 'paderborn');
    assert.equal(mapOf(PLACE_BY_ID['tuev-bamberg']), 'bamberg');
    assert.equal(worldOf(munich), '', search);
    assert.ok(!ids(citiesFor('roam')).includes('muenchen'), 'a city without a map is not offered');
  }
  for (const search of ['?worlds', '?world=muenchen&place=muenchen']) {
    tryWorlds(search);
    assert.equal(worldOf(munich), 'muenchen', search);
    assert.ok(ids(citiesFor('roam')).includes('muenchen'), search);
  }
  assert.ok(!ids(citiesFor('exam')).includes('muenchen'), 'a mock test needs a test centre');
  assert.ok(ids(citiesFor('exam')).includes('frankfurt'));
});

test('a chosen city keeps its place, and an unknown map falls back to a town of the game', () => {
  tryWorlds('?worlds');
  Object.assign(SIM.opt, { city: true, town: 'offenbach', place: 'offenbach-start' });
  rememberPlace('muenchen');
  assert.deepEqual([currentPlace().id, wantedWorld(), townPending()], ['muenchen', 'muenchen', true]);
  rememberPlace('rebstock');
  assert.deepEqual([currentPlace().id, wantedWorld()], ['rebstock', 'rhein-main']);
  tryWorlds('');
  Object.assign(SIM.opt, { town: 'muenchen', place: 'muenchen' });
  assert.equal(currentPlace(), null);
});

test('one joined map changes its city without a new page', async () => {
  const { drive, world } = await openJoined('offenbach-start');
  tryWorlds('?worlds');
  assert.equal(MAP.info.testAvailable, false);
  rememberPlace('tuev-kalbach');
  assert.equal(townPending(), false);
  assert.equal(pickedPlace(), 'tuev-kalbach');
  assert.equal(startsElsewhere(''), true, 'the menu shows the street of the chosen city');
  const far = placeSpot(PLACE_BY_ID['tuev-kalbach']);
  assert.deepEqual(far, world.centres['tuev-kalbach'].centre, 'the streets there are not loaded yet');
  drive.startAt('tuev-kalbach');
  drive.jump(far, null, 1);
  await settle(drive, far);
  assert.equal(MAP.world.graph.city, 'frankfurt');
  rememberPlace('frankfurt-start');
  assert.equal(startsElsewhere(''), false, 'the same city needs no new street behind the menu');
  rememberPlace('tuev-kalbach');
  assert.equal(MAP.info.testAvailable, true);
  assert.deepEqual(START, world.centres['tuev-kalbach'].start);
  assert.ok(placeSpot(PLACE_BY_ID['tuev-kalbach']).edgeId, 'now they are');
  rememberPlace('muenchen');
  assert.equal(townPending(), true, 'another map needs a new page');
});

test('a joined map marks the test centres near the car, exactly where their test starts', async () => {
  const { world } = await openJoined('tuev-offenbach');
  tryWorlds('?worlds');
  const [mark, ...others] = testStarts();
  assert.deepEqual(others, []);
  assert.equal(mark.place.id, 'tuev-offenbach');
  assert.equal(mark.road.id, world.centres['tuev-offenbach'].start.edge);
  assert.equal(drivesFreely(), false);
});

test('an old link to the small map of a city keeps this map until the player chooses a place', async () => {
  const { currentPlace, townPending, rememberPlace } = await import('../../js/ui/seedui.js?old-link');
  MAP.world = null;
  Object.assign(SIM.opt, { city: true, town: 'offenbach', place: 'tuev-offenbach' });
  assert.equal(currentPlace().id, 'tuev-offenbach');
  assert.equal(townPending(), false, 'the shared route stays');
  rememberPlace('tuev-offenbach');
  assert.equal(townPending(), true);
});

test('the practice junctions of each city are on the joined map', async () => {
  const graph = joinedCities();
  const [west] = graph.starts;
  const [x, z] = graph.nodes[26];
  const away = [50.01, 8.7, 0, 0];
  JUNCTIONS['small-map'] = [
    { ...JUNCTIONS.offenbach[1], id: 'trial', at: [x, z + 1105.4], from: 'Straße', ways: [{ go: 'straight' }] },
  ];
  Object.assign(west, { pack: 'small-map', geo: away });
  const hazards = [{ kind: 'accidents', count: 9, x, z, nodes: ['Q26'] }];
  await openJoined('tuev-offenbach', graph, { sources: [], hazards, stops: [], traffic: new Map() });
  useFacts(MAP.world.facts);
  assert.deepEqual(ids(practiceJunctions()), ['junction-trial']);
  delete JUNCTIONS['small-map'];
});

test('no street is closed by chance at a practice junction of a joined map', async () => {
  const closedStreets = async (graph) => {
    await openJoined('tuev-offenbach', graph);
    return MAP.world.closures.list.filter((cl) => cl.kind === 'anlieger').map(({ edge }) => MAP.edges[edge]);
  };
  const [closed] = await closedStreets(joinedCities());
  const corner = closed.na;
  const graph = joinedCities();
  Object.assign(graph.starts[0], { pack: 'small-map', geo: [50.01, 8.7, 0, 0] });
  JUNCTIONS['small-map'] = [{ ...JUNCTIONS.offenbach[1], id: 'trial', at: [corner.x, corner.z + 1105.4] }];
  const stillClosed = await closedStreets(graph);
  delete JUNCTIONS['small-map'];
  assert.ok(stillClosed.length);
  assert.deepEqual(
    stillClosed.filter((e) => [e.a, e.b].includes(corner.id)).map((e) => e.id),
    [],
  );
});

test('the map to choose a street holds the chosen city only', () => {
  const graph = joinedCities();
  const map = streetMap(graph);
  assert.deepEqual(Object.keys(map.boxes), ['frankfurt', 'offenbach']);
  assert.equal(map.edges.length, graph.edges.length);
  const west = onlyCity(map, 'offenbach');
  const east = onlyCity(map, 'frankfurt');
  assert.ok(west.edges.length > 10 && east.edges.length > 10);
  assert.ok(west.edges.length + east.edges.length <= map.edges.length + 10);
  assert.deepEqual([west.areas[0][0], east.areas[0][0]], ['West', 'East']);
  const [road] = streetsOf(west, { x: 100, z: 0 }, 'rhein-main');
  assert.equal(road.pack, 'rhein-main');
  assert.equal(Math.round(road.poly.p[0].x), west.nodes[west.edges[0][0]][0] + 100);
});

test('the border of a city decides its name on a joined map', () => {
  const { cities, areas } = joinedCities();
  const joined = { cities, areas };
  const at = (x) => cityAndPart(joined, 'offenbach', x, 30).city;
  assert.deepEqual([at(200), at(3000), at(9000)], ['offenbach', 'frankfurt', 'offenbach']);
});

test('the last stop counts only on the map that is open now', () => {
  const old = { pack: 'frankfurt-kalbach', version: 1, at: [1, 2, 3] };
  const joined = { pack: 'rhein-main', version: 1, at: [1, 2, 3] };
  const alone = { pack: 'paderborn', version: 1, at: [1, 2, 3] };
  assert.equal(lastStop('paderborn', { paderborn: alone }), alone);
  assert.equal(lastStop('paderborn', { paderborn: joined }), null);
  assert.equal(lastStop('frankfurt', { frankfurt: old }), null);
  assert.equal(lastStop('frankfurt', { frankfurt: joined }), joined);
});

test('every city of the list has one calm start on the map of Germany', () => {
  for (const { id, at } of CITY_LIST) assert.ok(at[0] > 47 && at[0] < 55.2 && at[1] > 5.7 && at[1] < 15.2, id);
  tryWorlds('?worlds');
  for (const { id } of CITY_LIST) assert.ok(placesIn(id).length, id);
  assert.equal(new Set(ids(PLACES)).size, PLACES.length);
});
