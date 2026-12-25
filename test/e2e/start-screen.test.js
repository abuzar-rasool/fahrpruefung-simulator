import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL, mapDrawn } from '../helpers/browser.js';
import { FONTS, useFont } from '../helpers/fonts.js';
import { addMadeUpCity } from '../helpers/made-up-city.js';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();
const gameWithoutStreet = gameSuite(undefined, { picture: false });
const SETTLE_MS = 10000;
const WINDOWS = [
  [1366, 650],
  [1280, 600],
  [1920, 1080],
  [720, 900],
  [390, 780],
  [844, 390],
  [640, 384],
];
const OVER_THE_MAP = ['#startMain', '#startTip', '#bStartTurn', '#startView .mapZoom', '#startOsm', '#bStartBack'];

function recordStartMap() {
  const onMap = (g) => g.canvas.id === 'startMap';
  const proto = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText, arc } = proto;
  const onScreen = (g, x, y) => {
    const box = g.canvas.getBoundingClientRect();
    const at = g.getTransform().transformPoint({ x, y });
    return [box.left + (at.x / g.canvas.width) * box.width, box.top + (at.y / g.canvas.height) * box.height];
  };
  const drawn = { names: [], points: [] };
  window.startMapDrawn = drawn;
  proto.clearRect = function (...args) {
    if (onMap(this)) Object.assign(drawn, { names: [], points: [] });
    return clearRect.apply(this, args);
  };
  proto.arc = function (x, y, ...rest) {
    if (onMap(this)) drawn.points.push(onScreen(this, x, y));
    return arc.call(this, x, y, ...rest);
  };
  proto.fillText = function (text, x, y) {
    if (onMap(this) && text.length > 1) {
      const half = this.measureText(text).width / 2;
      const high = parseFloat(this.font.match(/([\d.]+)px/)[1]) / 2;
      const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => onScreen(this, x + a * half, y + b * high)));
      drawn.names.push({ text, corners });
    }
    return fillText.call(this, text, x, y);
  };
}

function unreadableNames({ over, centres, chosen }) {
  const { names, points } = window.startMapDrawn;
  const boxOf = (id) => document.querySelector(id).getBoundingClientRect();
  const map = boxOf('#startMap');
  const covers = over.map((id) => [id, boxOf(id)]).filter(([, { width }]) => width);
  const wrong = [];
  for (const { text, corners } of names) {
    const [xs, ys] = [0, 1].map((i) => corners.map((corner) => corner[i]));
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (left < map.left || right > map.right || top < map.top || bottom > map.bottom) wrong.push(text + ' is cut');
    for (const [id, box] of covers)
      if (left < box.right && right > box.left && top < box.bottom && bottom > box.top)
        wrong.push(text + ' is under ' + id);
    if (!centres.includes(text)) continue;
    const near = points.filter(([x, y]) => x > left - 30 && x < right + 30 && y > top - 30 && y < bottom + 30);
    if (!near.length) wrong.push(text + ' has no point');
    if (near.some(([x, y]) => x > left && x < right && y > top && y < bottom)) wrong.push(text + ' hides a point');
  }
  const texts = names.map(({ text }) => text);
  if (!texts.length || (chosen && !texts.includes(chosen))) {
    const places = [['#startMap', map], ...covers].map(([id, { left, top, right, bottom }]) => [
      id,
      left,
      top,
      right,
      bottom,
    ]);
    wrong.push(
      `no name for ${chosen || 'the start'}, only [${texts}], points [${points.join(' and ')}], ${places.join(' ')}`,
    );
  }
  return { wrong, count: names.length };
}

async function namesOf({ page, errors }, where, centres = [], chosen = '') {
  const until = Date.now() + SETTLE_MS;
  for (;;) {
    await page.evaluate(mapDrawn);
    const seen = await page.evaluate(unreadableNames, { over: OVER_THE_MAP, centres, chosen });
    if (!seen.wrong.length) return seen.count;
    assert.ok(Date.now() < until, [where, ...seen.wrong, ...errors].join('; '));
  }
}

