import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { defaultProgress, skipOnboarding } from '../../js/core/learning.js';
import { GAME, POLL, browser, serve } from '../helpers/browser.js';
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
    br = await browser();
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

async function visit(cache, query = '?town=offenbach&city=1&mute', before = async (page) => {}) {
  const srv = await serve(undefined, cache);
  const br = await browser({ picture: false });
  const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.addInitScript(visitor);
  await before(page);
  await page.goto(srv.url + GAME + query);
  await page.waitForFunction(() => document.getElementById('boot').hidden, null, POLL);
  const close = async () => {
    await br.close();
    srv.close();
  };
  return { page, close };
}

test(
  'a drive that starts early waits under the loading screen until people and trees are there',
  ONE_TEST,
  async () => {
    let release;
    const held = new Promise((ok) => (release = ok));
    const { page, close } = await visit('no-store', '?world=rhein-main&place=tuev-offenbach&mute', (page) =>
      page.route(/lara-[^/]+\.glb/, async (route) => {
        await held;
        await route.continue();
      }),
    );
    try {
      await page.click('#bObNoCam');
      await page.click('#bExam');
      await page.click('#bStartGo');
      await page.waitForFunction(() => document.getElementById('boot').checkVisibility(), null, POLL);
      const at = await screen(page);
      assert.equal(at.text, 'Die Straße wird fertig geladen');
      assert.deepEqual([at.bar, await page.locator('#drive').isVisible()], [true, false]);
      release();
      await page.waitForFunction(() => document.getElementById('drive').checkVisibility(), null, POLL);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.street), 'complete');
      await page.waitForFunction(() => document.getElementById('boot').hidden, null, POLL);
    } finally {
      release();
      await close();
    }
  },
);

const FIRST_DOWNLOAD = 9_300_000;

test('the menu needs only a small download, and no file comes twice', ONE_TEST, async () => {
  const { page, close } = await visit('max-age=3600');
  try {
    await page.waitForFunction(() => document.documentElement.dataset.street === 'complete', null, POLL);
    const files = await page.evaluate(() => {
      const first = performance.getEntriesByName('street-parts')[0].startTime;
      return performance
        .getEntriesByType('resource')
        .filter(({ name, transferSize }) => name.startsWith(location.origin) && transferSize > 0)
        .map(({ name, startTime }) => ({ file: new URL(name).pathname, first: startTime < first }));
    });
    const size = ({ file }) => zlib.gzipSync(fs.readFileSync(path.join('dist', file)), { level: 6 }).length;
    const bytes = files.filter(({ first }) => first).reduce((sum, file) => sum + size(file), 0);
    assert.ok(bytes < FIRST_DOWNLOAD, `the first download has ${(bytes / 1e6).toFixed(2)} MB`);
    const names = files.map(({ file }) => file);
    assert.deepEqual([...new Set(names.filter((name, i) => names.indexOf(name) !== i))], []);
  } finally {
    await close();
  }
});

const otherHash = (name) => name.replace(/(.)(\.\w+)$/, (_, last, ending) => (last === '0' ? '1' : '0') + ending);

function newVersion(dist, first) {
  const assets = path.join(dist, 'assets');
  const texts = [
    ...['drive.html', 'index.html', 'privacy.html', 'sw.js'].map((name) => path.join(dist, name)),
    ...fs.readdirSync(assets).flatMap((name) => (/\.(js|css)$/.test(name) ? [path.join(assets, name)] : [])),
  ];
  const text = new Map(texts.map((file) => [file, fs.readFileSync(file, 'utf8')]));
  const renamed = new Set([first]);
  for (const name of renamed)
    for (const [file, old] of text)
      if (old.includes(name)) {
        text.set(file, old.replaceAll(name, otherHash(name)));
        if (file.startsWith(assets)) renamed.add(path.basename(file));
      }
  for (const [file, content] of text) fs.writeFileSync(file, content);
  for (const name of renamed) fs.renameSync(path.join(assets, name), path.join(assets, otherHash(name)));
  return [...renamed];
}

const inStore = () =>
  caches
    .open('glowlane-files')
    .then((store) => store.keys())
    .then((keys) => keys.map(({ url }) => new URL(url).pathname));
const usedFiles = () => [
  ...new Set(
    performance
      .getEntriesByType('resource')
      .map(({ name }) => new URL(name))
      .filter(({ origin, pathname }) => origin === location.origin && pathname.startsWith('/assets/'))
      .map(({ pathname }) => pathname),
  ),
];

test('a new version downloads only what changed, and one release removes the kept files', ONE_TEST, async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-'));
  fs.cpSync('dist', dist, { recursive: true });
  const srv = await serve(dist, 'no-store');
  const br = await browser({ picture: false });
  try {
    const context = await br.newContext({ serviceWorkers: 'allow', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.addInitScript(visitor);
    const open = async () => {
      srv.asked.length = 0;
      await page.goto(srv.url + GAME + '?town=offenbach&city=1&seed=7&mute');
      await page.waitForFunction(() => document.documentElement.dataset.street === 'complete', null, POLL);
    };
    const until = async (what, met) => {
      const end = Date.now() + 60000;
      while (!(await met())) {
        assert.ok(Date.now() < end, what);
        await page.waitForTimeout(200);
      }
    };
    const everythingKept = async () => {
      const [kept, used] = [new Set(await page.evaluate(inStore)), await page.evaluate(usedFiles)];
      return used.length > 0 && used.every((file) => kept.has(file));
    };

    await open();
    await until('the files of the first visit are kept', everythingKept);
    const kept = await page.evaluate(inStore);
    assert.deepEqual(
      kept.filter((file) => !file.startsWith('/assets/')),
      [],
      'only files of the game are kept',
    );

    const changed = newVersion(
      dist,
      kept.map((file) => path.basename(file)).find((name) => /^drive-.*\.css$/.test(name)),
    );
    await open();
    const again = srv.asked.filter((file) => kept.includes(file));
    assert.deepEqual(again, [], 'no old and no unchanged file is downloaded');
    const used = await page.evaluate(usedFiles);
    assert.deepEqual(
      used.filter((file) => changed.includes(path.basename(file))),
      [],
      'the new page uses no old file',
    );
    assert.ok(used.some((file) => changed.map(otherHash).includes(path.basename(file))));
    await until('the old files are removed', async () =>
      (await page.evaluate(inStore)).every((file) => !changed.includes(path.basename(file))),
    );
    await until('the files of the new version are kept', everythingKept);

    const worker = path.join(dist, 'sw.js');
    fs.writeFileSync(worker, fs.readFileSync(worker, 'utf8').replace('const KEEP = true', 'const KEEP = false'));
    await open();
    await until('all kept files are gone', () =>
      page.evaluate(
        async () =>
          (await caches.keys()).length === 0 && (await navigator.serviceWorker.getRegistrations()).length === 0,
      ),
    );
    await open();
    assert.deepEqual(errors, []);
  } finally {
    await br.close();
    srv.close();
    fs.rmSync(dist, { recursive: true });
  }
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
    br = await browser();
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
