import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProgress, skipOnboarding } from '../../js/core/learning.js';
import { POLL, browser, serve } from '../helpers/browser.js';
import { visitor } from '../helpers/interruptions.js';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

const asVisitor = () => Object.defineProperty(navigator, 'webdriver', { get: () => false });
const screen = (page) =>
  page.evaluate(() => ({
    name: document.getElementById('bootName').textContent,
    text: document.querySelector('#bootSay .de').textContent,
    bar: document.querySelector('.bootBar').checkVisibility(),
    retry: document.getElementById('bBootReload').checkVisibility(),
    focus: document.activeElement.id,
    picture: getComputedStyle(document.documentElement).getPropertyValue('--place-pic'),
  }));

test('the loading screen names the chosen place, shows its picture and gives way to the menu', ONE_TEST, async () => {
  const g = await game('?town=frankfurt&city=1&seed=7&mute&debug', asVisitor);
  const at = await screen(g.page);
  assert.equal(at.name, 'Frankfurt am Main');
  assert.match(at.picture, /brand\/place-frankfurt\.webp/);
  await g.page.waitForFunction(() => document.getElementById('boot').hidden, null, { timeout: 90000 });
  assert.equal(await g.page.locator('#menu').isVisible(), true);
  assert.equal((await screen(g.page)).text, 'Geladen');
  assert.ok(!g.requests.some((url) => /brand\/place-(?!frankfurt\.)/.test(url)), 'only one picture is downloaded');
  assert.deepEqual(g.errors, []);
});

test('a city that cannot be loaded says so and offers to load again', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute');
  await g.page.addInitScript(asVisitor);
  await g.page.route(/graph\.json/, (route) => route.abort());
  await g.page.goto(g.page.url().replace(/\?.*/, '?town=frankfurt&city=1&seed=7&mute'));
  await g.page.waitForSelector('html.boot-fail', { timeout: 90000 });
  const at = await screen(g.page);
  assert.equal(at.text, 'Die Stadt konnte nicht geladen werden. Prüfe deine Verbindung.');
  assert.deepEqual([at.bar, at.retry, at.focus], [false, true, 'bBootReload']);
});

test('a game that fails after the download says so instead of blaming the connection', ONE_TEST, async () => {
  const throws = { contentType: 'text/javascript', body: 'throw new Error("broken game")' };
  for (const [name, broken] of [
    ['unusable city', (page) => page.route(/graph\.json/, (route) => route.fulfill({ json: {} }))],
    ['broken code', (page) => page.route(/\/assets\/main-[^/]+\.js/, (route) => route.fulfill(throws))],
  ]) {
    const g = await game('?nointro&seed=7&mute');
    await g.page.addInitScript(asVisitor);
    await broken(g.page);
    await g.page.goto(g.page.url().replace(/\?.*/, '?town=frankfurt&city=1&seed=7&mute'));
    await g.page.waitForSelector('html.boot-fail', { timeout: 90000 });
    const at = await screen(g.page);
    assert.match(at.text, /^Das Spiel konnte nicht starten\..*Lade neu/, name);
    assert.match(await g.page.locator('#bootSay .en').textContent(), /^The game could not start\..*Reload/, name);
    assert.match(await g.page.locator('#bootSay .de a').getAttribute('href'), /\/issues$/, name);
    assert.deepEqual([at.bar, at.retry, at.focus], [false, true, 'bBootReload'], name);
  }
});

test(
  'the back button after changing the city shows a working menu, not an endless loading screen',
  ONE_TEST,
  async () => {
    const srv = await serve(undefined, 'no-cache');
    const br = await browser({ ignoreDefaultArgs: ['--disable-back-forward-cache'], picture: false });
    try {
      const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
      await page.addInitScript(visitor);
      const ready = () =>
        page.waitForFunction(
          () => document.documentElement.dataset.boot === 'ready' && document.getElementById('boot').hidden,
          null,
          POLL,
        );
      await page.goto(srv.url + '?seed=7&town=hanau&mute');
      await ready();
      await page.click('#bObNoCam');
      await page.click('#bTown');
      await page.click('#startList [data-start="more:dorf"]');
      await page.click('#bStartGo');
      await page.waitForFunction(() => !/town=hanau/.test(location.search), null, POLL);
      await ready();
      assert.equal(await page.locator('#menu').isVisible(), true, 'the choice of a city starts no drive');
      assert.equal(await page.locator('#bTown').innerText(), 'Dorf');
      await page.goBack({ waitUntil: 'commit' }).catch(() => {});
      await page.waitForFunction(() => /town=hanau/.test(location.search), null, POLL);
      await ready();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('cameBack')), '1', 'Chrome kept the old page');
      assert.equal(await page.locator('#ob').isVisible(), false, 'nobody is asked about the camera twice');
      await page.click('#bSettings');
      assert.equal(await page.locator('#settings').isVisible(), true);
    } finally {
      await br.close();
      srv.close();
    }
  },
);

