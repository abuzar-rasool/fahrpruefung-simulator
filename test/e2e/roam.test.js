import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite(undefined, { picture: false });

const JOINED = '?nointro&mute&world=rhein-main&place=';
const driving = (page) => page.waitForFunction(() => SIM.state === 'drive', null, POLL);
const at = (g) =>
  g.page.evaluate(() => ({
    state: SIM.state,
    roam: EX.roam,
    plan: EX.plan.length,
    place: [P.e.id, P.dir],
    wanted: [SIM.freeSpot.edgeId, SIM.freeSpot.dir],
    text: SIM.freeSpot.de,
  }));
const besideTheList = async (g) => {
  const map = await g.page.locator('#startMap').boundingBox();
  const list = await g.page.locator('#startMain').boundingBox();
  return [(list.x + list.width + map.width) / 2, map.y + map.height / 2];
};

test('free roam starts where the map says, in the chosen direction', ONE_TEST, async () => {
  const g = await game(JOINED + 'offenbach-start');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openStart('roam'));
  assert.equal(await g.page.locator('#startList [aria-checked="true"]').getAttribute('data-start'), 'city:offenbach');
  await g.page.click('#bStartAside');
  const tip = () => g.page.locator('#startTip').innerText();
  const [x, y] = await besideTheList(g);
  const turn = g.page.locator('#bStartTurn');

  assert.equal(await tip(), 'Klicke auf einen Namen oder eine Straße.');
  for (let i = 0; i < 4; i++) await g.page.click('#bStartIn');
  assert.equal(await turn.isVisible(), true, 'the first start can be turned round too');
  for (let i = 0; i < 12; i++) {
    await g.page.mouse.click(x - 160 + (i % 4) * 90, y - 150 + Math.floor(i / 4) * 80);
    if (await turn.isVisible()) break;
  }
  const first = await tip();
  await turn.click();
  const turned = await tip();
  assert.notEqual(turned, first);
  assert.equal(turned.split(',')[0], first.split(',')[0], 'the same street');
  await turn.click();
  assert.equal(await tip(), first);

  await g.page.mouse.move(x + 100, y - 100);
  await g.page.mouse.down();
  await g.page.mouse.move(x - 100, y + 50, { steps: 4 });
  await g.page.mouse.up();
  assert.equal(await tip(), first, 'dragging the map does not move the start');
  await g.page.mouse.click(x + 150, y + 150);
  assert.notEqual(await tip(), first, 'a click on another street does');
  if (await turn.isVisible()) await turn.click();
  const chosen = await tip();

  await g.page.click('#bStartGo');
  await driving(g.page);
  const start = await at(g);
  assert.deepEqual([start.state, start.roam, start.plan], ['drive', true, 0]);
  assert.deepEqual(start.place, start.wanted);
  assert.ok(chosen.startsWith(start.text), chosen);
  assert.deepEqual(g.errors, []);
});

test(
  'free roam starts again at the same place and in the same direction after a break and after its end',
  ONE_TEST,
  async () => {
    const g = await game(JOINED + 'offenbach-start');
    await g.page.click('#consentNo');
    await g.page.evaluate(() => {
      APP.openStart('roam');
      document.getElementById('bStartAside').click();
    });
    const tip = () => g.page.locator('#startTip').innerText();
    for (let i = 0; i < 4; i++) await g.page.click('#bStartIn');
    const [x, y] = await besideTheList(g);
    await g.page.mouse.click(x + 150, y + 150);
    const turn = g.page.locator('#bStartTurn');
    if (await turn.isVisible()) await turn.click();
    const chosen = await tip();
    await g.page.click('#bStartGo');
    await driving(g.page);
    const start = await at(g);
    assert.deepEqual(start.place, start.wanted);
    assert.ok(chosen.startsWith(start.text), chosen);
    assert.notEqual(start.text, 'Luisenstraße', 'not the start that the city offers by itself');
    await g.page.evaluate(() => togglePause());
    assert.match(await g.page.locator('#pMode').innerText(), /^Frei fahren · /);
    await g.page.click('#bPauseRestart');
    await driving(g.page);
    assert.deepEqual((await at(g)).place, start.place, 'restarting keeps place and direction');
    await g.page.evaluate(() => {
      togglePause();
      document.getElementById('bPauseSpot').click();
      document.getElementById('bStartAside').click();
    });
    assert.equal(await tip(), chosen, 'the pause shows the start of this drive');
    await g.page.locator('#bStartGo').click();
    await driving(g.page);
    assert.deepEqual([(await at(g)).state, (await at(g)).roam], ['drive', true]);
    await g.page.evaluate(() => {
      togglePause();
      document.getElementById('bEnd').click();
    });
    await g.page.waitForTimeout(1000);
    assert.match(await g.page.locator('#repSummary').innerText(), /^Frei fahren · /);
    const before = (await at(g)).wanted;
    await g.page.click('#bAgain');
    await driving(g.page);
    assert.deepEqual((await at(g)).place, before, 'the next drive starts at the same place again');
    assert.deepEqual(g.errors, []);
  },
);

