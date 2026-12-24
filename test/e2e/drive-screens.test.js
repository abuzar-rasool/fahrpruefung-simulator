import test from 'node:test';
import assert from 'node:assert/strict';
import { mapDrawn } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';
import { FONTS, useFont } from '../helpers/fonts.js';
import { visibleTexts } from '../helpers/visible-texts.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();
const inEveryLook = async (page, check) => {
  for (const font of FONTS)
    for (const lang of ['de', 'en']) {
      await useFont(page, font);
      await page.evaluate((to) => document.querySelector(`#menu [data-lang-pick="${to}"]`).click(), lang);
      await check(`${lang}, ${font}`);
    }
  await useFont(page, FONTS[0]);
};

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
    () => APP.openStart('exam'),
    () => {
      document.getElementById('bStartBack').click();
      APP.openPractice();
    },
    () => {
      document.getElementById('bSpotBack').click();
      APP.openStart('roam');
      document.getElementById('bStartAside').click();
      document.getElementById('bStartTurn').click();
    },
  ]) {
    await g.page.evaluate(open);
    assert.deepEqual(await visibleTexts(g.page, '.de:not(:only-child)'), [], String(open));
    const shown = await g.page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(shown, german, String(open));
  }
  assert.match(await g.page.locator('#startTip').innerText(), /, heading (north|east|south|west)$/);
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
  const quick = await g.page.evaluate(async () => {
    for (const code of ['Escape', 'ArrowDown'])
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true }));
    const chosen = document.activeElement.id;
    for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
    return [chosen, document.activeElement.id];
  });
  assert.deepEqual(quick, ['bPauseRestart', 'bPauseRestart'], 'a quick choice stays');
  await g.page.keyboard.press('Escape');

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
      return [...document.querySelectorAll('#crash .row button')].filter((b) => !b.hidden).map((b) => b.id);
    }, mode);
  assert.deepEqual(await crash('free'), ['bRecover', 'bCrashEnd']);
  assert.equal((await at()).focus, 'crashT');
  for (const key of ['Escape', 'Space']) await g.page.keyboard.press(key);
  assert.equal((await at()).state, 'crash');
  await g.page.keyboard.press('Enter');
  assert.equal((await at()).state, 'drive');
  assert.deepEqual(await crash('exam'), ['bCrashEnd']);
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, document.activeElement.id]), ['report', 'repH']);
  assert.deepEqual(g.errors, []);
});

test(
  'a button chosen in the pause stays, also when the menu wanted the focus one picture before',
  ONE_TEST,
  async () => {
    const g = await game();
    const focus = await g.page.evaluate(async () => {
      document.getElementById('consentNo').click();
      startDrive('free');
      for (const code of ['Escape', 'ArrowDown'])
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true }));
      const chosen = document.activeElement.id;
      for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
      return [SIM.state, chosen, document.activeElement.id];
    });
    assert.deepEqual(focus, ['pause', 'bPauseRestart', 'bPauseRestart']);
    assert.deepEqual(g.errors, []);
  },
);

const hit = (page, type) =>
  page.evaluate((kind) => {
    startDrive('free');
    SIM.speed = 0;
    const seen = [];
    const other = { type: kind, len: 4.3, wid: 1.8, v: 0, h: P.h, parked: true, color: 0x2f6d9a, level: P.level };
    TR.veh = [];
    TR.peds = [];
    P.hand = false;
    P.v = P.sv = 50 / 3.6;
    other.x = P.x + Math.cos(P.h) * 7;
    other.z = P.z + Math.sin(P.h) * 7;
    TR.parked.push(other);
    for (let i = 0; i < 400 && SIM.state !== 'crash'; i++) {
      step(DT);
      if (seen.at(-1) !== SIM.state) seen.push(SIM.state);
      if (i % 6 === 0) render();
    }
    render();
    const dents = ACC.now.bodies.map((b) => b.dents.length);
    return { seen, dents, dark: !$('accidentDark').hidden, text: $('crashFacts').innerText };
  }, type);

test(
  'a collision shows the accident first, then the page with the speed, and driving on gives a whole car',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    const car = await hit(g.page, 'car');
    assert.deepEqual(car.seen, ['drive', 'accident', 'crash']);
    assert.deepEqual(car.dents, [1, 1]);
    assert.equal(car.dark, false);
    assert.match(car.text, /\d\d km\/h.*%/);
    await g.page.keyboard.press('Enter');
    assert.deepEqual(await g.page.evaluate(() => (render(), [SIM.state, ACC.now, !!P.wreck])), ['drive', null, false]);
    assert.deepEqual(g.errors, []);
  },
);

test('a collision with a cyclist is dark and shows no accident, and driving on ends the dark', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const rider = await hit(g.page, 'bike');
  assert.deepEqual([rider.seen.at(-1), rider.dark, rider.dents], ['crash', true, []]);
  await g.page.keyboard.press('Enter');
  assert.equal(await g.page.locator('#accidentDark').isHidden(), true);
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

test('the pause screen fits into a low window', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.evaluate(() => {
    startDrive('free');
    togglePause();
  });
  for (const [width, height] of [
    [1024, 600],
    [1280, 620],
    [1366, 650],
    [1366, 768],
  ]) {
    await g.page.setViewportSize({ width, height });
    await inEveryLook(g.page, async (look) => {
      const fit = await g.page.evaluate(() => [
        document.getElementById('pause').scrollHeight,
        Math.max(
          ...[...document.querySelectorAll('#pause .stageFoot > *')].map((el) => el.getBoundingClientRect().bottom),
        ),
      ]);
      assert.ok(fit[0] <= height && fit[1] <= height, `${width}x${height}, ${look}: ${fit}`);
    });
  }
  assert.deepEqual(g.errors, []);
});

