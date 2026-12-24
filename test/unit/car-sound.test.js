import test from 'node:test';
import assert from 'node:assert/strict';
import { cityAmbience } from '../../js/audio/city.js';
import { TEXTURES } from '../../js/audio/effect-synth.js';
import { ENGINES, engineLoop } from '../../js/audio/engine-synth.js';
import { doppler } from '../../js/audio/hearing.js';
import { engineLevel, groundLevel, ownCar } from '../../js/audio/own-car.js';
import { KINDS, engineSpeed, gearFor, kindOf, trafficVoices } from '../../js/audio/traffic-voices.js';
import { RATE, filter } from '../../js/audio/waves.js';

const DT = 1 / 60;
const strengthAt = (samples, frequency) => {
  let a = 0;
  let b = 0;
  samples.forEach((v, i) => {
    const w = (2 * Math.PI * frequency * i) / RATE;
    a += v * Math.cos(w);
    b += v * Math.sin(w);
  });
  return Math.hypot(a, b) / samples.length;
};
const power = (samples) => Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);

function fakeAudio() {
  const node = () => {
    const param = () => ({
      value: 0,
      target: 0,
      setTargetAtTime(v) {
        this.target = v;
      },
    });
    return {
      gain: param(),
      pan: param(),
      frequency: param(),
      Q: param(),
      offset: param(),
      playbackRate: param(),
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
    };
  };
  const make = [
    'createGain',
    'createStereoPanner',
    'createBiquadFilter',
    'createConstantSource',
    'createChannelSplitter',
    'createBufferSource',
  ];
  return { currentTime: 0, ...Object.fromEntries(make.map((name) => [name, node])) };
}
const bankOf = (kind) => ({
  loops: (ENGINES[kind]?.speeds ?? [1000]).map((speed) => ({ speed, buffer: {} })),
});
const SOUNDS = { bank: bankOf, texture: () => ({}) };

test('the engine tone is the firing frequency of a four-cylinder engine at every engine speed', () => {
  for (const wanted of [850, 1650, 3200]) {
    const { speed, samples } = engineLoop('own', wanted, true);
    const firing = strengthAt(samples, speed / 30);
    assert.ok(Math.abs(speed / wanted - 1) < 0.001);
    for (const between of [speed / 60, speed / 40, speed / 24]) assert.ok(firing > 2 * strengthAt(samples, between));
  }
});

test('an engine that pulls sounds brighter than one that rolls, and the car gets louder with gas', () => {
  for (const kind of ['own', 'petrol', 'truck']) {
    const [pulling, rolling] = [true, false].map((load) => {
      const { samples } = engineLoop(kind, 1500, load);
      return power(filter(samples, 'high', 900)) / power(samples);
    });
    assert.ok(pulling > 1.5 * rolling, `${kind}: ${pulling.toFixed(3)} against ${rolling.toFixed(3)}`);
  }
  assert.ok(engineLevel(2000, 1) > 2 * engineLevel(2000, 0));
  assert.equal(engineLevel(0, 1), 0);
});

test('engine and road loops repeat without a click at the seam', () => {
  const loops = { engine: engineLoop('diesel', 1400, true).samples, cobbles: TEXTURES.cobbles()[0] };
  for (const [name, samples] of Object.entries(loops)) {
    let step = 0;
    for (let i = 1; i < samples.length; i++) step = Math.max(step, Math.abs(samples[i] - samples[i - 1]));
    assert.ok(Math.abs(samples[0] - samples.at(-1)) <= step, name);
    assert.ok(Math.abs(samples.reduce((sum, v) => sum + v, 0) / samples.length) < 0.01, name);
  }
});

test('the road is silent at a standstill, louder with speed, and cobbles are louder than asphalt', () => {
  const total = (surface, speed) =>
    ['asphalt', 'poor', 'paving', 'cobbles', 'grass']
      .map((ground) => groundLevel([surface, surface, surface, surface], ground, speed))
      .reduce((sum, level) => sum + level, 0);
  assert.equal(total('asphalt', 0), 0);
  assert.ok(total('asphalt', 14) > 1.5 * total('asphalt', 8));
  for (const rough of ['poor', 'cobbles', 'grass']) assert.ok(total(rough, 8) > total('asphalt', 8), rough);
  assert.ok(total('smooth', 14) < total('asphalt', 14));
});

test('a vehicle that comes nearer sounds higher, one that drives away lower, and one that keeps its distance the same', () => {
  assert.ok(doppler(20, 0, 0, 0, -14, 0) > 1.03);
  assert.ok(doppler(-20, 0, 0, 0, -14, 0) < 0.97);
  assert.ok(doppler(20, 0, 14, 0, 0, 0) > 1.03);
  assert.equal(doppler(20, 0, 14, 0, 14, 0), 1);
});

test('each car keeps its kind, and petrol, diesel and electric cars all drive in the town', () => {
  const kinds = Array.from({ length: 400 }, (_, id) => kindOf({ type: 'car', id }));
  assert.deepEqual(
    kinds,
    kinds.map((_, id) => kindOf({ type: 'car', id })),
  );
  const share = (kind) => kinds.filter((k) => k === kind).length / kinds.length;
  assert.ok(share('petrol') > share('diesel') && share('diesel') > share('electric') && share('electric') > 0.08);
  assert.equal(kindOf({ type: 'car', id: 1, van: true }), 'van');
  assert.equal(kindOf({ type: 'bike', id: 1 }), null);
});

