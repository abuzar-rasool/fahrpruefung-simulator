import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { otherSeed, testNumber } from '../../js/core/world-format.js';
import { SIM } from '../../js/core/state.js';
import { CITIES, WORLDS } from '../../js/data/cities.js';
import { MORE_PLACES, worldPlace } from '../../js/ui/places.js';
import { keepSeedOnce, newTownGate, placeHasExam, routeLink, routeMeta, seedUiInit } from '../../js/ui/seedui.js';

const page = {
  origin: 'https://game.test',
  pathname: '/drive.html',
  search: '?world=main-area&place=east&seed=3&go=exam',
  href: '',
};
const stored = { value: null };
Object.defineProperty(globalThis, 'location', { value: page, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => stored.value, setItem() {}, removeItem() {} },
  configurable: true,
});

function driving(from, seed, tests) {
  page.href = '';
  Object.assign(MAP, {
    seed,
    city: true,
    town: 'joined',
    info: { testAvailable: !!tests[from] },
    world: { id: 'joined', graph: { id: 'joined', from }, manifest: { tests } },
  });
}
const query = (url) => Object.fromEntries(new URL(url, page.origin).searchParams);

test('a shared link opens the driven route in the same area from the same centre', () => {
  driving('west', 12, { west: 10, east: 10 });
  assert.deepEqual(query(routeLink()), { seed: '12', world: 'main-area', place: 'west', go: 'exam' });
});

test('a new seed always gives another route when the centre has more than one', () => {
  for (const count of [2, 3, 10, 30]) {
    const world = { tests: { west: count } };
    for (let last = 1; last <= 2 * count; last++)
      for (let seed = 1; seed <= 2 * count; seed++)
        assert.notEqual(
          testNumber(world, 'west', otherSeed(world, 'west', last, seed)),
          testNumber(world, 'west', last),
          `count ${count}, seed ${seed} after ${last}`,
        );
  }
  assert.equal(otherSeed({ tests: { west: 1 } }, 'west', 5, 5), 5);
  assert.equal(otherSeed({ tests: {} }, 'west', 5, 5), 5);
});

test('the next test opens another route, and the same-route button and the kept seed stay on the driven one', () => {
  const tests = { west: 2 };
  driving('west', 5, tests);
  assert.equal(newTownGate('exam'), true);
  for (let i = 0; i < 20; i++) {
    driving('west', 5, tests);
    assert.equal(newTownGate('exam'), false);
    const next = query(page.href);
    assert.equal(next.world, 'main-area');
    assert.equal(next.place, 'west');
    assert.notEqual(testNumber(MAP.world.manifest, 'west', +next.seed), testNumber(MAP.world.manifest, 'west', 5));
  }
  driving('west', 5, tests);
  keepSeedOnce();
  assert.equal(newTownGate('exam'), true);
  assert.equal(page.href, '');
  stored.value = '1';
  assert.equal(newTownGate('exam'), true);
  assert.equal(page.href, '');
  stored.value = null;
  assert.equal(newTownGate('free'), true);
});

test('a start without a test offers none', () => {
  driving('roam', 5, { west: 10 });
  assert.equal(placeHasExam(), false);
  driving('west', 5, { west: 10 });
  assert.equal(placeHasExam(), true);
});

test('a joined map has the name of the city at the start, on the route card', () => {
  driving('west', 5, { west: 10 });
  Object.assign(MAP.world.graph, { id: 'rhein-main', city: 'offenbach' });
  Object.assign(SIM.opt, { town: 'frankfurt', city: true });
  assert.deepEqual(routeMeta().place, ['Offenbach', 'Offenbach']);
  seedUiInit();
  assert.equal(SIM.opt.town, 'frankfurt', 'the chosen city stays for the next visit');
  assert.deepEqual(worldPlace({ id: 'muenchen', city: 'muenchen' }), ['München', 'Munich']);
  assert.deepEqual(worldPlace({ id: 'new', de: 'Neustadt', en: 'Newtown' }), ['Neustadt', 'Newtown']);
});

test('a joined map stands in no list of places until it is published', () => {
  for (const { id } of WORLDS)
    assert.ok(![...MORE_PLACES, ...CITIES.map(({ pick }) => pick)].some((key) => key.startsWith(id)), id);
});