test('a wide window shows the menus larger, and a click on the larger map hits the same street', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const share = async (width, height) => {
    await g.page.setViewportSize({ width, height });
    await g.page.click('#bRoam');
    const r = await g.page.evaluate(() => {
      const button = document.getElementById('bStartGo').getBoundingClientRect();
      const list = document.getElementById('startMain').getBoundingClientRect();
      const last = document.getElementById('bStartAside').getBoundingClientRect();
      return { size: button.height, gap: list.bottom - last.bottom, inside: last.bottom <= innerHeight };
    });
    await g.page.keyboard.press('Escape');
    return r;
  };
  const laptop = await share(1366, 768);
  const large = await share(3840, 2160);
  assert.ok(large.size >= laptop.size * 1.8, JSON.stringify([laptop, large]));
  assert.ok(large.gap < 60 && large.inside && laptop.inside, JSON.stringify([laptop, large]));

  await g.page.evaluate(() => {
    APP.openStart('roam');
    document.getElementById('bStartAside').click();
  });
  const street = async () => (await g.page.locator('#startTip').innerText()).split(',')[0];
  const streetBesideTheMiddle = async (width, height) => {
    await g.page.setViewportSize({ width, height });
    await g.page.evaluate(mapDrawn);
    const at = await g.page.evaluate(() => {
      const map = document.getElementById('startMap');
      const main = document.getElementById('startMain');
      const zoom = map.getBoundingClientRect().width / map.offsetWidth;
      const left = main.offsetLeft + main.offsetWidth + 32;
      const x = (left + map.offsetWidth - 124) / 2;
      return [(x + 110) * zoom, (map.offsetHeight / 2 - 90) * zoom];
    });
    await g.page.mouse.click(at[0], at[1]);
    return street();
  };
  const first = await street();
  const chosen = await streetBesideTheMiddle(1366, 768);
  assert.notEqual(chosen, first);
  assert.equal(await streetBesideTheMiddle(3840, 2160), chosen, 'a click on the larger map hits the same street');
  assert.deepEqual(g.errors, []);
});

test('a fault card leaves the inside mirror free in a small window', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.setViewportSize({ width: 1024, height: 600 });
  await g.page.evaluate(() => {
    startDrive('exam');
    exFault('yellow', 2, 'VB', 'Nichtbeachten des Gelblichts', 'Entered on amber');
  });
  await inEveryLook(g.page, async (look) => {
    const box = await g.page.evaluate(() => {
      const card = document.getElementById('toasts').getBoundingClientRect();
      const order = document.getElementById('instr').getBoundingClientRect();
      return { right: card.right, top: card.top, order: order.bottom };
    });
    assert.ok(box.right < 512 && box.top > box.order, `${look}: ${JSON.stringify(box)}`);
  });
  assert.deepEqual(g.errors, []);
});

test('a topic leads through several places, ends with an overview and then offers other places', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openPractice());
  const rows = await g.page.locator('#spotList .pickRow').evaluateAll((all) => all.map((row) => row.dataset.item));
  assert.equal(rows[0], 'topic:autobahn', 'topics are the first group');
  for (const row of rows) assert.match(row, /^(topic|lesson|spot):/);
  await g.page.focus('#spotList [data-item="topic:rvl"]');
  await g.page.keyboard.press('Enter');
  const session = () => g.page.evaluate(() => JSON.parse(localStorage.fahrsimLearn).lastRounds['offenbach:rvl']);
  const first = await session();
  assert.ok(first.length >= 3);
  for (let at = 0; at < first.length; at++) {
    const now = await g.page.evaluate(() => ({ state: SIM.state, id: SIM.lesson.place.id, de: SIM.lesson.de }));
    assert.deepEqual(now, { state: 'drive', id: now.id, de: `Stelle ${at + 1} von ${first.length}` });
    assert.ok(first.includes(now.id));
    await g.page.evaluate(() => {
      togglePause();
      document.getElementById('bPauseRestart').click();
    });
    assert.equal(await g.page.evaluate(() => SIM.lesson.place.id), now.id, 'a restart keeps the place');
    await g.page.evaluate(() => showReport({ endedEarly: true }));
    assert.equal(await g.page.locator('#repRound').count(), at === first.length - 1 ? 1 : 0);
    if (at < first.length - 1) await g.page.click('#bAgain');
  }
  assert.equal(await g.page.locator('#repRound li').count(), first.length);
  assert.equal(await g.page.locator('#bAgain').innerText(), 'Nochmal mit anderen Stellen');
  await g.page.click('#bAgain');
  assert.notDeepEqual((await session()).toSorted(), first.toSorted());
  assert.deepEqual(g.errors, []);
});
