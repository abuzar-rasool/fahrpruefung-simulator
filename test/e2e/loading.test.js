import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.ok(!g.requests.some((url) => /place-(?!frankfurt\.)/.test(url)), 'only one picture is downloaded');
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