test('other cars idle at the light, rev when they pull away and shift up with speed', () => {
  assert.equal(engineSpeed('petrol', 0, 0, 0), KINDS.petrol.idle);
  assert.ok(engineSpeed('petrol', 0, 1, 1) > 1.8 * KINDS.petrol.idle);
  let gear = 0;
  for (let speed = 0; speed < 14; speed += 0.1) {
    gear = gearFor('petrol', gear, speed, 0.5);
    assert.ok(engineSpeed('petrol', gear, speed, 0.5) < 3000);
  }
  assert.ok(engineSpeed('petrol', gearFor('petrol', gear, 14, 0.1), 14, 0.1) < 1900);
  assert.ok(gear >= 2);
});

function street(count, vehicles) {
  const ctx = fakeAudio();
  const own = { x: 0, z: 0, h: 0, sv: 0, lookYaw: 0 };
  const traffic = { veh: vehicles, ab: [], bus: null };
  const played = [];
  const voices = trafficVoices(ctx, {}, SOUNDS, (...call) => played.push(call), count);
  const run = (seconds, on = true) => {
    for (let t = 0; t < seconds; t += DT) {
      ctx.currentTime += DT;
      voices.update(own, traffic, on, false, DT);
    }
  };
  return { voices: voices.voices, traffic, run, played };
}
const vehicle = (more) => ({ type: 'car', id: 1, x: 0, z: 0, h: 0, v: 0, acc: 0, len: 4.3, ...more });

test('a truck near you is heard before a car farther away', () => {
  const truck = vehicle({ type: 'truck', x: 12, len: 12, v: 8 });
  const car = vehicle({ id: 2, x: 25, v: 8 });
  const { voices, run } = street(1, [car, truck]);
  run(0.3);
  assert.equal(voices[0].car, truck);
});

test('a voice is silent before it goes to another vehicle', () => {
  const first = vehicle({ x: 6, v: 8 });
  const { voices, traffic, run } = street(1, [first]);
  run(0.3);
  assert.equal(voices[0].car, first);
  const truck = vehicle({ type: 'truck', id: 2, x: 8, len: 12, v: 8 });
  traffic.veh = [first, truck];
  run(0.12);
  assert.equal(voices[0].car, null);
  run(0.2);
  assert.equal(voices[0].car, null);
  run(0.3);
  assert.equal(voices[0].car, truck);
});

test('no vehicle keeps a voice while the drive is paused or the sound is off', () => {
  const { voices, run } = street(3, [vehicle({ x: 6, v: 5 }), vehicle({ id: 2, x: -6, v: 5 })]);
  run(0.2);
  assert.equal(voices.filter((v) => v.car).length, 2);
  run(0.05, false);
  assert.equal(voices.filter((v) => v.car).length, 0);
});

test('each knock on a tyre is heard once, on its side, and an old knock is not repeated after a new start', () => {
  const played = [];
  const audio = fakeAudio();
  const own = ownCar(audio, {}, SOUNDS, (name, level, side) => played.push({ name, level, side }));
  const tyres = Array.from({ length: 4 }, () => ({ surface: 'asphalt', hit: 0, on: '', time: -1 }));
  const P = { v: 8, rpm: 1500, thrEff: 0, throttle: 0, hand: false, gear: 'D', wiper: false, brakeDec: 0, tyres };
  const run = (frames) => {
    for (let i = 0; i < frames; i++) {
      audio.currentTime += DT;
      own.update(P, true, false, DT);
    }
  };
  own.begin(P, false);
  run(3);
  Object.assign(tyres[0], { hit: 0.8, on: 'kerb', time: 5 });
  run(10);
  assert.deepEqual(
    played.map(({ name }) => name),
    ['kerb'],
  );
  assert.ok(played[0].side > 0);
  own.begin(P, false);
  run(10);
  assert.equal(played.length, 1);
});

test('a tram that comes nearer sounds higher, and the pitch stays when its next part is the nearest', () => {
  const audio = fakeAudio();
  const rates = [];
  const source = audio.createBufferSource;
  audio.createBufferSource = () => {
    const node = source();
    node.playbackRate.setTargetAtTime = (rate) => rates.push(rate);
    return node;
  };
  audio.createPanner = () => ({ connect() {}, disconnect() {}, setPosition() {} });
  audio.listener = { setPosition() {}, setOrientation() {} };
  const town = cityAmbience(audio, {}, { birds: [], church: [] }, new Map([['tram', {}]]));
  const driver = { x: 0, z: 0, h: 0, sv: 0, lookYaw: 0 };
  const [front, back] = [60, 72].map((x) => ({ x, z: 4, v: 12 }));
  const halfPastNine = new Date(2026, 0, 14, 9, 30);
  const drive = (seconds) => {
    rates.length = 0;
    for (let i = 0; i < seconds * 30; i++) {
      audio.currentTime += 1 / 30;
      for (const part of [front, back]) part.x -= part.v / 30;
      town(true, driver, { bus: null, train: { on: false }, trams: [front, back] }, false, halfPastNine);
    }
    return [...rates];
  };
  const coming = drive(3).slice(5);
  assert.ok(
    coming.every((rate) => rate > 1.02 && rate < 1.05),
    String(coming),
  );
  const passing = [...coming.slice(-1), ...drive(4)];
  const steps = passing.slice(1).map((rate, i) => Math.abs(rate - passing[i]));
  assert.ok(Math.max(...steps) < 0.025, `largest step ${Math.max(...steps)}`);
  assert.ok(passing.at(-1) < 0.98);
});
