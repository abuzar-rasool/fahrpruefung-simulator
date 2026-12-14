import test from 'node:test';
import assert from 'node:assert/strict';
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
      const r = await g.page.evaluate((m) => {
        startDrive(m);
        for (let i = 0; i < 60 * 20 && SIM.state === 'drive'; i++) step(DT);
        return { state: SIM.state, t: EX.t, city: MAP.city };
      }, mode);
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