test(
  'free roam asks for the city, the mock test for city and test centre, practice for an exercise',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&mute&town=offenbach-city&route=exam');
    await g.page.click('#consentNo');
    await g.page.click('#bSkipOnboard');
    const title = () => g.page.locator('#startT').innerText();
    const rows = () =>
      g.page.locator('#startList > .pickRow').evaluateAll((all) => all.map((row) => row.dataset.start));
    const go = () => g.page.locator('#bStartGo').innerText();
    const hints = () => g.page.locator('#startHints').isVisible();
    await g.page.click('#bRoam');
    assert.equal(await title(), 'Wo möchtest du fahren?');
    assert.deepEqual(await rows(), ['city:offenbach', 'city:bamberg', 'city:frankfurt', 'city:paderborn']);
    assert.equal(await g.page.evaluate(() => document.activeElement.dataset.start), 'city:offenbach');
    assert.equal(await go(), 'In Offenbach losfahren');
    assert.equal(await hints(), false);
    await g.page.click('#bStartBack');

    await g.page.click('#bExam');
    assert.equal(await go(), 'Probeprüfung in Offenbach starten');
    assert.equal(await hints(), true, 'one test centre: the test starts right here');
    assert.equal(await g.page.locator('#startHints').isChecked(), true, 'a new player gets hints the first time');
    await g.page.click('#startList [data-start="city:frankfurt"]');
    assert.equal(await go(), 'Probeprüfung in Frankfurt starten');
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.locator('#menu').isVisible(), true);

    await g.page.click('#bPractice');
    assert.equal(await g.page.locator('#spotT').innerText(), 'Was möchtest du üben?');
    const items = await g.page.locator('#spotList .pickRow').evaluateAll((all) => all.map((row) => row.dataset.item));
    for (const item of items) assert.match(item, /^(topic|lesson|spot):/);
    assert.ok(!items.includes('spot:roam'));
    assert.equal(await g.page.locator('#spotNear').innerText(), 'TÜV Offenbach');
    await g.page.click('#bSpotPlace');
    assert.equal(await go(), 'In Offenbach üben');
    await g.page.click('#bStartGo');
    assert.equal(await g.page.locator('#spotT').isVisible(), true);
    assert.deepEqual(g.errors, []);
  },
);

test('for a street where nobody can start, the button says that the drive begins nearby', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=paderborn&city=1');
  await g.page.click('#consentNo');
  await g.page.click('#bSkipOnboard');
  await g.page.click('#bRoam');
  await g.page.click('#bStartAside');
  await g.page.fill('#startQ', 'Almehof');
  assert.equal(await g.page.locator('#startList [aria-checked="true"] strong').innerText(), 'Almehof');
  assert.equal(await g.page.locator('#bStartGo').innerText(), 'In der Nähe von Almehof losfahren');
  assert.deepEqual(g.errors, []);
});

test(
  'the start map finds a district or a street by name, and the button says where the drive begins',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&mute&world=rhein-main&place=tuev-offenbach');
    await g.page.click('#consentNo');
    await g.page.click('#bSkipOnboard');
    await g.page.click('#bRoam');
    await g.page.click('#bStartAside');
    const go = () => g.page.locator('#bStartGo').innerText();
    const chosen = () => g.page.locator('#startList [aria-checked="true"] strong').innerText();
    const district = await g.page.evaluate(() => realTown().areas[0][0]);
    const street = 'Isenburger Straße';
    const long = 'Franziusstraße';
    const first = await chosen();
    assert.equal(await go(), `Ab ${first} losfahren`, 'a place is chosen from the beginning');
    assert.equal(await g.page.evaluate(() => document.activeElement.id), 'bStartGo');
    await g.page.fill('#startQ', district.toUpperCase());
    assert.deepEqual([await chosen(), await go()], [district, `Ab ${district} losfahren`]);
    await g.page.fill('#startQ', long.replace(/straße$/, 'str'));
    assert.deepEqual([await chosen(), await go()], [long, `Ab ${long} losfahren`]);
    await g.page.fill('#startQ', street.replace(/Straße$/, 'Str'));
    assert.deepEqual([await chosen(), await go()], [street, `Ab ${street} losfahren`]);
    await g.page.fill('#startQ', 'zzzz');
    assert.equal(await g.page.locator('#startList').innerText(), 'Hier nichts gefunden.');
    await g.page.keyboard.press('Enter');
    assert.equal(await g.page.evaluate(() => SIM.state), 'menu', 'Enter does not start somewhere else');
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.locator('#startQ').inputValue(), '', 'Escape clears the search first');
    assert.equal(await chosen(), street, 'the last choice stays');
    await g.page.click('#startList .pickRow >> nth=2');
    const name = await chosen();
    assert.equal(await go(), `Ab ${name} losfahren`);
    await g.page.keyboard.press('ArrowDown');
    assert.notEqual(await chosen(), name, 'the arrow keys go through the list');
    await g.page.fill('#startQ', street);
    await g.page.keyboard.press('Enter');
    await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
    assert.deepEqual(await g.page.evaluate(() => [SIM.state, EX.roam, P.e.street]), ['drive', true, street]);
    assert.deepEqual(g.errors, []);
  },
);

