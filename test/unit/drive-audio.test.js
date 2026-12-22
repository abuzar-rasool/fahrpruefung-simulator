import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LOOP_PAD, LOOP_SECONDS, driveClips, loopClip, unpackAudio } from '../../js/audio/clips.js';
import { bedLevels } from '../../js/audio/sound.js';
import { levelled, readWav, seamless, wrapPadded, writeWav } from '../../tools/build_drive_audio.js';

const pack = () => {
  const file = fs.readFileSync('public/audio/drive.bin');
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
};

test('the drive sound pack holds every loop and call the game plays and stays small', () => {
  const clips = unpackAudio(pack());
  assert.deepEqual(clips.map(([name]) => name).sort(), [...Object.keys(LOOP_SECONDS), 'birds', 'church'].sort());
  for (const [name, bytes] of clips) assert.equal(new TextDecoder().decode(new Uint8Array(bytes, 4, 4)), 'ftyp', name);
  assert.ok(pack().byteLength < 520_000);
});

test('a missing or broken sound pack leaves the synthetic sounds in place', async (t) => {
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const fetched = t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  const none = driveClips({});
  await settle();
  assert.equal(none.size, 0);
  fetched.mock.mockImplementation(async () => ({ ok: true, arrayBuffer: async () => pack() }));
  const ctx = {
    decodeAudioData: (bytes, done, fail) => (bytes.byteLength < 30_000 ? fail(new Error('no')) : done({ bytes })),
  };
  const some = driveClips(ctx);
  await settle();
  assert.ok(some.size > 0 && some.size < unpackAudio(pack()).length);
});

test('a loop repeats without a step at the seam', () => {
  const rate = 1000;
  const samples = Float32Array.from({ length: 6000 }, (_, i) => Math.sin(i * 0.013) + 0.3 * Math.sin(i * 0.41));
  const loop = seamless(samples, 200, 3 * rate, 400);
  const step = (a, i) => Math.abs(a[(i + 1) % a.length] - a[i]);
  assert.ok(step(loop, loop.length - 1) < 0.2);
  const padded = wrapPadded(loop, 250);
  for (let i = 0; i < 250; i++) assert.equal(padded[i], padded[i + loop.length]);
  const source = {};
  loopClip(source, 'road', 'buffer');
  assert.deepEqual(source, {
    buffer: 'buffer',
    loop: true,
    loopStart: LOOP_PAD,
    loopEnd: LOOP_PAD + LOOP_SECONDS.road,
  });
});

test('recordings are brought to one loudness without clipping', () => {
  const quiet = Float32Array.from({ length: 4000 }, (_, i) => 0.01 * Math.sin(i * 0.1));
  const rms = (a) => Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length);
  assert.ok(Math.abs(rms(levelled(quiet, 0.1)) - 0.1) < 0.001);
  const spike = quiet.slice();
  spike[7] = 0.5;
  assert.ok(Math.max(...levelled(spike, 0.1)) <= 0.841);
  const back = readWav(writeWav(quiet));
  assert.ok(back.every((v, i) => Math.abs(v - quiet[i]) < 1e-4));
});

test('the cabin tells the learner about speed and rain, and is silent outside a drive', () => {
  const dry = { drive: true, wet: false, rain: false, day: true };
  const parked = bedLevels(0, dry);
  const town = bedLevels(50 / 3.6, dry);
  const motorway = bedLevels(130 / 3.6, dry);
  assert.equal(parked.road, 0);
  assert.ok(parked.city > town.city && motorway.city === 0);
  assert.ok(motorway.road > town.road && motorway.wind > town.wind * 3);
  assert.equal(town.wet, 0);
  const rain = bedLevels(50 / 3.6, { ...dry, wet: true, rain: true });
  assert.ok(rain.wet > 0 && rain.rain > 0);
  assert.ok(Object.values(bedLevels(30, { ...dry, drive: false, rain: true })).every((level) => level === 0));
});
