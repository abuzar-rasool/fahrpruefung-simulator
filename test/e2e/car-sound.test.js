import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { browser, openGame, serve, waitFor } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const TRIES = 3;
const PATIENCE = 45000;

let source;
let built;
before(async () => {
  source = await serve(fileURLToPath(new URL('../../js/', import.meta.url)));
  built = await serve();
});
after(() => {
  source.close();
  built.close();
});

async function inRoom(listen, input) {
  for (let i = 0; i < TRIES; i++) {
    const br = await browser();
    let timer;
    const hung = new Promise((resolve) => {
      timer = setTimeout(resolve, PATIENCE, null);
    });
    try {
      const page = await br.newPage();
      await page.route('**/audio-room', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Audio</title>' }),
      );
      await page.goto(source.url + 'audio-room');
      const heard = await Promise.race([page.evaluate(listen, input), hung]);
      if (heard) return heard;
    } finally {
      clearTimeout(timer);
      await br.close();
    }
  }
  throw new Error('the browser did not render the sound');
}

async function drivePast({ rpm, car, own, seconds, sound = true, speaking = false }) {
  const RATE = 32000;
  const ctx = new OfflineAudioContext(2, seconds * RATE, RATE);
  window.AudioContext = function () {
    return ctx;
  };
  const { SIM } = await import('/core/state.js');
  const { buildMap } = await import('/core/map.js');
  const { P, playerReset } = await import('/sim/player.js');
  const { TR, trafficInit } = await import('/sim/traffic.js');
  const { audioInit, audioUpdate, impact, speak } = await import('/audio/sound.js');
  const halfPastNine = new Date(2026, 0, 14, 9, 30).getTime();
  Date.now = () => halfPastNine;
  buildMap(3);
  playerReset(0, 0, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], ab: [], bus: null, train: { cx: 9999, x: 9999, z: 9999, on: false }, siren: null });
  Object.assign(SIM, { state: 'drive', env: { wet: false, rain: false } });
  SIM.cond.time = 'nacht';
  Object.assign(P, { hand: false, rpm, thrEff: own ? 0.8 : 0 });
  audioInit();
  audioUpdate(1 / 60);
  const room = (await import('/audio/sound.js')).audio;
  for (let i = 0; i < 1500 && !room.car; i++) await new Promise((done) => setTimeout(done, 20));
  await room.car.ready('textures', 'truck');
  if (car) TR.veh.push(car);
  SIM.opt.sound = sound;
  room.master.gain.value = sound ? 1 : 0;
  if (speaking) {
    const { VOICE } = await import('/data/voice.js');
    window.Audio = class {
      play() {
        return new Promise(() => {});
      }
      pause() {}
    };
    SIM.opt.spatialVoice = false;
    const line = Object.keys(VOICE.de)[0];
    SIM.opt.lang = 'de';
    speak(line, line);
    room.quiet.gain.value = 0.5;
    impact(1, 'car');
    P.horn = true;
  } else if (own) {
    impact(1, 'car');
    P.horn = true;
  }
  let frames = 0;
  const tick = () => {
    if (car) car.z += car.v / 60;
    audioUpdate(1 / 60);
    frames++;
    const next = (Math.ceil(((frames / 60) * RATE + 1) / 128) * 128) / RATE;
    if (next < seconds) ctx.suspend(next).then(tick);
    if (frames > 1) ctx.resume();
  };
  tick();
  const heard = await ctx.startRendering();
  const sides = [0, 1].map((k) => heard.getChannelData(k));
  const from = RATE / 2;
  const third = Math.floor((heard.length - from) / 3);
  const energy = (samples, at, length) =>
    Math.sqrt(samples.subarray(at, at + length).reduce((sum, v) => sum + v * v, 0) / length);
  const tone = (frequency) => {
    let a = 0;
    let b = 0;
    for (let i = from; i < heard.length; i++) {
      const w = (2 * Math.PI * frequency * i) / RATE;
      a += sides[0][i] * Math.cos(w);
      b += sides[0][i] * Math.sin(w);
    }
    return Math.hypot(a, b);
  };
  const tones = [];
  for (let frequency = 20; frequency < 140; frequency += 0.5) tones.push([tone(frequency), frequency]);
  return {
    before: sides.map((samples) => energy(samples, from, third)),
    after: sides.map((samples) => energy(samples, from + 2 * third, third)),
    peak: Math.max(...sides.map((samples) => samples.reduce((top, v) => Math.max(top, Math.abs(v)), 0))),
    pitch: tones.sort((x, y) => y[0] - x[0])[0][1],
  };
}

