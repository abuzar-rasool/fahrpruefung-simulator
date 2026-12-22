import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

const visibleTexts = (page, selector) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.textContent.trim())
        .map((el) => el.textContent.trim()),
    selector,
  );

test('switching to English during a drive leaves no German text in the menus', ONE_TEST, async () => {
  const g = await game();
  const german = /Probeprüfung|Üben|Übung|Straße|Klicke|Fehler|Strecke|Weiter|Zurück/;
  await g.page.click('#consentNo');
  await g.page.evaluate(() => {
    startDrive('exam');
    for (let i = 0; i < 60; i++) step(DT);
    togglePause();
  });
  await g.page.click('#bPauseSet');
  await g.page.click('#settings [data-tab="sound"]');
  await g.page.selectOption('#oLang', 'en');
  for (const open of [
    () => {},
    () => document.getElementById('bSetBack').click(),
    () => toMenu(),
    () => document.getElementById('bTown').click(),
    () => {
      document.getElementById('bTownBack').click();
      APP.openFreePicker();
    },
  ]) {
    await g.page.evaluate(open);
    assert.deepEqual(await visibleTexts(g.page, '.de:not(:only-child)'), [], String(open));
    const shown = await g.page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(shown, german, String(open));
  }
  assert.equal(await g.page.locator('#spotMapTip').innerText(), 'Or click a street.');
  assert.deepEqual(g.errors, []);
});

test('a touch device sees no key names in the menus', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&phone');
  const keys = () => visibleTexts(g.page, 'kbd, .keyLegend');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => {
    document.documentElement.classList.add('touch');
    startDrive('free');
    togglePause();
  });
  assert.deepEqual(await keys(), []);
  await g.page.evaluate(() => {
    document.getElementById('bPauseSet').click();
    document.querySelector('#settings [data-tab="aids"]').click();
  });
  assert.deepEqual(await keys(), []);
  await g.page.evaluate(() => {
    toMenu();
    document.getElementById('bHelp').click();
  });
  assert.deepEqual(await keys(), []);
  assert.deepEqual(g.errors, []);
});

test('pause, tip and crash screens take the focus, keep it and give the drive back clean', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const at = () =>
    g.page.evaluate(() => ({
      state: SIM.state,
      focus: document.activeElement.id,
      inert: document.getElementById('drive').inert,
      held: INPUT.held.size,
    }));
  await g.page.evaluate(() => {
    startDrive('free');
    for (let i = 0; i < 30; i++) step(DT);
  });

  await g.page.keyboard.press('Escape');
  assert.deepEqual(await at(), { state: 'pause', focus: 'bResume', inert: true, held: 0 });
  await g.page.keyboard.press('ArrowDown');
  assert.equal((await at()).focus, 'bPauseRestart');
  await g.page.keyboard.press('Escape');
  assert.deepEqual(await at(), { state: 'drive', focus: '', inert: false, held: 0 });

  const tip = () =>
    g.page.evaluate(() => tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'Zu schnell (§ 3 StVO)', en: 'Too fast' }));
  await g.page.keyboard.down('ArrowUp');
  for (const key of ['Enter', 'Escape']) {
    await tip();
    assert.deepEqual(await at(), { state: 'tip', focus: 'tipT', inert: true, held: 0 });
    assert.equal(await g.page.locator('#tipDe').textContent(), 'Zu schnell (§ 3 StVO)');
    await g.page.keyboard.press(key);
    assert.equal((await at()).state, 'drive', key);
  }
  await g.page.keyboard.up('ArrowUp');
  await tip();
  await g.page.keyboard.press('Tab');
  await g.page.keyboard.press('Tab');
  assert.equal((await at()).focus, 'bTipOff');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.opt.fb]), ['drive', 'subtle']);

  const crash = (mode) =>
    g.page.evaluate((m) => {
      startDrive(m);
      EX.crash = { de: 'Zusammenstoß', en: 'Collision' };
      step(DT);
      return [...document.querySelectorAll('#crash .row button')].map((b) => b.id);
    }, mode);
  assert.deepEqual(await crash('free'), ['bRecover', 'bCrashEnd']);
  assert.equal((await at()).focus, 'crashT');
  for (const key of ['Escape', 'Space']) await g.page.keyboard.press(key);
  assert.equal((await at()).state, 'crash');
  await g.page.keyboard.press('Enter');
  assert.equal((await at()).state, 'drive');
  assert.deepEqual(await crash('exam'), ['bCrashEnd', 'bRecover']);
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, document.activeElement.id]), ['report', 'repH']);
  assert.deepEqual(g.errors, []);
});

test('leaving a menu page returns the focus to the button that opened it', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  for (const [open, screen] of [
    ['bTown', 'town'],
    ['bSettings', 'settings'],
    ['bHelp', 'help'],
  ]) {
    await g.page.focus('#' + open);
    await g.page.keyboard.press('Enter');
    assert.equal(await g.page.locator('#' + screen).isVisible(), true, screen);
    assert.equal(
      await g.page.evaluate((id) => document.getElementById(id).contains(document.activeElement), screen),
      true,
      screen + ' has the focus',
    );
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.evaluate(() => document.activeElement.id), open);
  }
  assert.deepEqual(g.errors, []);
});

test('the practice list is worked with keys, and its start button fits into 1280 × 720', ONE_TEST, async () => {
  const g = await game();
  await g.page.setViewportSize({ width: 1280, height: 720 });
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker());
  const box = await g.page.locator('#spotGoBtn').boundingBox();
  assert.ok(box.y > 0 && box.y + box.height <= 720, JSON.stringify(box));
  const at = () =>
    g.page.evaluate(() => ({
      focus: document.activeElement.dataset.item,
      checked: [...document.querySelectorAll('#spotList [aria-checked="true"]')].map((el) => el.dataset.item),
    }));
  const first = await at();
  assert.deepEqual(first.checked, [first.focus]);
  await g.page.keyboard.press('ArrowDown');
  const second = await at();
  assert.notEqual(second.focus, first.focus);
  assert.deepEqual(second.checked, [second.focus]);

  await g.page.click('#spotList [data-item="lesson:rvl"]');
  assert.equal(await g.page.evaluate(() => SIM.state), 'menu', 'a click only selects');
  await g.page.click('#spotMap');
  assert.match(await g.page.locator('#spotMapTip').innerText(), /^Eigener Startort/);
  assert.deepEqual((await at()).checked, []);
  await g.page.focus('#spotList [data-item="lesson:rvl"]');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.lesson.id]), ['drive', 'rvl']);
  assert.deepEqual(g.errors, []);
});
