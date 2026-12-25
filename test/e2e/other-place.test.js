import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { defaultProgress, skipOnboarding } from '../../js/core/learning.js';
import { POLL, browser, serve } from '../helpers/browser.js';
import { visitor } from '../helpers/interruptions.js';

const ONE_TEST = { timeout: 180000 };

describe('a place in another city loads that city and starts the chosen drive there', () => {
  const errors = [];
  let srv;
  let br;
  let page;
  let reached = 'the first menu';
  const from = (step) => assert.equal(reached, step, 'the step before this one did not end');
  const ready = () => page.waitForFunction(() => document.getElementById('boot')?.hidden, null, POLL);
  const pauseIn = async (key, id) => {
    await page.waitForFunction(([k, v]) => new URLSearchParams(location.search).get(k) === v, [key, id], POLL);
    await page.waitForFunction(
      () => document.getElementById('boot')?.hidden && document.getElementById('drive')?.checkVisibility(),
      null,
      POLL,
    );
    await page.waitForFunction(() => !/[?&](go|place|at)=/.test(location.search), null, POLL);
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    return page.locator('#pMode').innerText();
  };

  before(async () => {
    srv = await serve();
    br = await browser({ picture: false });
    page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
    page.setDefaultTimeout(POLL.timeout);
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(visitor);
  });
  after(async () => {
    await br?.close();
    srv?.close();
  });

  test('a free drive in another city', ONE_TEST, async () => {
    from('the first menu');
    await page.goto(srv.url + 'drive.html?town=offenbach&city=1&mute');
    await ready();
    await page.click('#bObNoCam');
    await page.click('#bRoam');
    await page.click('#startList [data-start="city:frankfurt"]');
    await page.click('#bStartGo');
    assert.match(await pauseIn('world', 'rhein-main'), /^Frei fahren · .*Barckhausstraße/);
    assert.deepEqual(errors, []);
    reached = 'the free drive';
  });

  test('then a mock test with hints, in the city chosen last', ONE_TEST, async () => {
    from('the free drive');
    await page.click('#bMenu');
    await page.click('#bExam');
    assert.equal(
      await page.locator('#startList [aria-checked="true"]').getAttribute('data-start'),
      'city:frankfurt',
      'the city chosen last',
    );
    await page.click('#startHints');
    await page.click('#bStartGo');
    assert.match(await pauseIn('world', 'rhein-main'), /^Probeprüfung mit Hinweisen · /);
    assert.deepEqual(errors, []);
    reached = 'the mock test';
  });

  test('then a free drive again, where the last one ended', ONE_TEST, async () => {
    from('the mock test');
    await page.click('#bMenu');
    await page.click('#bRoam');
    await page.click('#bStartGo');
    assert.match(await pauseIn('world', 'rhein-main'), /^Frei fahren · .*Barckhausstraße/);
    assert.deepEqual(errors, []);
    reached = 'the second free drive';
  });

  test('then a free drive in a city that is not on the joined map', ONE_TEST, async () => {
    from('the second free drive');
    await page.click('#bMenu');
    await page.click('#bRoam');
    await page.click('#startList [data-start="city:paderborn"]');
    await page.click('#bStartGo');
    assert.match(await pauseIn('town', 'paderborn'), /^Frei fahren · /);
    assert.deepEqual(errors, []);
  });
});

describe('practice opens the small map, and the free drive goes on where it ended on the joined map', () => {
  const errors = [];
  let srv;
  let br;
  let page;
  let stops;
  let reached = 'the joined map';
  const from = (step) => assert.equal(reached, step, 'the step before this one did not end');
  const opened = (key, id) =>
    page.waitForFunction(
      ([k, v]) => new URLSearchParams(location.search).get(k) === v && document.getElementById('boot')?.hidden,
      [key, id],
      POLL,
    );
  const driving = () => page.waitForFunction(() => document.getElementById('drive')?.checkVisibility(), null, POLL);
  const saved = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), key);
  const rows = () => page.locator('#spotList .pickRow').evaluateAll((all) => all.map((row) => row.dataset.item).join());

  before(async () => {
    srv = await serve();
    br = await browser({ picture: false });
    page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
    page.setDefaultTimeout(POLL.timeout);
    page.on('pageerror', (e) => errors.push(String(e)));
    const learnt = skipOnboarding(defaultProgress());
    learnt.skills['junction-taunusring'] = { attempts: 2, completed: 2, clean: 2, needsReview: false };
    await page.addInitScript((progress) => {
      if (!localStorage.getItem('fahrsimLearn')) localStorage.setItem('fahrsimLearn', JSON.stringify(progress));
    }, learnt);
    await page.addInitScript(visitor);
  });
  after(async () => {
    await br?.close();
    srv?.close();
  });

  test('a free drive on the joined map keeps its last stop', ONE_TEST, async () => {
    from('the joined map');
    await page.goto(srv.url + 'drive.html?world=rhein-main&place=offenbach-start&nointro&mute&go=roam');
    await opened('world', 'rhein-main');
    await driving();
    await page.keyboard.press('Escape');
    await page.click('#bMenu');
    ({ stops } = await saved('fahrsim'));
    assert.equal(stops.offenbach.pack, 'rhein-main');
    assert.deepEqual(errors, []);
    reached = 'the last stop';
  });

  test('then practice opens the small map and does not move that stop', ONE_TEST, async () => {
    from('the last stop');
    await page.click('#bPractice');
    await opened('town', 'offenbach');
    await page.waitForSelector('#spotList .pickRow', POLL);
    assert.match(await rows(), /topic:autobahn.*junction-taunusring/);
    assert.match(await page.locator('[data-item="lesson:junction-taunusring"] .state').innerText(), /sicher/);
    await page.click('[data-item="lesson:junction-taunusring"]');
    await page.click('#spotGoBtn');
    await driving();
    await page.keyboard.press('Escape');
    await page.click('#bMenu');
    assert.deepEqual((await saved('fahrsim')).stops, stops);
    assert.deepEqual(errors, []);
    reached = 'the practice drive';
  });

  test('then practice in Frankfurt asks for one of three areas', ONE_TEST, async () => {
    from('the practice drive');
    await page.click('#bPractice');
    await page.click('#bSpotPlace');
    await page.click('#startList [data-start="city:frankfurt"]');
    await page.click('#bStartGo');
    assert.equal(await page.locator('#startList .pickRow').count(), 3);
    await page.click('#startList [data-start="centre:rebstock"]');
    await page.click('#bStartGo');
    await opened('town', 'frankfurt-rebstock');
    await page.waitForSelector('#spotList .pickRow', POLL);
    assert.match(await rows(), /junction-oeser/);
    assert.deepEqual(errors, []);
    reached = 'practice in Frankfurt';
  });

  test('then a free drive starts where the last one ended on the joined map', ONE_TEST, async () => {
    from('practice in Frankfurt');
    await page.keyboard.press('Escape');
    await page.click('#bRoam');
    await page.click('#startList [data-start="city:offenbach"]');
    assert.equal(await page.locator('#startNote').innerText(), 'Du startest dort, wo du zuletzt gefahren bist.');
    await page.click('#bStartGo');
    await opened('world', 'rhein-main');
    await driving();
    assert.deepEqual(errors, []);
  });
});
