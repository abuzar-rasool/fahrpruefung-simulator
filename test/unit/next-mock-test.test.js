import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { testNumber } from '../../js/core/world-format.js';
import { APP } from '../../js/ui/actions.js';

const CENTRE = 'tuev-offenbach';
const page = { origin: 'https://game.test', pathname: '/drive.html', search: '', href: '' };
const kept = new Map();
Object.defineProperty(globalThis, 'location', { value: page, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) },
  configurable: true,
});

let visits = 0;
function visit(seed, search = '') {
  Object.assign(page, { search, href: page.origin + page.pathname });
  Object.assign(SIM.opt, { town: 'offenbach', city: true, place: CENTRE });
  const graph = { id: 'rhein-main', from: CENTRE };
  const world = { id: 'rhein-main', graph, manifest: { tests: { [CENTRE]: 10, 'tuev-kalbach': 10 } } };
  Object.assign(MAP, { seed, builtSeed: seed, city: true, town: 'rhein-main', info: { testAvailable: true }, world });
  return import(`../../js/ui/seedui.js?visit=${++visits}`);
}
const number = (seed = MAP.seed) => testNumber(MAP.world.manifest, CENTRE, seed);
const numberInLink = () => number(+new URL(page.href, page.origin).searchParams.get('seed'));

test('a new visit does not open the mock test of the last visit again', async () => {
  kept.clear();
  const first = await visit(7);
  assert.equal(first.newTownGate('exam'), true);
  assert.equal(number(), 7);
  for (const seed of [7, 17, 99997]) {
    const last = number();
    const next = await visit(seed);
    assert.equal(next.newTownGate('exam'), true);
    assert.notEqual(number(), last, `start number ${seed}`);
    assert.equal(MAP.builtSeed, MAP.seed, 'the loaded streets stay');
  }
});

test('a reload after a mock test that a link opened brings another one', async () => {
  kept.clear();
  const shared = await visit(5, `?seed=5&world=rhein-main&place=${CENTRE}`);
  shared.newTownGate('exam');
  const again = await visit(5, `?seed=5&world=rhein-main&place=${CENTRE}`);
  again.newTownGate('exam');
  assert.notEqual(number(), 5);
});

test('a shared link opens its own route, also when it was the last one', async (t) => {
  kept.clear();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (let time = 0; time < 2; time++) {
    const ui = await visit(5, `?seed=5&world=rhein-main&place=${CENTRE}&go=exam`);
    let started = null;
    t.mock.method(APP, 'startDrive', (mode) => (started = ui.newTownGate(mode)));
    ui.seedUiInit();
    t.mock.timers.tick(300);
    assert.equal(started, true);
    assert.equal(number(), 5);
  }
});

test('a mock test that starts from free roam after another one has another route', async () => {
  kept.clear();
  const ui = await visit(3);
  assert.equal(ui.newTownGate('exam'), true);
  assert.equal(ui.newTownGate('free'), true);
  ui.keepFreshSeed();
  assert.equal(ui.newTownGate('exam'), false, 'the page opens again with another number');
  assert.notEqual(numberInLink(), 3);
});

test('the way back from another map leads to another mock test', async (t) => {
  kept.clear();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  (await visit(9)).newTownGate('exam');
  const classList = { toggle() {}, add() {}, remove() {} };
  const box = { classList, style: { setProperty() {} }, textContent: '', hidden: false };
  globalThis.document = { documentElement: box, getElementById: () => box };
  try {
    const small = await visit(4);
    Object.assign(MAP, { world: null, town: 'offenbach' });
    small.rememberPlace(CENTRE);
    assert.equal(small.newTownGate('exam'), false);
    t.mock.timers.tick(350);
    assert.equal(+new URL(page.href, page.origin).searchParams.get('seed'), 10);
  } finally {
    delete globalThis.document;
  }
});

test('the button for the same route keeps it', async () => {
  kept.clear();
  (await visit(6)).newTownGate('exam');
  const ui = await visit(6);
  ui.keepSeedOnce();
  assert.equal(ui.newTownGate('exam'), true);
  assert.equal(number(), 6);
});
