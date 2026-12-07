import test from 'node:test';
import assert from 'node:assert/strict';
import { SIREN, sirenAudible, sirenHorn, sirenLevel } from '../../js/audio/siren.js';

function fakeAudio() {
  const made = [];
  const param = (value = 0) => ({
    value,
    target: value,
    setTargetAtTime(v) {
      this.target = v;
    },
  });
  const node = (kind, extra = {}) => {
    const n = {
      kind,
      started: false,
      stopped: false,
      links: [],
      connect(to) {
        n.links.push(to);
      },
      disconnect() {
        n.links = [];
      },
      start() {
        n.started = true;
      },
      stop() {
        n.stopped = true;
      },
      ...extra,
    };
    made.push(n);
    return n;
  };
  const ctx = {
    currentTime: 0,
    createOscillator: () => node('osc', { type: 'sine', frequency: param(440) }),
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(350), Q: param(1) }),
    createStereoPanner: () => node('pan', { pan: param(0) }),
  };
  return { ctx, made };
}

test('the siren is a two-tone Martinshorn that switches between its low and high tone', () => {
  const { ctx, made } = fakeAudio();
  const horn = sirenHorn(ctx, {});
  horn(1, 0);
  const tone = made.find((n) => n.kind === 'osc' && n.type === 'sawtooth');
  const swing = made.find((n) => n.kind === 'osc' && n.type === 'square');
  const depth = swing.links[0];
  assert.equal(depth.links[0], tone.frequency);
  assert.equal(tone.frequency.value - depth.gain.value, SIREN.low);
  assert.equal(tone.frequency.value + depth.gain.value, SIREN.high);
  assert.equal(swing.frequency.value, 1 / (2 * SIREN.tone));
  assert.ok(SIREN.high / SIREN.low > 1.3 && SIREN.high / SIREN.low < 1.36);
});

test('the siren is louder when the emergency vehicle is near and silent out of range', () => {
  let last = Infinity;
  for (const d of [0, 10, 20, 50, 100, 200, 300, 399]) {
    const level = sirenLevel(d);
    assert.ok(level > 0 && level <= 1 && level <= last, `level at ${d} m`);
    last = level;
  }
  assert.ok(sirenLevel(125) > 0.15);
  assert.equal(sirenLevel(SIREN.range), 0);
  assert.equal(sirenLevel(1000), 0);
});

test('the siren is panned to the side of the emergency vehicle', () => {
  const { ctx, made } = fakeAudio();
  const horn = sirenHorn(ctx, {});
  horn(0.5, -0.7);
  const pan = made.find((n) => n.kind === 'pan');
  assert.equal(pan.pan.target, -0.7);
  horn(0.5, 0.6);
  assert.equal(pan.pan.target, 0.6);
});

test('the siren stops when the emergency vehicle is gone and starts again for the next one', () => {
  const { ctx, made } = fakeAudio();
  const horn = sirenHorn(ctx, {});
  horn(0.8, 0);
  assert.ok(horn.playing());
  const first = made.filter((n) => n.kind === 'osc');
  assert.ok(first.every((n) => n.started && !n.stopped));
  horn(0, 0);
  assert.equal(horn.playing(), false);
  assert.ok(first.every((n) => n.stopped));
  horn(0.8, 0);
  assert.ok(horn.playing());
  assert.ok(made.filter((n) => n.kind === 'osc' && !first.includes(n)).every((n) => n.started && !n.stopped));
});

test('only a live blue-light vehicle that is still in traffic sounds the siren', () => {
  const ambulance = { siren: true, dead: false };
  const traffic = { veh: [ambulance] };
  assert.equal(sirenAudible(ambulance, traffic), true);
  assert.equal(sirenAudible(null, traffic), false);
  assert.equal(sirenAudible({ ...ambulance, dead: true }, { veh: [] }), false);
  assert.equal(sirenAudible(ambulance, { veh: [] }), false);
  assert.equal(sirenAudible({ siren: false, dead: false }, traffic), false);
});

test('the drive sends the siren its distance and side, and silence when the Sound setting is off', async () => {
  const { sirenMix } = await import('../../js/audio/sound.js');
  const driver = { x: 0, z: 0, h: 0, lookYaw: 0 };
  const ambulance = { siren: true, dead: false, x: -30, z: 4 };
  const traffic = { siren: ambulance, veh: [ambulance] };
  const [level, side] = sirenMix(true, traffic, driver);
  assert.ok(level > 0 && side > 0);
  const far = { ...ambulance, x: -150 };
  assert.ok(sirenMix(true, { siren: far, veh: [far] }, driver)[0] < level);
  assert.deepEqual(sirenMix(false, traffic, driver), [0, 0]);
  assert.deepEqual(sirenMix(true, { siren: null, veh: [ambulance] }, driver), [0, 0]);
  assert.deepEqual(sirenMix(true, { siren: { ...ambulance, dead: true }, veh: [] }, driver), [0, 0]);
  assert.deepEqual(sirenMix(true, { siren: ambulance, veh: [] }, driver), [0, 0]);
});
