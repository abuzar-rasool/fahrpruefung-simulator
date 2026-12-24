import test from 'node:test';
import assert from 'node:assert/strict';
import { FONTS, useFont } from '../helpers/fonts.js';
import { gameSuite } from '../helpers/suite.js';
import { visibleTexts } from '../helpers/visible-texts.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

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
  assert.equal(await g.page.locator('#start').isVisible(), true);
  assert.equal(await g.page.locator('#startHints').isChecked(), false, 'who has driven before sees no change');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.mode]), ['drive', 'exam']);

  await g.page.keyboard.press('Escape');
  await g.page.click('#bMenu');
  await g.page.waitForFunction(() => document.activeElement.id === 'bRoam');
  assert.equal((await look('#bRoam')).ring, false, 'back with the mouse, nothing is marked either');
  assert.deepEqual(g.errors, []);
});

test('the home screen fits the windows of small laptops in both languages, camera included', ONE_TEST, async () => {
  const g = await game('?onboard=1&mute', () => {
    localStorage.setItem('fahrsimConsent', 'no');
    localStorage.setItem('fahrsim', JSON.stringify({ lang: 'de', htSetup: 'skip' }));
    navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput' }];
  });
  await g.page.locator('#bHomeCam').waitFor();
  const home = (learned, lang) =>
    g.page.evaluate(
      ([progress, language]) => {
        localStorage.setItem('fahrsimLearn', JSON.stringify(progress));
        document.querySelector(`#menu [data-lang-pick="${language}"]`).click();
        busEmit('menu');
        const menu = document.getElementById('menu');
        const camera = document.getElementById('bHomeCam');
        return {
          camera: !camera.hidden,
          icon: camera.querySelector('.ic').getBBox().width > 0,
          cutOff: menu.scrollHeight - menu.clientHeight,
        };
      },
      [learned, lang],
    );
  const last = { v: 1, onboardingDone: true, lastFaultCode: 'sh', lastFaultLesson: 'pull-out' };
  const good = { camera: true, icon: true, cutOff: 0 };
  for (const [width, height] of [
    [1366, 650],
    [1280, 600],
  ]) {
    await g.page.setViewportSize({ width, height });
    for (const font of FONTS) {
      await useFont(g.page, font);
      for (const lang of ['de', 'en']) {
        const where = `${lang}, ${width} × ${height}, ${font}`;
        assert.deepEqual(await home({ v: 1 }, lang), good, `first visit, ${where}`);
        assert.deepEqual(await home(last, lang), good, `after a fault, ${where}`);
      }
    }
  }
  assert.deepEqual(g.errors, []);
});

test('low windows: the wheel reaches the end of home and pause, and no settings tab is cut off', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute', returningPlayer);
  await g.page.setViewportSize({ width: 910, height: 433 });
  const wheelTo = async (id) => {
    await g.page.locator(id).waitFor();
    await g.page.mouse.move(300, 200);
    await g.page.mouse.wheel(0, 900);
    await g.page.waitForFunction(
      (last) => document.querySelector(last).getBoundingClientRect().bottom <= innerHeight,
      id,
      { polling: 100, timeout: 90000 },
    );
  };
  await g.page.evaluate(() => toMenu());
  await wheelTo('#bSettings');
  await g.page.evaluate(() => {
    startDrive('free');
    togglePause();
  });
  await wheelTo('#bPauseSet');

  await g.page.click('#bPauseSet');
  const cutOff = () =>
    g.page.evaluate(() =>
      [...document.querySelectorAll('#settings :is([role="tab"], .setPanel)')]
        .filter((el) => {
          const { left, right, top, bottom } = el.getBoundingClientRect();
          return ![top + 2, bottom - 2].every((y) => el.contains(document.elementFromPoint((left + right) / 2, y)));
        })
        .map((el) => el.dataset.tab ?? 'panel'),
    );
  for (const font of FONTS) {
    await useFont(g.page, font);
    for (const [width, height] of [
      [1000, 429],
      [910, 350],
      [320, 400],
    ]) {
      await g.page.setViewportSize({ width, height });
      assert.deepEqual(await cutOff(), [], `${width} × ${height}, ${font}`);
    }
  }
  await g.page.setViewportSize({ width: 1000, height: 300 });
  await g.page.keyboard.press('ArrowUp');
  assert.equal((await cutOff()).includes('sound'), false, 'a key brings the last tab into view');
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

test('leaving a menu page returns the focus to the button that opened it', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  for (const [open, screen] of [
    ['bTown', 'start'],
    ['bRoam', 'start'],
    ['bExam', 'start'],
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
  await g.page.evaluate(() => APP.openPractice());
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
  await g.page.mouse.click(1240, 690);
  assert.deepEqual((await at()).checked, ['lesson:rvl'], 'a click beside the exercises changes nothing');
  await g.page.focus('#spotList [data-item="lesson:rvl"]');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.lesson.id]), ['drive', 'rvl']);
  assert.deepEqual(g.errors, []);
});

