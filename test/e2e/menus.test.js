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
