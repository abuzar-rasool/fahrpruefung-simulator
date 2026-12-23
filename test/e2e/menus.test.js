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

const returningPlayer = () => {
  localStorage.setItem('fahrsimConsent', 'no');
  localStorage.setItem(
    'fahrsimLearn',
    JSON.stringify({ v: 1, onboardingDone: true, lastFaultCode: 'sh', lastFaultLesson: 'pull-out' }),
  );
};

test('the home screen marks neither free roam nor the mock test, and keys reach every choice', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute', returningPlayer);
  const focus = () => g.page.evaluate(() => document.activeElement.id);
  const look = (id) =>
    g.page.locator(id).evaluate((el) => {
      const { width, height } = el.getBoundingClientRect();
      const { backgroundColor, borderColor, color, font, outlineColor, outlineStyle } = getComputedStyle(el);
      const ring = outlineStyle !== 'none' && outlineColor !== 'rgba(0, 0, 0, 0)';
      const title = getComputedStyle(el.querySelector('strong')).font;
      return { width, height, backgroundColor, borderColor, color, font, title, ring };
    });
  const place = (id) => g.page.locator(id).boundingBox();

  await g.page.evaluate(() => toMenu());
  await g.page.waitForFunction(() => document.activeElement.id === 'bRoam');
  assert.deepEqual(await look('#bRoam'), await look('#bExam'));
  assert.equal((await look('#bRoam')).ring, false);
  assert.equal((await place('#bRoam')).y, (await place('#bExam')).y, 'side by side');
  assert.ok((await place('#bPractice')).y > (await place('#bExam')).y);
  assert.deepEqual(await visibleTexts(g.page, '#bContinue, #bSkipOnboard'), []);

  await g.page.keyboard.press('ArrowRight');
  assert.deepEqual([await focus(), (await look('#bRoam')).ring], ['bRoam', true], 'the first key shows the place');
  for (const id of ['bExam', 'bPractice', 'bLesson']) {
    await g.page.keyboard.press('ArrowDown');
    assert.equal(await focus(), id);
  }

  await g.page.setViewportSize({ width: 520, height: 760 });
  const [roam, exam] = [await place('#bRoam'), await place('#bExam')];
  assert.deepEqual([roam.x, roam.width, roam.height], [exam.x, exam.width, exam.height]);
  assert.ok(exam.y >= roam.y + roam.height, 'one below the other');
  assert.ok(roam.x >= 0 && roam.x + roam.width <= 520);

  await g.page.focus('#bExam');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.mode]), ['drive', 'exam']);

  await g.page.keyboard.press('Escape');
  await g.page.click('#bMenu');
  await g.page.waitForFunction(() => document.activeElement.id === 'bRoam');
  assert.equal((await look('#bRoam')).ring, false, 'back with the mouse, nothing is marked either');
  assert.deepEqual(g.errors, []);
});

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
      APP.openFreePicker({ practise: true });
    },
    () => {
      document.getElementById('bSpotBack').click();
      APP.openFreePicker();
    },
  ]) {
    await g.page.evaluate(open);
    assert.deepEqual(await visibleTexts(g.page, '.de:not(:only-child)'), [], String(open));
    const shown = await g.page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(shown, german, String(open));
  }
  assert.match(await g.page.locator('#spotMapTip').innerText(), /, heading (north|east|south|west)$/);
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
  await g.page.evaluate(() => APP.openFreePicker({ practise: true }));
  const box = await g.page.locator('#spotGoBtn').boundingBox();
  assert.ok(box.y > 0 && box.y + box.height <= 720, JSON.stringify(box));
  const at = () =>
    g.page.evaluate(() => ({
      focus: document.activeElement.dataset.item,
      checked: [...document.querySelectorAll('#spotList [aria-checked="true"]')].map((el) => el.dataset.item),
    }));
  const first = await at();
  assert.match(first.focus, /^(topic|lesson):/);
  assert.deepEqual(first.checked, [first.focus]);
  await g.page.keyboard.press('ArrowDown');
  const second = await at();
  assert.notEqual(second.focus, first.focus);
  assert.deepEqual(second.checked, [second.focus]);

  await g.page.click('#spotList [data-item="lesson:rvl"]');
  assert.equal(await g.page.evaluate(() => SIM.state), 'menu', 'a click only selects');
  await g.page.click('#spotMap');
  assert.match(await g.page.locator('#spotMapTip').innerText(), /, Richtung /);
  assert.deepEqual((await at()).checked, ['spot:roam'], 'a click on the map chooses free roam');
  await g.page.focus('#spotList [data-item="lesson:rvl"]');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.lesson.id]), ['drive', 'rvl']);
  assert.deepEqual(g.errors, []);
});

