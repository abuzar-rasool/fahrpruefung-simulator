import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';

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

test('a shoulder check shows the cyclist beside the car on both sides, wherever the seat is', ONE_TEST, async () => {
  const g = await game();
  const looks = await g.page.evaluate(() => {
    startDrive('free');
    SIM.state = 'frozen';
    const from = (seatX, side) => {
      Object.assign(SIM.opt, { seatX, seatH: null });
      P.lookYaw = side === 'left' ? 1.45 : -1.9;
      render();
      camera.updateMatrixWorld(true);
      const head = camera.position.clone().set(...(side === 'left' ? [0.7, 1.6, -2.2] : [-0.1, 1.4, 2]));
      const { x, y, z } = carGroup.localToWorld(head).project(camera);
      return { eye: camera.position.toArray(), seen: Math.abs(x) < 1 && Math.abs(y) < 1 && z < 1 };
    };
    return ['left', 'right'].map((side) => [0, null, -0.18].map((seatX) => from(seatX, side)));
  });
  for (const [today, normal, farBack] of looks) {
    assert.ok(today.seen && normal.seen && farBack.seen, 'the cyclist is in the picture');
    for (const { eye } of [normal, farBack])
      for (const k of [0, 1, 2]) assert.ok(Math.abs(eye[k] - today.eye[k]) < 0.002, 'the pillar comes no nearer');
  }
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

test(
  'Sound mutes driving effects and examiner instructions and the engine fades out in the menu',
  ONE_TEST,
  async () => {
    const { page } = await game();
    assert.equal(await page.evaluate(() => audio), null);
    const playback = await page.evaluate(() => {
      const calls = [];
      HTMLMediaElement.prototype.play = async () => {
        calls.push('play');
      };
      HTMLMediaElement.prototype.pause = () => calls.push('pause');
      const sound = document.getElementById('oSound');
      const voice = document.getElementById('oVoice');
      const instruction = () => speak('Wir beginnen mit der Prüfungsfahrt. Bitte fahren Sie los.', '');
      sound.click();
      startDrive('exam');
      const mutedAtStart = audio.master.gain.value;
      sound.click();
      instruction();
      sound.click();
      instruction();
      const mutedInDrive = audio.master.gain.value;
      sound.click();
      voice.click();
      instruction();
      voice.click();
      instruction();
      return { calls, mutedAtStart, mutedInDrive, unmuted: audio.master.gain.value };
    });
    assert.deepEqual(playback, { calls: ['play', 'pause', 'play'], mutedAtStart: 0, mutedInDrive: 0, unmuted: 1 });
    await page.evaluate(() => {
      const { ctx, quiet } = audio;
      const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 120 });
      const listen = (from) => {
        const ear = new AnalyserNode(ctx, { fftSize: 8192 });
        const samples = new Float32Array(ear.fftSize);
        from.connect(ear);
        return () => {
          ear.getFloatTimeDomainData(samples);
          return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        };
      };
      quiet.connect(low);
      window.heard = { engine: listen(low), all: listen(quiet), levels: [] };
    });
    await page.waitForFunction(
      () => {
        heard.levels.push(heard.engine());
        const lately = heard.levels.slice(-30).sort((x, y) => x - y);
        return lately.length === 30 && lately[15] > 0.0055;
      },
      null,
      POLL,
    );
    await page.evaluate(() => toMenu());
    await page.waitForFunction(() => heard.all() < 0.00001, null, POLL);
  },
);
