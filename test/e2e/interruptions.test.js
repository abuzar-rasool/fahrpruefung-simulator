import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL, browser, serve } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

const finished = (page) =>
  page.evaluate(() => {
    startDrive('exam');
    P.hand = true;
    EX.dist = 6000;
    EX.t = 1100;
    exFinish();
  });
const result = (page) =>
  page
    .waitForFunction(() => SIM.state === 'report' && document.querySelector('#repSummary h1'), null, POLL)
    .then(() =>
      page.evaluate(() => ({
        verdict: document.querySelector('#repSummary h1').dataset.state,
        early: /Vorzeitig/.test(document.getElementById('repSummary').textContent),
        counted: JSON.parse(localStorage.getItem('fahrsimLearn')).examsTaken,
      })),
    );

test(
  'a finished mock test keeps its result when the learner pauses or reads a tip right after the end',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    await finished(g.page);
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.evaluate(() => SIM.state), 'pause');
    assert.equal(await g.page.locator('#bEndNote').isVisible(), false, 'the finished test counts');
    await g.page.waitForTimeout(2200);
    await g.page.click('#bResume');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 1 });

    await finished(g.page);
    await g.page.keyboard.press('Escape');
    await g.page.click('#bEnd');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 2 });

    await finished(g.page);
    await g.page.evaluate(() => tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'Zu schnell', en: 'Too fast' }));
    await g.page.waitForTimeout(2200);
    await g.page.click('#bTip');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 3 });

    await g.page.evaluate(() => {
      startDrive('exam');
      EX.dist = 6000;
      togglePause();
    });
    await g.page.click('#bEnd');
    assert.equal((await result(g.page)).early, true, 'a test that was really left early still does not count');
    assert.deepEqual(g.errors, []);
  },
);

test(
  'another exercise chosen right after the end of a practice drive starts instead of showing the old result',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    await g.page.evaluate(() => {
      startDrive('train');
      exFinish();
    });
    await g.page.keyboard.press('Escape');
    await g.page.click('#bPauseSpot');
    await g.page.click('#spotList [data-item^="spot:"]');
    await g.page.click('#spotGoBtn');
    await g.page.waitForTimeout(2500);
    assert.deepEqual(await g.page.evaluate(() => [SIM.state, EX.phase]), ['drive', 'drive']);
    assert.deepEqual(g.errors, []);
  },
);

const loseGraphics = (page) =>
  page.evaluate(() => {
    if (renderer.isWebGPURenderer) renderer.onDeviceLost({ api: 'WebGPU', message: 'test', reason: 'unknown' });
    else renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
  });
const place = (page) =>
  page.evaluate(() => ({ x: P.x, z: P.z, seed: MAP.seed, town: MAP.town, state: SIM.state, mode: SIM.mode, t: EX.t }));

for (const [name, query] of [
  ['WebGPU', '?nointro&town=offenbach&city=1&route=exam&mute'],
  ['WebGL', '?nointro&town=offenbach&city=1&route=exam&mute&webgpu=0'],
])
  test(
    'when the graphics stop (' + name + ') the drive stops, says so and goes on from the same place after a reload',
    ONE_TEST,
    async () => {
      const g = await game(query);
      await g.page.click('#consentNo');
      await g.page.evaluate(() => {
        startDrive('exam');
        const at = MAP.route.findIndex((st, i) => i > 2 && MAP.edges[st.out]?.len > 90);
        const step = MAP.route[at];
        const edge = MAP.edges[step.out];
        const dir = edge.na.id === step.node ? 0 : 1;
        jumpToSpot({ edgeId: edge.id, dir, s: edge.len / 2 });
        EX.plan = MAP.route.slice(at + 1).map((st) => ({ ...st }));
      });
      await loseGraphics(g.page);
      await g.page.waitForFunction(() => SIM.state === 'lost', null, POLL);
      const before = await place(g.page);
      const left = await g.page.evaluate(() => EX.plan.length);
      assert.match(
        await g.page.locator('#lost').innerText(),
        /Die Grafik ist ausgefallen[^]*Diese Probeprüfung zählt nicht/,
      );
      assert.equal(await g.page.locator('#lost button').count(), 1);
      await g.page.keyboard.press('Escape');
      await g.page.waitForTimeout(500);
      assert.deepEqual(await place(g.page), before, 'nothing goes on behind the message');

      await g.page.evaluate(() => (window.beforeReload = true));
      await g.page.click('#bLost');
      await g.page.waitForFunction(() => !window.beforeReload && window.SIM?.state === 'pause', null, POLL);
      const after = await place(g.page);
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 6, JSON.stringify([before, after]));
      assert.deepEqual([after.seed, after.town, after.mode], [before.seed, before.town, 'train']);
      assert.equal(await g.page.evaluate(() => EX.plan.length), left, 'the examiner knows the rest of the route');
      assert.equal(await g.page.locator('#lost').isVisible(), false);
      await g.page.click('#bResume');
      assert.equal(await g.page.evaluate(() => SIM.state), 'drive');
      assert.equal(await g.page.evaluate(() => sessionStorage.length), 0, 'a later reload starts at the menu');
    },
  );

