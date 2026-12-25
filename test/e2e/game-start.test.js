import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('the menu loads with no errors and no missing files', ONE_TEST, async () => {
  const g = await game('');
  await g.page.waitForTimeout(1000);
  assert.equal(await g.page.evaluate(() => !document.getElementById('menu').hidden), true, 'menu not shown');
  await g.page.waitForFunction(() => window.ATTRACT?.on && window.VR?.fleet?.hatch);
  const frames = await g.page.evaluate(() => {
    const count = TR.veh.length;
    return ATTRACT.names.map((_, i) => {
      attractJump(i);
      render();
      const mesh = VR.fleet.hatch.bodies[0].paint;
      const pos = camera.position.clone().set(P.x, 0.8, P.z).project(camera);
      return (
        mesh.visible &&
        mesh.count > 0 &&
        Math.abs(mesh.instanceMatrix.array[12] - P.x) < 0.01 &&
        Math.abs(mesh.instanceMatrix.array[14] - P.z) < 0.01 &&
        Math.abs(pos.x) < 1 &&
        Math.abs(pos.y) < 1 &&
        VR.parts.fsign[0].m.visible &&
        TR.veh.length === count
      );
    });
  });
  assert.ok(frames.length > 0 && frames.every(Boolean));
  const unseen = await g.page.evaluate(() =>
    ATTRACT.names.map((name, i) => {
      attractJump(i);
      render();
      const at = camera.position.clone();
      let behind = 0;
      for (const { instanceMatrix, count } of VR.list)
        for (let n = 0; n < count; n++) {
          at.fromArray(instanceMatrix.array, n * 16 + 12);
          const far = Math.hypot(at.x - P.x, at.z - P.z) > 60;
          if (far && at.applyMatrix4(camera.matrixWorldInverse).z > 10) behind++;
        }
      return [name, behind];
    }),
  );
  assert.deepEqual(
    unseen.filter(([, behind]) => behind),
    [],
    'the menu draws vehicles that nobody can see',
  );
  assert.deepEqual(g.errors, []);
  assert.deepEqual(g.failed, []);
  await g.page.context().close();
});