test('the start list only chooses with Enter or the button, and a list that was left forgets', ONE_TEST, async () => {
  const g = await game();
  await g.page.setViewportSize({ width: 1280, height: 720 });
  await g.page.click('#consentNo');
  await g.page.click('#bRoam');
  const at = () =>
    g.page.evaluate(() => ({
      focus: document.activeElement.dataset.start,
      checked: [...document.querySelectorAll('#startList [aria-checked="true"]')].map((el) => el.dataset.start),
      view: document.getElementById('start').dataset.view,
      saved: SIM.opt.town,
    }));
  const box = await g.page.locator('#bStartGo').boundingBox();
  assert.ok(box.y > 0 && box.y + box.height <= 720, JSON.stringify(box));
  const first = await at();
  assert.deepEqual([first.checked, first.focus, first.view], [['more:auto'], 'more:auto', 'picture']);
  assert.equal(await g.page.locator('#startMore').getAttribute('open'), '', 'the list with the choice is open');
  await g.page.keyboard.press('ArrowDown');
  assert.equal((await at()).focus, 'city:offenbach', 'the arrows go round');
  await g.page.keyboard.press('ArrowDown');
  assert.deepEqual(await at(), {
    focus: 'city:bamberg',
    checked: ['city:bamberg'],
    view: 'germany',
    saved: first.saved,
  });
  await g.page.keyboard.press('Escape');
  assert.deepEqual(await g.page.evaluate(() => [SIM.opt.town, document.activeElement.id]), [first.saved, 'bRoam']);

  await g.page.click('#bRoam');
  assert.deepEqual((await at()).checked, first.checked, 'a list that was left shows the real choice again');
  await g.page.click('#startList [data-start="more:hanau"]');
  assert.deepEqual([(await at()).saved, (await at()).view], [first.saved, 'picture'], 'a click only selects');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.opt.town, SIM.state]), ['hanau', 'drive']);
  assert.deepEqual(g.errors, []);
});

test('the city button only changes the city and comes back to the menu', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  const button = g.page.locator('#bTown');
  const now = () => g.page.evaluate(() => [SIM.opt.town, SIM.state, document.activeElement.id]);
  const preselected = () => g.page.locator('#startList [aria-checked="true"]').getAttribute('data-start');
  assert.equal(await button.innerText(), 'Offenbach');
  const before = (await now())[0];
  await button.click();
  assert.deepEqual([await preselected(), await g.page.locator('#bStartAside').isVisible()], ['city:offenbach', false]);
  await g.page.click('#startList [data-start="city:bamberg"]');
  assert.equal(await g.page.locator('#bStartGo').innerText(), 'Bamberg wählen');
  await g.page.click('#bStartBack');
  assert.deepEqual([await button.innerText(), ...(await now())], ['Offenbach', before, 'menu', 'bTown']);

  await button.click();
  await g.page.click('#startList [data-start="city:bamberg"]');
  await g.page.click('#bStartGo');
  assert.equal(await g.page.locator('#menu').isVisible(), true);
  assert.deepEqual([await button.innerText(), ...(await now())], ['Bamberg', 'bamberg', 'menu', 'bTown']);
  await g.page.click('#menu [data-lang-pick="en"]');
  assert.equal(await button.getAttribute('aria-label'), 'Change city, now Bamberg');
  for (const [width, height] of [
    [844, 390],
    [390, 780],
    [1280, 800],
  ]) {
    await g.page.setViewportSize({ width, height });
    const [city, english, title] = await Promise.all(
      ['#bTown', '#menu [data-lang-pick="en"]', '#homeT'].map((id) => g.page.locator(id).boundingBox()),
    );
    const where = `${width} × ${height}: ${JSON.stringify([city, english, title])}`;
    assert.ok(city.x >= 0 && english.x + english.width <= width, where);
    assert.ok(city.y + city.height <= title.y, where);
  }
  for (const id of ['bRoam', 'bExam']) {
    await g.page.click('#' + id);
    assert.equal(await preselected(), 'city:bamberg', id);
    await g.page.keyboard.press('Escape');
  }
  await button.click();
  await g.page.fill('#startQ', 'Munich');
  assert.equal(await g.page.locator('#startList [data-start="city:muenchen"]').count(), 0);
  assert.equal(await g.page.locator('#bStartGo').innerText(), 'Choose Bamberg for now');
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
  await g.page.click('#bRoam');
  assert.ok((await gap('#startList', '#bStartGo')) >= 0);
  await g.page.keyboard.press('Escape');
  await g.page.evaluate(() => APP.openPractice());
  assert.ok((await gap('#spotList .pickRow', '#spotGoBtn')) >= 0);
  assert.deepEqual(g.errors, []);
});
