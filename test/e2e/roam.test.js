import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('free roam starts where the map says, in the chosen direction, and again after a break', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker());
  const tip = () => g.page.locator('#spotMapTip').innerText();
  const map = await g.page.locator('#spotMap').boundingBox();
  const [x, y] = [map.x + map.width / 2, map.y + map.height / 2];
  const turn = g.page.locator('#bSpotTurn');

  const first = await tip();
  await turn.click();
  const turned = await tip();
  assert.notEqual(turned, first);
  assert.equal(turned.split(',')[0], first.split(',')[0], 'the same street');
  await g.page.mouse.click(x, y);
  assert.equal(await tip(), first, 'a tap on the arrow turns it as well');

  await g.page.mouse.move(x + 100, y - 100);
  await g.page.mouse.down();
  await g.page.mouse.move(x - 100, y + 50, { steps: 4 });
  await g.page.mouse.up();
  assert.equal(await tip(), first, 'dragging the map does not move the start');
  await g.page.mouse.click(map.x + 200, map.y + 150);
  assert.notEqual(await tip(), first, 'a click on another street does');
  if (await turn.isVisible()) await turn.click();
  const chosen = await tip();

  await g.page.click('#spotGoBtn');
  const at = () =>
    g.page.evaluate(() => ({
      state: SIM.state,
      roam: EX.roam,
      plan: EX.plan.length,
      place: [P.e.id, P.dir],
      wanted: [SIM.freeSpot.edgeId, SIM.freeSpot.dir],
      text: SIM.freeSpot.de,
    }));
  const start = await at();
  assert.deepEqual([start.state, start.roam, start.plan], ['drive', true, 0]);
  assert.deepEqual(start.place, start.wanted);
  assert.ok(chosen.startsWith(start.text), chosen);

  await g.page.evaluate(() => togglePause());
  assert.match(await g.page.locator('#pMode').innerText(), /^Frei fahren · /);
  await g.page.click('#bPauseRestart');
  assert.deepEqual((await at()).place, start.place, 'restarting keeps place and direction');
  await g.page.evaluate(() => {
    togglePause();
    document.getElementById('bPauseSpot').click();
  });
  assert.equal(await tip(), chosen, 'the pause shows the start of this drive');
  await g.page.locator('#spotGoBtn').click();
  assert.deepEqual([(await at()).state, (await at()).roam], ['drive', true]);
  await g.page.evaluate(() => {
    togglePause();
    document.getElementById('bEnd').click();
  });
  await g.page.waitForTimeout(1000);
  assert.match(await g.page.locator('#repSummary').innerText(), /^Frei fahren · /);
  const before = (await at()).wanted;
  await g.page.click('#bAgain');
  assert.deepEqual((await at()).place, before, 'the next drive starts at the same place again');
  assert.deepEqual(g.errors, []);
});

test('free roam asks where to start, and practice asks what to practise', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.click('#bSkipOnboard');
  const title = () => g.page.locator('#spotT').innerText();
  const list = g.page.locator('#spotList');
  await g.page.click('#bRoam');
  assert.equal(await title(), 'Wo möchtest du starten?');
  assert.equal(await list.isVisible(), false, 'nothing to practise beside the map');
  assert.equal(await g.page.evaluate(() => document.activeElement.id), 'spotGoBtn');
  assert.equal(await g.page.locator('#spotGoBtn').innerText(), 'Hier losfahren');
  await g.page.click('#bSpotBack');
  await g.page.click('#bPractice');
  assert.match(await list.locator('[aria-checked="true"]').getAttribute('data-item'), /^(topic|lesson):/);
  assert.equal(await title(), 'Was möchtest du üben?');
  assert.deepEqual(g.errors, []);
});

test('who brakes again while standing sees the key for reverse, and once more in neutral', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker());
  await g.page.click('#spotGoBtn');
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

test('the map for a free drive is large, and its button fits into every window', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker());
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [720, 900],
    [844, 390],
  ]) {
    await g.page.setViewportSize({ width, height });
    await g.page.waitForTimeout(200);
    const [map, turn, go] = await Promise.all(
      ['#spotMap', '#bSpotTurn', '#spotGoBtn'].map((id) => g.page.locator(id).boundingBox()),
    );
    const size = width + '×' + height;
    assert.ok(map.width > width * 0.45 && map.height > height * 0.4, `${size}: the map is ${JSON.stringify(map)}`);
    for (const box of [map, turn, go]) {
      assert.ok(box.x >= 0 && box.x + box.width <= width, `${size}: ${JSON.stringify(box)}`);
      assert.ok(box.y >= 0 && box.y + box.height <= height, `${size}: ${JSON.stringify(box)}`);
    }
    assert.ok(turn.x + turn.width <= go.x || turn.y + turn.height <= go.y, size + ': the buttons lie side by side');
  }
  assert.deepEqual(g.errors, []);
});

test('after a topic that followed a free drive, "choose another exercise" offers an exercise', ONE_TEST, async () => {
  const g = await game('?nointro&mute&town=offenbach-city&route=exam');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.openFreePicker());
  await g.page.click('#spotGoBtn');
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