test(
  'every mode starts and runs in the whole city: exam, practice, free driving, demonstration',
  ONE_TEST,
  async () => {
    const g = await game('?nointro');
    for (const mode of ['exam', 'train', 'free', 'demo']) {
      await g.page.evaluate((m) => startDrive(m), mode);
      await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
      const r = await g.page.evaluate(() => {
        for (let i = 0; i < 60 * 20 && SIM.state === 'drive'; i++) step(DT);
        return { state: SIM.state, t: EX.t, city: MAP.city };
      });
      await g.page.waitForTimeout(300);
      assert.equal(r.state, 'drive', mode);
      assert.equal(r.city, true, mode);
      assert.ok(r.t > 19, mode);
      await g.page.evaluate(() => toMenu());
    }
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test(
  'signs: the official drawings are used, and almost no sign hides another one from the driver',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&seed=7');
    const st = await g.page.evaluate(() => W3.signStats);
    assert.ok(st.real >= 35, `only ${st.real} of ${st.kinds} kinds of sign use the official drawing`);
    assert.ok(st.blocked <= 6, `${st.blocked} sign posts still hide another sign`);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test(
  'the instruction card disappears once the instruction has been followed, and comes back on request',
  ONE_TEST,
  async () => {
    const g = await game();
    const r = await g.page.evaluate(() => {
      startDrive('demo');
      for (let i = 0; i < 60 * 240 && !(EX.said && EX.said.until); i++) step(DT);
      const said = EX.said;
      for (let i = 0; i < 60 * 120 && said && said.until && EX.plan.includes(said.until); i++) step(DT);
      for (let i = 0; i < 30 && EX.said === said; i++) step(DT);
      return { text: said && said.de, followed: !!said && !EX.plan.includes(said.until) };
    });
    assert.ok(r.followed, 'no route instruction was said and followed');
    await g.page.evaluate(() => hudUpdate());
    const card = await g.page.evaluate(() => ({
      gone: document.getElementById('instr').classList.contains('gone'),
      text: document.getElementById('instrDe').textContent,
    }));
    assert.ok(card.gone || card.text !== r.text, 'the followed instruction is still on the card: ' + r.text);
    await g.page.evaluate(() => repeatInstruction());
    await g.page.waitForTimeout(50);
    assert.equal(await g.page.evaluate(() => document.getElementById('instr').classList.contains('gone')), false);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test('the exam report opens with the faults of the drive, in the chosen language only', ONE_TEST, async () => {
  const g = await game();
  const report = (lang) =>
    g.page.evaluate((l) => {
      SIM.opt.lang = l;
      document.body.className = 'lang-' + l;
      startDrive('exam');
      exFault('speed1', 1, 'GA', 'Geschwindigkeit überschritten', 'Over the speed limit', 1);
      showReport();
      document.querySelector('#repFaults').open = true;
      return document.getElementById('repBody').innerText;
    }, lang);
  const en = await report('en');
  assert.match(en, /Over the speed limit/);
  assert.match(en, /Fault log/i);
  assert.doesNotMatch(en, /Geschwindigkeit überschritten|Fehlerprotokoll|Prüfprotokoll| · /i);
  const de = await report('de');
  assert.match(de, /Geschwindigkeit überschritten/);
  assert.match(de, /Fehlerprotokoll/i);
  assert.doesNotMatch(de, /Over the speed limit|Fault log|Test record/i);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test(
  'a missing look is a calm hint with the own key in practice and only a tip after the mock test',
  ONE_TEST,
  async () => {
    const g = await game();
    const seen = await g.page.evaluate(() => {
      SIM.opt.lang = 'en';
      document.body.className = 'lang-en';
      INPUT.map.shR = ['KeyB', 'Pad:shR', 'Touch:shR'];
      startDrive('free');
      Object.assign(EX, { started: true, plan: [] });
      Object.assign(P, { hand: false, v: 4, lights: true, wiper: true });
      ruleHint('Rechts schauen: rechts vor links', 'Look right: traffic from the right goes first');
      hudUpdate();
      const hint = document.getElementById('hint').innerText;
      startDrive('exam');
      junctionLooks().push({ key: 'a', kind: 'right', judged: ['right'], missed: ['right'] });
      showReport();
      return { hint, tip: document.getElementById('repLook')?.innerText.trim(), faults: EX.faults.length };
    });
    assert.match(seen.hint, /Look right/);
    assert.match(seen.hint, /B/);
    assert.match(seen.tip, /look right[\s\S]*At 1 of 1 junction[\s\S]*not count as a fault[\s\S]*B\s*Look right$/i);
    assert.equal(seen.faults, 0);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test('the result opens at the top with focus on the verdict, also after a scrolled one', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const open = () =>
    g.page.evaluate(() => {
      startDrive('exam');
      for (let i = 0; i < 9; i++) exFault('f' + i, 2, 'GA', 'Geschwindigkeit überschritten', 'Over the speed limit', 1);
      showReport();
      const el = document.getElementById('report');
      for (const d of el.querySelectorAll('details')) d.open = true;
      const at = { top: el.scrollTop, focus: document.activeElement.id };
      el.scrollTop = 355;
      return { ...at, scrolled: el.scrollTop > 0 };
    });
  for (let i = 0; i < 2; i++) assert.deepEqual(await open(), { top: 0, focus: 'repH', scrolled: true });
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('a pedal key that is still held when the result opens starts nothing', ONE_TEST, async () => {
  const g = await game();
  await g.page.evaluate(() => startDrive('exam'));
  await g.page.keyboard.down('Space');
  const run = await g.page.evaluate(() => {
    exFault('red', 2, 'GA', 'Rot', 'Red', 1);
    showReport();
    document.getElementById('bAgain').focus();
    return SIM.runId;
  });
  await g.page.keyboard.up('Space');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.runId]), ['report', run]);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('the start button of the mock test starts the drive at once, with no window in between', ONE_TEST, async () => {
  const visitor = () => Object.defineProperty(navigator, 'webdriver', { get: () => false });
  const { page, errors } = await game('?nointro&debug&seed=7&mute', visitor);
  await page.locator('#consentNo').click();
  await page.locator('#bExam').click();
  await page.locator('#bStartGo').click();
  const now = await page.evaluate(() => ({
    state: SIM.state,
    mode: SIM.mode,
    windows: [...document.querySelectorAll('[role$="dialog"]')].filter((el) => el.checkVisibility()).map((el) => el.id),
  }));
  assert.deepEqual(now, { state: 'drive', mode: 'train', windows: [] });
  assert.deepEqual(errors, []);
});
