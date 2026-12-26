import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser, publicAddress, GAME, POLL } from '../helpers/browser.js';
import { AGREED, FAKE } from '../helpers/analytics.js';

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

async function openStart(options = {}, query = '', address = srv.url) {
  const context = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', ...options });
  const page = await context.newPage();
  const problems = [];
  const counted = [];
  const finished = [];
  await page.route(/posthog\.com/, (r) => {
    counted.push(r.request().url());
    return r.fulfill({ contentType: 'text/javascript', body: FAKE });
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && problems.push(r.status() + ' ' + r.url()));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('requestfinished', (r) => finished.push(r));
  await page.goto(address + query);
  const downloaded = async () =>
    (await Promise.all(finished.map((r) => r.sizes()))).reduce((sum, size) => sum + size.responseBodySize, 0);
  return { page, problems, counted, downloaded, close: () => context.close() };
}

const phoneOf = (width, height) => ({ viewport: { width, height }, screen: { width, height }, hasTouch: true });
const phone = phoneOf(390, 844);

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

test('the description of the picture names the cyclist that appears, also after a change of language', async () => {
  const { page, close } = await openStart();
  const description = () => page.locator('#scenePic').getAttribute('alt');
  for (let i = 0; i < 4; i++) {
    if (i) await page.locator('#nextOne').click();
    await page.locator('#answers button').first().click();
  }
  assert.equal(await description(), 'Neben der Beifahrertür fährt ein Rad');
  await page.locator('[data-lang-pick="en"]').click();
  assert.equal(await description(), 'A cyclist is riding next to the passenger door');
  await page.locator('#askAgain').click();
  assert.doesNotMatch(await description(), /cyclist/);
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
  assert.match(await page.title(), /German driving test simulator/);
  await page.locator('[data-lang-pick="de"]').click();
  assert.match(await page.locator('h1').innerText(), /Mach deine Fehler hier/);
  assert.match(await page.title(), /Fahrprüfung im Browser üben/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fahrsim')).lang), 'de');
  await page.reload();
  assert.match(await page.locator('h1').innerText(), /Mach deine Fehler hier/);
  await close();
});

const COMPUTER_ONLY = {
  'de-DE': ['Nicht fürs Handy', 'Spiel es am Laptop oder Computer.', 'Link an den Computer schicken'],
  'en-GB': ['Not available on phones', 'Play it on a laptop or computer.', 'Send the link to your computer'],
};
const TRY_HERE = { 'de-DE': 'Hier vier Situationen testen', 'en-GB': 'Try four situations here' };

const allInView = ({ part, texts }) =>
  texts.every((text) => {
    const shown = [...document.querySelectorAll(part + ' span')].find(
      (e) => e.textContent === text && e.checkVisibility(),
    );
    const box = shown?.getBoundingClientRect();
    return !!box && box.top >= 0 && box.bottom <= innerHeight;
  });

test('a phone reads without scrolling that the game needs a computer, and again after the situations', async () => {
  for (const size of [phoneOf(375, 667), phone])
    for (const [locale, texts] of Object.entries(COMPUTER_ONLY)) {
      const { page, problems, close } = await openStart({ ...size, locale });
      assert.ok(await page.evaluate(allInView, { part: '.hero', texts: [...texts, TRY_HERE[locale]] }), locale);
      await page.getByText(TRY_HERE[locale]).tap();
      for (let i = 0; i < 4; i++) {
        await page.locator('#answers button').first().tap();
        if (i < 3) await page.locator('#nextOne').tap();
      }
      await page.waitForFunction(allInView, { part: '#askEnd', texts }, POLL);
      assert.deepEqual(problems, []);
      await close();
    }
});

test('a finger that is quick on a phone hits the answer it sees, because the page does not move under it', async () => {
  for (const size of [phoneOf(375, 667), phone]) {
    const { page, close } = await openStart(size);
    const touch = await page.context().newCDPSession(page);
    const press = async (selector) => {
      const [x, y, text] = await page.evaluate((part) => {
        const button = document.querySelector(part);
        const box = button.getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2, button.textContent];
      }, selector);
      assert.ok(y > 0 && y < size.viewport.height, `${text} is in view at once`);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(100);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction((want) => window.pressed === want, text, { polling: 20, timeout: 5000 });
    };
    await page.evaluate(() =>
      addEventListener('click', (e) => (window.pressed = e.target.closest('button, a')?.textContent), true),
    );
    await press('.hero a.here');
    await press('#answers button');
    await page.evaluate(() => {
      const { top } = document.querySelector('#nextOne').getBoundingClientRect();
      scrollBy({ top: top - innerHeight * 0.45, behavior: 'instant' });
    });
    await press('#nextOne');
    await press('#answers button');
    assert.equal(await page.locator('#answers button:disabled').count(), 2);
    assert.equal(await page.locator('#rLines li').count(), 2);
    await close();
  }
});

test('a phone gets the situations and a link to send, but no way into a drive it cannot run', async () => {
  const { page, problems, close } = await openStart(phone);
  assert.ok(await page.locator('.hero button.send').isVisible());
  await page.locator('#answers button').first().click();
  const drive = await page.evaluate(
    () =>
      [...document.querySelectorAll('a[href*="drive.html?"], a[data-play]')].filter((a) => a.checkVisibility()).length,
  );
  assert.equal(drive, 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  assert.deepEqual(problems, []);
  await close();
});

test('a phone that opens a drive link downloads no game and sends exactly that drive to the computer', async () => {
  const drive = '?seed=7&town=offenbach&city=1&route=exam&go=exam&mute';
  for (const link of [GAME + drive, drive]) {
    const { page, problems, downloaded, close } = await openStart(phone, link, publicAddress(srv.url));
    await page.waitForURL(publicAddress(srv.url) + drive, { waitUntil: 'networkidle' });
    assert.ok((await downloaded()) < 6e5, link + ' loads ' + (await downloaded()) + ' bytes');
    assert.ok(await page.getByText('Am Computer öffnet der Link direkt diese Fahrt.').isVisible());
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'share', { value: async ({ url }) => (document.title = url) }),
    );
    await page.locator('.hero button.send').click();
    assert.equal(await page.title(), publicAddress(srv.url) + GAME + drive);
    assert.deepEqual(await page.evaluate(() => window.posthog.calls.map((c) => c.e)), [
      '$pageview',
      'unsupported_device_shown',
    ]);
    assert.deepEqual(problems, []);
    await close();
  }
});