test('who brakes again while standing sees the key for reverse, and once more in neutral', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openStart('roam'));
  await g.page.click('#bStartGo');
  await driving(g.page);
  const shown = await g.page.evaluate(() => {
    const hint = document.getElementById('hint');
    const hold = (keys, seconds) => {
      for (let i = 0; i < seconds * 60; i++) {
        TR.veh.length = 0;
        driveStep(DT, keys, null);
        hudUpdate();
      }
      return hint.hidden ? '' : hint.innerText.replace(/\s+/g, ' ');
    };
    P.hand = false;
    hold({ gas: true }, 2);
    const steps = { stopped: hold({ brake: true }, 4), again: (hold({}, 0.3), hold({ brake: true }, 0.3)) };
    playerAction('gear');
    steps.neutral = hold({}, 0.3);
    playerAction('gear');
    steps.reverse = hold({ brake: true }, 0.3);
    steps.rolling = hold({}, 1);
    return { ...steps, gear: P.gear };
  });
  assert.deepEqual(shown, {
    stopped: '',
    again: 'R Rückwärtsgang einlegen',
    neutral: 'R Noch einmal drücken',
    reverse: '',
    rolling: 'X Nach hinten schauen',
    gear: 'R',
  });
  assert.deepEqual(g.errors, []);
});

test('home, city, drive: two clicks for each choice, and the hints keep it from counting', ONE_TEST, async () => {
  const g = await game(JOINED + 'tuev-offenbach');
  await g.page.click('#consentNo');
  await g.page.click('#bSkipOnboard');
  const now = () => g.page.evaluate(() => [SIM.state, SIM.mode, SIM.opt.place]);
  const hints = g.page.locator('#startHints');
  await g.page.click('#bExam');
  assert.equal(await hints.isChecked(), true, 'the first mock test of a new player');
  await g.page.click('#bStartBack');
  await g.page.click('#bExam');
  assert.equal(await hints.isChecked(), true, 'looking at it is not a drive');
  await g.page.click('#bStartGo');
  await driving(g.page);
  assert.deepEqual(await now(), ['drive', 'train', 'tuev-offenbach']);
  await g.page.evaluate(() => toMenu());
  await g.page.click('#bExam');
  assert.equal(await hints.isChecked(), false, 'from the second one on the player chooses');
  await g.page.click('#bStartGo');
  await driving(g.page);
  assert.deepEqual(await now(), ['drive', 'exam', 'tuev-offenbach']);
  await g.page.evaluate(() => toMenu());
  await g.page.click('#bExam');
  await hints.click();
  await g.page.click('#bStartGo');
  await driving(g.page);
  assert.deepEqual(await now(), ['drive', 'train', 'tuev-offenbach']);
  await g.page.evaluate(() => toMenu());
  await g.page.click('#bRoam');
  assert.equal(await g.page.locator('#startNote').isVisible(), false);
  await g.page.click('#bStartGo');
  await driving(g.page);
  assert.deepEqual(await now(), ['drive', 'free', 'offenbach-start']);
  assert.equal(await g.page.evaluate(() => P.e.street), 'Luisenstraße', 'the calm start of the city');
  await g.page.evaluate(() => {
    const spot = roamSpot(MAP, P.x + 700, P.z);
    window.stopped = spot.edgeId;
    toMenu();
    APP.jumpSpot(spot);
  });
  await driving(g.page);
  await g.page.evaluate(() => togglePause());
  assert.equal(await g.page.locator('#bPauseSpot').innerText(), 'Woanders starten');
  await g.page.click('#bPauseSpot');
  assert.equal(await g.page.evaluate(() => document.activeElement.dataset.start), 'city:offenbach');
  await g.page.keyboard.press('Escape');
  assert.equal(await g.page.locator('#pause').isVisible(), true);
  await g.page.evaluate(() => toMenu());
  await g.page.click('#bRoam');
  assert.equal(await g.page.locator('#startNote').innerText(), 'Du startest dort, wo du zuletzt gefahren bist.');
  await g.page.click('#bStartGo');
  await driving(g.page);
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, P.e.id === window.stopped]), ['drive', true]);
  assert.deepEqual(g.errors, []);
});

test(
  'a player who stops at the test centre in free roam starts the mock test there with their own key',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&mute&town=offenbach-city&route=exam');
    await g.page.click('#consentNo');
    await g.page.click('#bSkipOnboard');
    const centre = await g.page.evaluate(() => {
      inputLoadMap({ test: ['KeyB'] });
      const [start] = testStarts();
      APP.driveFrom({ at: start });
      playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 0);
      EX.dist = 500;
      P.waitT = 5;
      return start.place.id;
    });
    const now = () => g.page.evaluate(() => [SIM.state, SIM.mode, SIM.opt.place]);
    const line = g.page.locator('#hint button');
    await line.waitFor();
    assert.deepEqual((await line.innerText()).split(/\s*\n\s*/), ['B', 'Probeprüfung hier starten']);
    await g.page.keyboard.press('Enter');
    assert.equal((await now())[1], 'free', 'only the key on the line');
    const tapped = await g.page.evaluate(() => {
      const { startDrive } = APP;
      const begun = [];
      APP.startDrive = (mode) => begun.push(mode);
      document.querySelector('#hint button').click();
      APP.startDrive = startDrive;
      return begun;
    });
    assert.deepEqual(tapped, ['exam'], 'a click or a tap on the line does the same');
    await g.page.keyboard.press('b');
    assert.deepEqual(await now(), ['drive', 'exam', centre]);
    await line.waitFor({ state: 'detached' });
    assert.deepEqual(g.errors, []);
  },
);
