import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('settings have one tab stop for the tabs, show their values and start the camera setup', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.click('#bSettings');
  const tab = () =>
    g.page.evaluate(() => ({
      focus: document.activeElement.dataset.tab,
      stops: document.querySelectorAll('#settings [role="tab"][tabindex="0"]').length,
      open: [...document.querySelectorAll('#settings .panel:not([hidden])')].map((el) => el.dataset.panel),
    }));
  assert.deepEqual(await tab(), { focus: 'drive', stops: 1, open: ['drive'] });
  await g.page.keyboard.press('ArrowUp');
  assert.deepEqual(await tab(), { focus: 'sound', stops: 1, open: ['sound'] });
  await g.page.keyboard.press('Home');
  await g.page.keyboard.press('ArrowDown');
  await g.page.keyboard.press('ArrowDown');
  assert.deepEqual(await tab(), { focus: 'view', stops: 1, open: ['view'] });

  await g.page.click('#panel-view summary');
  assert.match(await g.page.locator('label[for="oGfx"] small').innerText(), /^Gilt nach dem Neuladen der Seite$/);
  await g.page.fill('#oFov', '75');
  assert.equal(await g.page.locator('output[for="oFov"]').innerText(), '75°');
  await g.page.click('#oCam');
  assert.deepEqual(await g.page.evaluate(() => [OB.open, OB.pg, HT.starting]), [true, 'why', false]);
  await g.page.keyboard.press('Escape');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.opt.cam, document.getElementById('oCam').checked]), [
    'menu',
    false,
    false,
  ]);
  assert.deepEqual(g.errors, []);
});

test(
  'the sliders show the view of the window, and a stored seat outside the car comes back inside',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&seed=7', () =>
      localStorage.setItem('fahrsim', JSON.stringify({ seatX: -9, seatH: 9, fov: null })),
    );
    const sliders = () =>
      g.page.evaluate(() => ['oSeatX', 'oSeatH', 'oFov'].map((id) => +document.getElementById(id).value));
    assert.deepEqual(await sliders(), [-0.18, 0.14, 64]);
    assert.deepEqual(await g.page.evaluate(() => [SIM.opt.seatX, SIM.opt.seatH, SIM.opt.fov]), [-0.18, 0.14, null]);
    await g.page.setViewportSize({ width: 1600, height: 900 });
    await g.page.waitForFunction(() => +document.getElementById('oFov').value === 72, null, POLL);
    assert.deepEqual(g.errors, []);
  },
);

test('a key that is in use is only swapped after a question', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.click('#bSettings');
  await g.page.click('#settings [data-tab="keys"]');
  const map = () =>
    g.page.evaluate(() => ['indL', 'indR', 'repeat'].map((id) => INPUT.map[id].filter((k) => /^Key/.test(k))));
  const before = await map();
  const row = '#keys .setRow:has(:is([data-remap="indR"], [data-swap="indR"]))';

  await g.page.click('#keys [data-remap="indR"]');
  assert.match(await g.page.locator(row).innerText(), /Drücke eine Taste für „Blinker rechts“\./);
  await g.page.keyboard.press('Escape');
  assert.equal(await g.page.locator('#settings').isVisible(), true, 'Esc only ends the question');
  assert.deepEqual(await map(), before);

  await g.page.keyboard.press('Enter');
  await g.page.keyboard.press('KeyQ');
  assert.match(await g.page.locator(row).innerText(), /Q ist schon für „Blinker links“ belegt\./);
  assert.deepEqual(await map(), before);
  await g.page.click('#keys [data-keep="indR"]');
  assert.deepEqual(await map(), before);

  await g.page.click('#keys [data-remap="indR"]');
  await g.page.keyboard.press('KeyQ');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await map(), [before[1], before[0], before[2]]);
  assert.equal(await g.page.evaluate(() => document.activeElement.dataset.remap), 'indR');

  await g.page.click('#keys [data-remap="indR"]');
  await g.page.click('#bSetBack');
  assert.equal(await g.page.evaluate(() => SIM.remap), null, 'leaving the page ends the question');
  assert.deepEqual(g.errors, []);
});

test('a key the learner has assigned does its new job, not the built-in one', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.evaluate(() => {
    INPUT.map.brake = ['KeyC'];
    INPUT.map.horn = ['KeyP'];
    INPUT.map.wiper = ['KeyT'];
    startDrive('free');
    P.hand = false;
    P.v = P.sv = 8;
  });
  await g.page.waitForFunction(() => EX.t > 0.2, null, { timeout: 90000 });
  await g.page.keyboard.down('KeyC');
  assert.deepEqual(await g.page.evaluate(() => [P.cruise, INPUT.held.has('KeyC')]), [false, true]);
  await g.page.keyboard.up('KeyC');
  await g.page.keyboard.down('KeyP');
  await g.page.waitForFunction(() => P.horn, null, { timeout: 90000 });
  await g.page.keyboard.up('KeyP');
  await g.page.evaluate(() => exFault('yellow', 2, 'VB', 'Nichtbeachten des Gelblichts', 'Entered on amber'));
  assert.equal(await g.page.locator('#toasts kbd').count(), 0, 'the card names no key that does something else');
  await g.page.keyboard.press('KeyT');
  assert.equal(await g.page.evaluate(() => SIM.state), 'drive');
  await g.page.keyboard.press('Escape');
  assert.doesNotMatch(await g.page.locator('#pause .keyLegend').innerText(), /Tempo halten/);
  assert.deepEqual(g.errors, []);
});

test('the first driving key chooses the keys, and the settings can change and reset them', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7', () => localStorage.setItem('fahrsim', JSON.stringify({ lang: 'en' })));
  const now = () => g.page.evaluate(() => [INPUT.layout, JSON.parse(localStorage.getItem('fahrsim')).layout]);
  const chosen = () =>
    g.page.evaluate(() =>
      [...document.querySelectorAll('#layouts [aria-pressed="true"]')].map((el) => el.dataset.layout),
    );
  await g.page.click('#consentNo');
  await g.page.evaluate(() => startDrive('free', true));
  await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  await g.page.keyboard.down('ArrowUp');
  assert.deepEqual(await now(), ['arrows', 'arrows']);
  assert.equal(await g.page.evaluate(() => INPUT.held.has('ArrowUp')), true, 'the same press already drives');
  await g.page.keyboard.up('ArrowUp');
  await g.page.keyboard.press('Escape');
  await g.page.click('#bPauseSet');
  await g.page.click('#settings [data-tab="keys"]');
  assert.deepEqual(await chosen(), ['arrows']);
  await g.page.click('#layouts [data-layout="wasd"]');
  assert.deepEqual([await chosen(), await now()], [['wasd'], ['wasd', 'wasd']]);
  await g.page.click('#keys [data-remap="horn"]');
  await g.page.keyboard.press('KeyO');
  assert.deepEqual([await chosen(), (await now())[0]], [[], 'own']);
  assert.equal(await g.page.locator('#keysOwn').isVisible(), true);
  await g.page.click('#bKeysReset');
  assert.deepEqual(await now(), [null, null]);
  assert.equal(await g.page.locator('#keysOwn').isVisible(), false);
  assert.deepEqual(g.errors, []);
});
