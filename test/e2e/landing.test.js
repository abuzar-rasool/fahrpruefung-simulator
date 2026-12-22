import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser } from '../helpers/browser.js';

const START = 'landing.html';
let srv;
let br;
test.before(async () => {
  srv = await serve();
  br = await browser();
});
test.after(async () => {
  await br.close();
  srv.close();
});

async function openStart(options = {}, query = '') {
  const context = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && problems.push(r.status() + ' ' + r.url()));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(srv.url + START + query);
  return { page, problems, close: () => context.close() };
}

const phone = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true };

test('the four situations fill the receipt and end with the way into the car', async () => {
  const { page, problems, close } = await openStart();
  for (let i = 0; i < 4; i++) {
    await page.locator('#answers button').first().click();
    assert.equal(await page.locator('#rLines li').count(), i + 1);
    assert.match(await page.locator('#verdict').innerText(), /^(Richtig|Das wäre ein Fehler)\./);
    if (i < 3) await page.locator('#nextOne').click();
  }
  assert.match(await page.locator('#rEnd').innerText(), /Vielen Dank für deine Fehler!/);
  assert.ok(await page.locator('#askEnd a.go').isVisible());
  await page.locator('#askAgain').click();
  assert.equal(await page.locator('#rEnd').innerText(), '');
  assert.equal(await page.locator('#answers button:enabled').count(), 2);
  assert.deepEqual(problems, []);
  await close();
});

test('turning the head to the right finds the cyclist', async () => {
  const { page, problems, close } = await openStart();
  await page.locator('#lookRange').focus();
  await page.keyboard.press('End');
  assert.match(await page.locator('#lookFound').innerText(), /Da ist es/);
  assert.match(await page.locator('#lookPic').getAttribute('src'), /look\/20\.webp$/);
  assert.deepEqual(problems, []);
  await close();
});

test('the start page follows the browser language and remembers a choice for the simulator', async () => {
  const { page, close } = await openStart({ locale: 'en-GB' });
  assert.match(await page.locator('h1').innerText(), /Make your mistakes here/);
  await page.locator('[data-lang-pick="de"]').click();
  assert.match(await page.locator('h1').innerText(), /Mach deine Fehler hier/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fahrsim')).lang), 'de');
  await page.reload();
  assert.match(await page.locator('h1').innerText(), /Mach deine Fehler hier/);
  await close();
});

test('a phone gets the situations and a link to send, but no way into a drive it cannot run', async () => {
  const { page, problems, close } = await openStart(phone);
  assert.ok(await page.locator('.hero button.send').isVisible());
  await page.locator('#answers button').first().click();
  const drive = await page.evaluate(
    () => [...document.querySelectorAll('a[href*="town="], a[data-play]')].filter((a) => a.checkVisibility()).length,
  );
  assert.equal(drive, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual(problems, []);
  await close();
});