test('the city list shows a place before it is chosen, and only Enter or the button chooses it', ONE_TEST, async () => {
  const g = await game();
  await g.page.setViewportSize({ width: 1280, height: 720 });
  await g.page.click('#consentNo');
  await g.page.click('#bTown');
  const at = () =>
    g.page.evaluate(() => ({
      focus: document.activeElement.dataset.town,
      checked: [...document.querySelectorAll('#townList [aria-checked="true"]')].map((el) => el.dataset.town),
      picture: document.getElementById('townView').dataset.pic,
      saved: SIM.opt.town,
    }));
  const box = await g.page.locator('#bTownGo').boundingBox();
  assert.ok(box.y > 0 && box.y + box.height <= 720, JSON.stringify(box));
  const first = await at();
  assert.deepEqual([first.checked, first.focus], [['auto'], 'auto']);
  await g.page.keyboard.press('ArrowDown');
  assert.equal((await at()).focus, 'offenbach-city', 'the arrows go round');
  await g.page.keyboard.press('ArrowDown');
  assert.deepEqual(await at(), {
    focus: 'frankfurt-kalbach-city',
    checked: ['frankfurt-kalbach-city'],
    picture: './brand/place-frankfurt-kalbach.webp',
    saved: first.saved,
  });
  await g.page.keyboard.press('Escape');
  assert.deepEqual(await g.page.evaluate(() => [SIM.opt.town, document.activeElement.id]), [first.saved, 'bTown']);

  await g.page.click('#bTown');
  assert.deepEqual((await at()).checked, first.checked, 'a list that was left shows the real choice again');
  assert.equal(await g.page.locator('#townMore').getAttribute('open'), '', 'the list with the choice is open');
  await g.page.click('#townList [data-town="hanau"]');
  assert.equal((await at()).saved, first.saved, 'a click only selects');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.opt.town, document.getElementById('town').hidden]), [
    'hanau',
    true,
  ]);
  assert.deepEqual(g.errors, []);
});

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

test('in a narrow window the main button never covers a row of the list', ONE_TEST, async () => {
  const g = await game();
  await g.page.setViewportSize({ width: 720, height: 900 });
  await g.page.click('#consentNo');
  const gap = (list, button) =>
    g.page.evaluate(
      ([a, b]) => {
        const rows = [...document.querySelectorAll(a)].filter((el) => el.getClientRects().length);
        const end = Math.max(...rows.map((el) => el.getBoundingClientRect().bottom));
        return document.querySelector(b).getBoundingClientRect().top - end;
      },
      [list, button],
    );
  await g.page.click('#bTown');
  assert.ok((await gap('#townList .pickRow, #townMore', '#bTownGo')) >= 0);
  await g.page.keyboard.press('Escape');
  await g.page.evaluate(() => APP.openFreePicker({ practise: true }));
  assert.ok((await gap('#spotList .pickRow', '#spotGoBtn')) >= 0);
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
  await g.page.waitForFunction(() => P.horn, null, { timeout: 5000 });
  await g.page.keyboard.up('KeyP');
  await g.page.evaluate(() => exFault('yellow', 2, 'VB', 'Nichtbeachten des Gelblichts', 'Entered on amber'));
  assert.equal(await g.page.locator('#toasts kbd').count(), 0, 'the card names no key that does something else');
  await g.page.keyboard.press('KeyT');
  assert.equal(await g.page.evaluate(() => SIM.state), 'drive');
  await g.page.keyboard.press('Escape');
  assert.doesNotMatch(await g.page.locator('#pause .keyLegend').innerText(), /Tempo halten/);
  assert.deepEqual(g.errors, []);
});

test('the pause screen fits into a low window and a wide one shows the menus larger', ONE_TEST, async () => {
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
    const fit = await g.page.evaluate(() => [
      document.getElementById('pause').scrollHeight,
      Math.max(
        ...[...document.querySelectorAll('#pause .stageFoot > *')].map((el) => el.getBoundingClientRect().bottom),
      ),
    ]);
    assert.ok(fit[0] <= height && fit[1] <= height, width + 'x' + height + ' ' + fit);
  }
  await g.page.evaluate(() => toMenu());
  const share = async (width, height) => {
    await g.page.setViewportSize({ width, height });
    await g.page.click('#bTown');
    const r = await g.page.evaluate(() => {
      const button = document.getElementById('bTownGo').getBoundingClientRect();
      const list = document.getElementById('townList').getBoundingClientRect();
      return { size: button.height, gap: button.top - list.bottom, inside: button.bottom <= innerHeight };
    });
    await g.page.keyboard.press('Escape');
    return r;
  };
  const laptop = await share(1366, 768);
  const large = await share(3840, 2160);
  assert.ok(large.size >= laptop.size * 1.8, JSON.stringify([laptop, large]));
  assert.ok(large.gap < 60 && large.inside && laptop.inside, JSON.stringify([laptop, large]));

  await g.page.evaluate(() => APP.openFreePicker());
  const street = async () => (await g.page.locator('#spotMapTip').innerText()).split(',')[0];
  const streetBesideTheMiddle = async (width, height) => {
    await g.page.setViewportSize({ width, height });
    await g.page.waitForTimeout(300);
    const at = await g.page.evaluate(() => {
      const map = document.getElementById('spotMap');
      const box = map.getBoundingClientRect();
      const zoom = box.width / map.offsetWidth;
      return [box.x + box.width / 2 + 110 * zoom, box.y + box.height / 2 - 90 * zoom];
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
  const box = await g.page.evaluate(() => {
    const card = document.getElementById('toasts').getBoundingClientRect();
    const order = document.getElementById('instr').getBoundingClientRect();
    return { right: card.right, top: card.top, order: order.bottom };
  });
  assert.ok(box.right < 512 && box.top > box.order, JSON.stringify(box));
  assert.deepEqual(g.errors, []);
});

test('a topic leads through several places, ends with an overview and then offers other places', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker({ practise: true }));
  const rows = await g.page.locator('#spotList .pickRow').evaluateAll((all) => all.map((row) => row.dataset.item));
  assert.deepEqual(rows.slice(0, 2), ['spot:roam', 'topic:autobahn']);
  assert.ok(rows.indexOf('route') > rows.lastIndexOf('topic:basics'), 'topics are the first group');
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