test('the engine tone in the car follows the engine speed, and nothing distorts', ONE_TEST, async () => {
  const slow = await inRoom(drivePast, { rpm: 2300, own: true, seconds: 2 });
  const fast = await inRoom(drivePast, { rpm: 3000, own: true, seconds: 2 });
  assert.ok(Math.abs(slow.pitch - 2300 / 30) < 2, `${slow.pitch} Hz at 2300 turns a minute`);
  assert.ok(Math.abs(fast.pitch - 3000 / 30) < 2, `${fast.pitch} Hz at 3000 turns a minute`);
  assert.ok(slow.peak > 0.05 && slow.peak < 1);
});

test('a truck that crosses from left to right moves from the left to the right ear', ONE_TEST, async () => {
  const car = { type: 'truck', id: 4, x: 6, z: -28, h: Math.PI / 2, v: 14, acc: 0, len: 12 };
  const ears = await inRoom(drivePast, { rpm: 0, car, seconds: 4 });
  assert.ok(ears.before[0] > 1.3 * ears.before[1], `at first left ${ears.before}`);
  assert.ok(ears.after[1] > 1.3 * ears.after[0], `then right ${ears.after}`);
});

test('engine, horn and impacts make room for the examiner, and are silent without sound', ONE_TEST, async () => {
  const loud = await inRoom(drivePast, { rpm: 2500, own: true, seconds: 2 });
  const spoken = await inRoom(drivePast, { rpm: 2500, own: true, seconds: 2, speaking: true });
  const off = await inRoom(drivePast, { rpm: 2500, own: true, seconds: 2, sound: false });
  for (const part of ['before', 'after'])
    for (const side of [0, 1]) assert.ok(spoken[part][side] < 0.56 * loud[part][side], `${part} ${side}`);
  assert.equal(off.peak, 0);
});

const WATCH = () => {
  const NativeWorker = window.Worker;
  window.soundWorkers = 0;
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      if (String(url).includes('sound-worker')) window.soundWorkers++;
      super(url, options);
    }
  };
};

test('the car sound loads only after the drive has started', ONE_TEST, async () => {
  const br = await browser();
  try {
    const g = await openGame(br, built.url, '?nointro&seed=7&mute', WATCH);
    assert.equal(await g.page.evaluate(() => window.soundWorkers), 0);
    assert.ok(!g.requests.some((url) => url.includes('car-sound')));
    await g.page.evaluate(() => startDrive('free'));
    await waitFor(g.page, () => !!audio.car, 60000);
    assert.deepEqual(g.errors, []);
  } finally {
    await br.close();
  }
});

test('without the car sound the simple engine still plays', ONE_TEST, async () => {
  const br = await browser();
  try {
    const g = await openGame(br, built.url, '?nointro&seed=7&mute', () => {
      window.Worker = new Proxy(window.Worker, {
        construct(Native, [url, options]) {
          if (String(url).includes('sound-worker')) throw new Error('no worker');
          return new Native(url, options);
        },
      });
    });
    await g.page.evaluate(() => startDrive('free'));
    await waitFor(g.page, () => audio.failed && audio.eg.gain.value > 0.02, 60000);
    assert.equal(await g.page.evaluate(() => audio.car), null);
    const tones = await g.page.evaluate(() => {
      let count = 0;
      const create = audio.ctx.createOscillator.bind(audio.ctx);
      audio.ctx.createOscillator = () => (count++, create());
      return ['car', 'glass'].map((material) => {
        count = 0;
        fahrsim.audio_sound.impact(1, material);
        return count;
      });
    });
    assert.ok(tones[0] > 0 && tones[1] === 0, `the simple crash plays ${tones} tones for the car and the glass`);
  } finally {
    await br.close();
  }
});