test('a lesson that lost the graphics starts again after the reload', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.startLesson('rvl'));
  await loseGraphics(g.page);
  assert.match(await g.page.locator('#lostAfter').innerText(), /beginnt die Übung von vorn/);
  await g.page.evaluate(() => (window.beforeReload = true));
  await g.page.click('#bLost');
  await g.page.waitForFunction(() => !window.beforeReload && window.SIM?.state === 'pause', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.lesson.id), 'rvl');
});

test('losing the graphics on the result page keeps the result readable', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute&webgpu=0');
  await g.page.click('#consentNo');
  await finished(g.page);
  await loseGraphics(g.page);
  assert.equal((await result(g.page)).verdict, 'pass');
  assert.equal(await g.page.locator('#lost').isVisible(), false);
  await g.page.click('#bMenu2');
  assert.equal(await g.page.locator('#lost').isVisible(), true);
  assert.equal(await g.page.locator('#lostAfter').isVisible(), false);
});

test('a hidden tab pauses the drive and is silent until it is shown again', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => startDrive('free'));
  await g.page.waitForFunction(() => audio?.ctx.state === 'running', null, POLL);
  const hide = (hidden) =>
    g.page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await g.page.waitForFunction(() => audio.ctx.state === 'suspended', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.state), 'pause');
  await hide(false);
  await g.page.waitForFunction(() => audio.ctx.state === 'running', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.state), 'pause', 'the learner decides when to go on');
  assert.deepEqual(g.errors, []);
});

const twoFrames = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test('a gamepad pauses the drive and goes on without pulling the handbrake', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    navigator.getGamepads = () => [pad];
    window.press = (i, on) => (buttons[i] = { pressed: on, value: on ? 1 : 0 });
  });
  await g.page.click('#consentNo');
  const press = async (i) => {
    for (const on of [true, false]) {
      await g.page.evaluate(([button, down]) => press(button, down), [i, on]);
      await twoFrames(g.page);
    }
  };
  const at = () => g.page.evaluate(() => [SIM.state, P.hand]);
  await g.page.evaluate(() => {
    startDrive('free');
    P.hand = false;
  });
  await g.page.waitForTimeout(200);
  await press(8);
  assert.deepEqual(await at(), ['pause', false]);
  await press(0);
  assert.deepEqual(await at(), ['drive', false], 'A continues and does nothing else');
  await press(0);
  assert.deepEqual(await at(), ['drive', true], 'A in the drive is the handbrake');
  assert.deepEqual(g.errors, []);
});

test(
  'the pause draws the standing picture only a few times a second and the result page not at all',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&seed=7&mute');
    await g.page.click('#consentNo');
    const drawsAgain = async () => {
      const from = await g.page.evaluate(() => SIM.frame);
      await g.page.waitForFunction((k) => SIM.frame > k, from, POLL);
    };
    const framesPerSecond = async () => {
      await g.page.waitForTimeout(300);
      await twoFrames(g.page);
      const from = await g.page.evaluate(() => [SIM.frame, performance.now()]);
      await g.page.waitForTimeout(1500);
      const to = await g.page.evaluate(() => [SIM.frame, performance.now()]);
      return ((to[0] - from[0]) * 1000) / (to[1] - from[1]);
    };
    await g.page.evaluate(() => {
      startDrive('free');
      togglePause();
    });
    await drawsAgain();
    const paused = await framesPerSecond();
    assert.ok(paused < 7, 'pause ' + paused);
    await g.page.evaluate(() => showReport({ endedEarly: true }));
    assert.equal(await framesPerSecond(), 0);
    await g.page.click('#bMenu2');
    await drawsAgain();
    assert.deepEqual(g.errors, []);
  },
);