test('a city with several test centres asks for one of them, on the map or in the list', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.click('#bSkipOnboard');
  await g.page.evaluate(addMadeUpCity);
  const text = (id) => g.page.locator(id).innerText();
  const chosen = () => g.page.locator('#startList [aria-checked="true"]').getAttribute('data-start');
  await g.page.click('#bExam');
  await g.page.click('#startList [data-start="city:muster"]');
  assert.equal(await text('#bStartGo'), 'Prüfstelle in Muster wählen');
  assert.equal(await g.page.locator('#startHints').isVisible(), false);
  await g.page.click('#bStartGo');
  assert.equal(await text('#startT'), 'Wo beginnt deine Prüfung?');
  assert.equal(await g.page.locator('#startList .pickRow').count(), 3);
  assert.equal(await chosen(), 'centre:muster-1', 'one is chosen already');
  assert.equal(await g.page.locator('#startHints').isVisible(), true);
  await g.page.keyboard.press('Escape');
  assert.equal(await text('#startT'), 'Wo fährst du die Prüfung?', 'one step back');
  await g.page.click('#bStartGo');
  await g.page.click('#startList [data-start="centre:muster-3"]');
  assert.equal(await text('#bStartGo'), 'Probeprüfung starten');
  await g.page.click('#startHints');
  await g.page.click('#bStartGo');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.mode, SIM.opt.place]), ['drive', 'exam', 'muster-3']);
  await g.page.evaluate(() => toMenu());
  await g.page.click('#bExam');
  assert.equal(
    await chosen(),
    'centre:muster-3',
    'the next mock test offers the same centre without asking for the city',
  );
  assert.equal(await text('#bStartAside'), 'Andere Stadt wählen');
  await g.page.click('#bStartAside');
  assert.equal(await chosen(), 'city:muster');
  assert.deepEqual(g.errors, []);
});

test('one search finds the cities to drive in and tells which towns are missing', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  const loaded = () => g.requests.filter((url) => /german-towns|germany-outline/.test(url)).length;
  assert.equal(loaded(), 0, 'the home screen loads no map of Germany');
  await g.page.click('#bRoam');
  await g.page.waitForFunction(() => document.querySelector('.gLand.drawn'));
  assert.equal(loaded(), 2);
  const chosen = () => g.page.locator('#startList [aria-checked="true"]').getAttribute('data-start');
  const go = () => g.page.locator('#bStartGo').innerText();
  const onMap = () => g.page.locator('.gPin.on b').allInnerTexts();
  const row = () => g.page.locator('#startList .pickRow').first().innerText();

  await g.page.fill('#startQ', 'fra');
  assert.deepEqual(
    [await chosen(), await go(), await onMap()],
    ['city:frankfurt', 'In Frankfurt losfahren', ['Frankfurt']],
  );
  await g.page.fill('#startQ', 'Munich');
  assert.match(await row(), /^München\s+Noch nicht verfügbar · Bayern$/);
  assert.deepEqual([await go(), await onMap()], ['Solange in Bamberg fahren', ['München']]);
  await g.page.keyboard.press('Enter');
  assert.deepEqual(
    await g.page.evaluate(() => [SIM.state, document.activeElement.id]),
    ['menu', 'bStartGo'],
    'Enter only leads to the button',
  );
  await g.page.fill('#startQ', 'Paris');
  assert.equal(await g.page.locator('#startList').innerText(), 'Wir ergänzen nur Städte in Deutschland.');
  assert.equal(await go(), 'In Offenbach losfahren');
  await g.page.keyboard.press('Escape');
  assert.equal(await g.page.locator('#startQ').inputValue(), '', 'Escape clears the search first');
  assert.equal(await g.page.locator('#start').isVisible(), true);

  const at = async (id) => {
    const box = await g.page.locator(`.gPin[data-pin="${id}"] i`).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  await g.page.mouse.click(...(await at('frankfurt')));
  assert.equal(await chosen(), 'city:frankfurt', 'a glowing city on the map');
  const land = await g.page.locator('.gLand').boundingBox();
  await g.page.mouse.click(land.x + land.width * 0.814, land.y + land.height * 0.328);
  assert.deepEqual([await g.page.locator('#startQ').inputValue(), await onMap()], ['Berlin', ['Berlin']], 'a dark one');
  await g.page.mouse.click(...(await at('offenbach')));
  assert.deepEqual([await g.page.locator('#startQ').inputValue(), await chosen()], ['', 'city:offenbach']);
  assert.deepEqual(g.errors, []);
});