test('a phone visit is counted once, without cookies or storage, and the answers are not sent', async () => {
  const { page, close } = await openStart(phone, '', publicAddress(srv.url));
  await page.waitForFunction(() => window.posthog?.calls.length, null, POLL);
  await page.locator('#answers button').first().click();
  const { options, props, calls } = await page.evaluate(() => window.posthog);
  assert.equal(options.cookieless_mode, 'always');
  assert.equal(options.autocapture, false);
  assert.equal(options.disable_session_recording, true);
  assert.deepEqual(Object.keys(props).sort(), ['app_lang', 'app_version', 'device_type']);
  assert.deepEqual(
    calls.map((c) => c.e),
    ['$pageview'],
  );
  assert.ok(await page.getByText('Deinen Besuch zählen wir anonym').isVisible());
  await close();
});

test('a phone visit to a test server on the own computer is not counted', async () => {
  for (const address of [srv.url, srv.url.replace('127.0.0.1', 'localhost')]) {
    const { page, counted, close } = await openStart(phone, '', address);
    await page.waitForLoadState('networkidle');
    assert.ok(await page.getByText('Deinen Besuch zählen wir anonym').isVisible());
    assert.deepEqual(counted, []);
    await close();
  }
});

test('a computer visit loads no statistics on the start page, whatever was chosen before', async () => {
  const { page, counted, close } = await openStart();
  assert.ok(await page.getByText('Gezählt wird hier nichts.').isVisible());
  for (const choice of [AGREED, 'no']) {
    await page.evaluate((value) => localStorage.setItem('fahrsimConsent', value), choice);
    await page.reload({ waitUntil: 'networkidle' });
  }
  assert.deepEqual(counted, []);
  await close();
});

test('each city on the start page has a button that opens its own map', async () => {
  const { page, problems, close } = await openStart();
  const link = () => page.locator('#townGo').getAttribute('href');
  const expected = {
    offenbach: './drive.html?world=rhein-main&place=offenbach-start',
    frankfurt: './drive.html?world=rhein-main&place=frankfurt-start',
    paderborn: './drive.html?town=paderborn&city=1&route=exam',
    bamberg: './drive.html?town=bamberg&city=1&route=exam',
  };
  assert.equal(await link(), expected.offenbach, 'before the first click');
  for (const id of ['frankfurt', 'paderborn', 'bamberg', 'offenbach']) {
    await page.click(`[data-town="${id}"]`);
    assert.equal(await link(), expected[id]);
  }
  assert.deepEqual(problems, []);
  await close();
});

test('shared simulator links still open the simulator, other links stay on the start page', async () => {
  const { page, close } = await openStart({}, '?fbclid=abc');
  assert.equal(new URL(page.url()).pathname, '/');
  await page.goto(srv.url + '?town=offenbach&seed=7&mute', { waitUntil: 'commit' });
  await page.waitForURL(srv.url + GAME + '?town=offenbach&seed=7&mute', { waitUntil: 'commit' });
  await page.waitForFunction(() => /Fahrprüfung im Browser üben/.test(document.title), null, POLL);
  await close();
});