const visitor = () => {
  localStorage.setItem('fahrsimConsent', 'no');
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  window.addEventListener('pageshow', (ev) => ev.persisted && sessionStorage.setItem('cameBack', '1'));
};

test(
  'the back button after changing the city shows a working menu, not an endless loading screen',
  ONE_TEST,
  async () => {
    const srv = await serve(undefined, 'no-cache');
    const br = await browser({ ignoreDefaultArgs: ['--disable-back-forward-cache'] });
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
      await page.click('#bTown');
      await page.click('#townList [data-town="dorf"]');
      await page.click('#bTownGo');
      await page.waitForFunction(() => !/town=hanau/.test(location.search), null, POLL);
      await ready();
      await page.goBack({ waitUntil: 'commit' }).catch(() => {});
      await page.waitForFunction(() => /town=hanau/.test(location.search), null, POLL);
      await ready();
      assert.equal(await page.evaluate(() => sessionStorage.getItem('cameBack')), '1', 'Chrome kept the old page');
      await page.click('#bSettings');
      assert.equal(await page.locator('#settings').isVisible(), true);
    } finally {
      await br.close();
      srv.close();
    }
  },
);

const noGraphics = (refusal) => {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => ({ requestAdapter: async () => null }) });
  const real = HTMLCanvasElement.prototype.getContext;
  window.refusal = refusal;
  window.allowGraphics = () => (HTMLCanvasElement.prototype.getContext = real);
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    if (!/webgl/.test(kind)) return real.call(this, kind, ...rest);
    this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror', { statusMessage: window.refusal }));
    return null;
  };
};
const failedStart = async (refusal, visit) => {
  const srv = await serve();
  const br = await browser();
  try {
    const page = await (await br.newContext({ locale: 'de-DE' })).newPage();
    const crashes = [];
    page.on('pageerror', (e) => crashes.push(String(e)));
    await page.addInitScript(visitor);
    await page.addInitScript(noGraphics, refusal);
    await page.goto(srv.url + 'drive.html?seed=7&town=hanau&mute');
    await page.waitForSelector('html.boot-fail', { timeout: 90000 });
    await visit(page);
    await page.waitForTimeout(500);
    assert.deepEqual(crashes, []);
  } finally {
    await br.close();
    srv.close();
  }
};
const said = (page) => page.locator('#bootSay .de').textContent();

test('a browser without 3D graphics is told so instead of being sent to check the connection', ONE_TEST, () =>
  failedStart('Could not create a WebGL context', async (page) => {
    assert.match(await said(page), /keine 3D-Grafik/);
    assert.match(await page.locator('#bootSay .en').textContent(), /cannot show 3D graphics/);
    assert.equal(await page.locator('#bBootReload').isVisible(), true);
  }),
);

test('a browser that blocked 3D after a graphics error is told how to go on, and when reloading helps', ONE_TEST, () =>
  failedStart('Web page caused context loss and was blocked', async (page) => {
    assert.match(await said(page), /etwa zwei Minuten.*Neu-laden-Taste deines Browsers/);
    assert.match(await page.locator('#bootSay .en').textContent(), /about two minutes.*own reload button/);
    assert.equal(await page.locator('#bBootReload').isVisible(), false, 'this button cannot help while 3D is blocked');
    await page.evaluate(() => allowGraphics());
    await page.waitForSelector('#bBootReload', POLL);
    assert.match(await said(page), /wieder freigegeben/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'bBootReload');
    await page.evaluate(() => (window.beforeReload = true));
    await page.click('#bBootReload');
    await page.waitForFunction(() => !window.beforeReload, null, POLL);
  }),
);