test('a place in another city loads that city and starts the chosen drive there', { timeout: 300000 }, async () => {
  const srv = await serve();
  const br = await browser();
  try {
    const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
    page.setDefaultTimeout(POLL.timeout);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(visitor);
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
    const startAt = async (place) => {
      await page.click(`#startList [data-start="${place}"]`);
      await page.click('#bStartGo');
    };
    await page.goto(srv.url + 'drive.html?town=offenbach&city=1&mute');
    await page.waitForFunction(() => document.getElementById('boot')?.hidden, null, POLL);
    await page.click('#bObNoCam');
    await page.click('#bRoam');
    await startAt('city:frankfurt');
    assert.match(await pauseIn('world', 'rhein-main'), /^Frei fahren · .*Barckhausstraße/);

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

    await page.click('#bMenu');
    await page.click('#bRoam');
    await page.click('#bStartGo');
    assert.match(
      await pauseIn('world', 'rhein-main'),
      /^Frei fahren · .*Barckhausstraße/,
      'back where the last free drive ended',
    );

    await page.click('#bMenu');
    await page.click('#bRoam');
    await startAt('city:paderborn');
    assert.match(await pauseIn('town', 'paderborn'), /^Frei fahren · /);
    assert.deepEqual(errors, []);
  } finally {
    await br.close();
    srv.close();
  }
});

test(
  'practice opens the small map, and the free drive goes on where it ended on the joined map',
  ONE_TEST,
  async () => {
    const srv = await serve();
    const br = await browser();
    try {
      const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
      page.setDefaultTimeout(POLL.timeout);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript(visitor);
      const learnt = skipOnboarding(defaultProgress());
      learnt.skills['junction-taunusring'] = { attempts: 2, completed: 2, clean: 2, needsReview: false };
      await page.addInitScript((progress) => {
        if (!localStorage.getItem('fahrsimLearn')) localStorage.setItem('fahrsimLearn', JSON.stringify(progress));
      }, learnt);
      const opened = (key, id) =>
        page.waitForFunction(
          ([k, v]) => new URLSearchParams(location.search).get(k) === v && document.getElementById('boot')?.hidden,
          [key, id],
          POLL,
        );
      const saved = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), key);
      const rows = () =>
        page.locator('#spotList .pickRow').evaluateAll((all) => all.map((row) => row.dataset.item).join());

      await page.goto(srv.url + 'drive.html?world=rhein-main&place=offenbach-start&nointro&mute&go=roam');
      await opened('world', 'rhein-main');
      await page.waitForFunction(() => document.getElementById('drive')?.checkVisibility(), null, POLL);
      await page.keyboard.press('Escape');
      await page.click('#bMenu');
      const { stops } = await saved('fahrsim');
      assert.equal(stops.offenbach.pack, 'rhein-main');
      await page.click('#bPractice');
      await opened('town', 'offenbach');
      await page.waitForSelector('#spotList .pickRow', POLL);
      assert.match(await rows(), /topic:autobahn.*junction-taunusring/);
      assert.match(await page.locator('[data-item="lesson:junction-taunusring"] .state').innerText(), /sicher/);
      await page.click('[data-item="lesson:junction-taunusring"]');
      await page.click('#spotGoBtn');
      await page.waitForFunction(() => document.getElementById('drive')?.checkVisibility(), null, POLL);
      await page.keyboard.press('Escape');
      await page.click('#bMenu');
      assert.deepEqual((await saved('fahrsim')).stops, stops, 'practice does not move the last stop');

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

      await page.keyboard.press('Escape');
      await page.click('#bRoam');
      await page.click('#startList [data-start="city:offenbach"]');
      assert.equal(await page.locator('#startNote').innerText(), 'Du startest dort, wo du zuletzt gefahren bist.');
      await page.click('#bStartGo');
      await opened('world', 'rhein-main');
      await page.waitForFunction(() => document.getElementById('drive')?.checkVisibility(), null, POLL);
      assert.deepEqual(errors, []);
    } finally {
      await br.close();
      srv.close();
    }
  },
);
