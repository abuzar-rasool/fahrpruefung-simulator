import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('the demonstration drive turns smoothly (no view jumps of more than 3 degrees per frame)', ONE_TEST, async () => {
  const g = await game('?nointro&seed=43051');
  const maxStep = await g.page.evaluate(() => {
    startDrive('demo');
    let prev = P.h;
    let max = 0;
    for (let i = 0; i < 1500; i++) {
      step(DT);
      max = Math.max(max, Math.abs(wrapPi(P.h - prev)));
      prev = P.h;
    }
    return max;
  });
  assert.ok(maxStep < 3 / 57.3, `largest heading step ${(maxStep * 57.3).toFixed(1)} deg`);
  await g.page.context().close();
});

test('the demonstration shows its looks: the view turns for mirror and shoulder checks', ONE_TEST, async () => {
  const g = await game('?nointro&seed=43051');
  const maxYaw = await g.page.evaluate(() => {
    startDrive('demo');
    let max = 0;
    for (let i = 0; i < 3600; i++) {
      step(DT);
      max = Math.max(max, Math.abs(P.lookYaw));
    }
    return max;
  });
  assert.ok(maxYaw > 1.2, `the view never turned to a shoulder check (max ${maxYaw.toFixed(2)} rad)`);
  const glances = await g.page.evaluate(() => {
    startDrive('demo');
    const seen = new Set();
    for (let i = 0; i < 60 * 30; i++) {
      step(DT);
      if (P.lookAt) seen.add(P.lookAt);
    }
    return [...seen].sort();
  });
  for (const k of ['mirror', 'mirrorL', 'shL'])
    assert.ok(glances.includes(k), `pulling out, the demo never looked at ${k} (saw ${glances})`);
  await g.page.context().close();
});

test('after a crash, "continue" keeps the weather and the examiner announces the way again', ONE_TEST, async () => {
  const g = await game();
  const r = await g.page.evaluate(() => {
    SIM.opt.time = 'nacht';
    SIM.opt.weather = 'regen';
    startDrive('train');
    for (let i = 0; i < 60; i++) step(DT);
    const env = SIM.env.time + '/' + SIM.env.weather;
    EX.plan[0].said = true;
    exSay('Alte Ansage', 'Old instruction', '');
    EX.crash = { de: 'Unfall', en: 'Crash' };
    step(DT);
    const crashed = SIM.state;
    recover();
    return {
      crashed,
      state: SIM.state,
      env,
      envAfter: SIM.env.time + '/' + SIM.env.weather,
      said: EX.said.de,
      shown: document.getElementById('instrDe').textContent,
      planSaid: EX.plan[0].said,
    };
  });
  assert.equal(r.crashed, 'crash');
  assert.equal(r.state, 'drive');
  assert.equal(r.envAfter, r.env);
  assert.match(r.said, /^Bitte fahren Sie weiter/);
  assert.match(r.shown, /^Bitte fahren Sie weiter/);
  assert.equal(r.planSaid, false);
  await g.page.context().close();
});
