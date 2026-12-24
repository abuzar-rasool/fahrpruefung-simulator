import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { cellFile, testFile } from '../../js/core/world-format.js';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';
import { gridTown, joinedCities } from '../helpers/world.js';

const ONE_TEST = { timeout: 180000 };
const munich = {
  ...gridTown(14, 6),
  id: 'muenchen',
  starts: [{ id: 'muenchen', city: 'muenchen', at: [965, 125], exam: false }],
};
const filesOf = (graph) => {
  const { world, records, tests, overview } = bakeWorld(graph, { testCount: 2 });
  const base = '/worlds/' + graph.id + '/';
  return [
    [base + 'world.json', JSON.stringify(world)],
    [base + 'map.json', JSON.stringify(overview)],
    ['/towns/' + graph.id + '/v1/index.json', JSON.stringify({ buildings: { tiles: [] } })],
    ...world.keys.map((key) => [base + cellFile(key), cellText(records, key)]),
    ...tests.map((t) => [base + testFile(t.id, t.number), JSON.stringify(t)]),
  ];
};
const game = gameSuite(new Map([...filesOf(joinedCities()), ...filesOf(munich)]));
const visitorOnRequest = () => {
  Object.defineProperty(navigator, 'webdriver', { get: () => !globalThis.actsAsVisitor, configurable: true });
  localStorage.fahrsimLearn ||= JSON.stringify({ v: 1, onboardingDone: true });
};
const driving = () => window.SIM?.state === 'drive';
const where = () => ({
  mode: SIM.mode,
  world: MAP.world.id,
  city: MAP.world.graph.city,
  from: MAP.world.graph.from,
  at: [Math.round(P.x), Math.round(P.z)],
  place: SIM.opt.place,
});

test('the start screen drives in every city of a joined map and opens another map', ONE_TEST, async () => {
  const g = await game('?nointro&mute&worlds', visitorOnRequest);
  await g.page.click('#consentNo');
  const now = () => g.page.evaluate(where);
  const choose = (key) => g.page.click(`#startList [data-start="${key}"]`);
  const go = async () => {
    await g.page.click('#bStartGo');
    await g.page.waitForFunction(driving, null, POLL);
  };
  assert.deepEqual([(await now()).world, (await now()).city], ['rhein-main', 'offenbach']);
  const page = await g.page.evaluate(() => performance.timeOrigin);

  await g.page.evaluate(() => APP.openStart('roam'));
  assert.equal(await g.page.locator('#startList [data-start="city:muenchen"]').count(), 1);
  await choose('city:frankfurt');
  await go();
  const free = await now();
  assert.deepEqual([free.mode, free.city, free.from], ['free', 'frankfurt', 'frankfurt-start']);
  assert.ok(Math.hypot(free.at[0] - 1700, free.at[1] - 4) < 150, String(free.at));

  await g.page.evaluate(() => {
    toMenu();
    APP.openStart('exam');
  });
  assert.equal(await g.page.locator('#startList [data-start="city:muenchen"]').count(), 0, 'no test centre there');
  await choose('city:frankfurt');
  await go();
  const exam = await now();
  assert.deepEqual([exam.mode, exam.from, exam.place], ['exam', 'tuev-kalbach', 'tuev-kalbach']);
  assert.ok(await g.page.evaluate(() => MAP.route.length > 0));

  await g.page.evaluate(() => {
    toMenu();
    APP.openStart('roam');
  });
  await choose('city:offenbach');
  await g.page.click('#bStartAside');
  await g.page.fill('#startQ', 'West');
  await g.page.waitForFunction(() => document.querySelector('#bStartGo').textContent.includes('West'), null, POLL);
  await go();
  const west = await now();
  assert.equal(west.city, 'offenbach');
  assert.ok(Math.hypot(west.at[0] - 65, west.at[1] - 4) < 200, String(west.at));
  assert.equal(await g.page.evaluate(() => performance.timeOrigin), page, 'all this needs no new page');

  await g.page.evaluate(() => {
    toMenu();
    APP.openStart('roam');
    globalThis.actsAsVisitor = true;
  });
  await choose('city:muenchen');
  await g.page.click('#bStartGo');
  await g.page.waitForURL(/world=muenchen/, POLL);
  await g.page.waitForFunction(driving, null, POLL);
  const south = await now();
  assert.deepEqual([south.mode, south.world, south.place], ['free', 'muenchen', 'muenchen']);
  assert.deepEqual(g.errors, []);
});