test('the map of the places is large, and the buttons fit into every window', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => {
    APP.openStart('roam');
    document.getElementById('bStartAside').click();
  });
  for (const [width, height] of [
    [1280, 650],
    [1366, 768],
    [1920, 1080],
    [720, 900],
    [390, 780],
    [844, 390],
    [640, 384],
  ]) {
    await g.page.setViewportSize({ width, height });
    await g.page.waitForTimeout(200);
    const [map, turn, go, main] = await Promise.all(
      ['#startMap', '#bStartTurn', '#bStartGo', '#startMain'].map((id) => g.page.locator(id).boundingBox()),
    );
    const size = width + '×' + height;
    assert.ok(map.width > width * 0.45 && map.height > height * 0.24, `${size}: the map is ${JSON.stringify(map)}`);
    assert.ok(map.width === width || main.y >= map.y + map.height, `${size}: the menu lies over the map`);
    for (const box of [map, turn, go]) {
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${size}: ${JSON.stringify(box)}`);
      assert.ok(box.y >= 0 && box.y + box.height <= height, `${size}: ${JSON.stringify(box)}`);
    }
    assert.ok(
      turn.x >= go.x + go.width || turn.y >= go.y + go.height || turn.y + turn.height <= go.y,
      size + ': the buttons lie side by side',
    );
  }
  assert.deepEqual(g.errors, []);
});

test('after a topic that followed a free drive, "choose another exercise" offers an exercise', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openStart('roam'));
  await g.page.click('#bStartGo');
  await g.page.evaluate(() => {
    APP.startTopic('roundabout');
    togglePause();
    document.getElementById('bEnd').click();
    document.getElementById('bRepAlt').dataset.act = 'choose';
  });
  await g.page.waitForTimeout(1000);
  await g.page.click('#bRepAlt');
  assert.match(await g.page.locator('#spotList [aria-checked="true"]').getAttribute('data-item'), /^(topic|lesson):/);
  assert.deepEqual(g.errors, []);
});

async function namedMap() {
  const g = await gameWithoutStreet('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.emulateMedia({ reducedMotion: 'reduce' });
  await g.page.click('#consentNo');
  await g.page.evaluate(recordStartMap);
  await g.page.evaluate(addMadeUpCity);
  return g;
}

async function inEveryWindow(page, open, look) {
  for (const lang of ['de', 'en'])
    for (const font of FONTS) {
      await useFont(page, font);
      await page.evaluate((to) => {
        const choice = document.getElementById('oLang');
        choice.value = to;
        choice.dispatchEvent(new Event('change', { bubbles: true }));
      }, lang);
      await page.evaluate(open);
      for (const [width, height] of WINDOWS) {
        await page.setViewportSize({ width, height });
        await look(`${lang}, ${width} × ${height}, ${font}`);
      }
    }
}

test(
  'the name of a test centre can be read whole, with its point, in every window and language',
  ONE_TEST,
  async () => {
    const g = await namedMap();
    const centres = await g.page.evaluate(() =>
      PLACES.filter(({ city, testCentre }) => city === 'muster' && testCentre).map(({ id, de }) => [id, de]),
    );
    const all = centres.map(([, name]) => name);
    const open = () => {
      APP.openStart('exam');
      document.querySelector('#startList [data-start="city:muster"]').click();
      document.getElementById('bStartGo').click();
    };
    await inEveryWindow(g.page, open, async (where) => {
      for (const [id, name] of centres) {
        await g.page.evaluate((key) => document.querySelector(`#startList [data-start="centre:${key}"]`).click(), id);
        await namesOf(g, `${where}, ${name}`, all, name);
      }
    });
    assert.deepEqual(g.errors, []);
  },
);

test('no district, place or street name on the start map is cut or covered', ONE_TEST, async () => {
  const g = await namedMap();
  let named = 0;
  const open = () => {
    APP.openStart('roam');
    document.getElementById('bStartAside').click();
  };
  await inEveryWindow(g.page, open, async (where) => {
    for (const zoom of ['bStartOut', 'bStartIn', 'bStartIn']) {
      await g.page.evaluate((id) => document.getElementById(id).click(), zoom);
      named += await namesOf(g, `${where}, ${zoom}`);
    }
  });
  assert.ok(named > 400, 'the map of the city has names: ' + named);
  assert.deepEqual(g.errors, []);
});
