import test from 'node:test';
import assert from 'node:assert/strict';
import { crashSounds } from '../../js/audio/crash-sounds.js';
import { EFFECT_NAMES } from '../../js/audio/effect-synth.js';
import { busOn } from '../../js/core/events.js';
import { PLAYER_FIELDS, VEHICLE_FIELDS } from '../../js/core/fields.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { ACC, accidentStep, endAccident, startAccident, walkerNear } from '../../js/sim/accident.js';
import { driveStep, recoverCar, startSimDrive } from '../../js/sim/drive.js';
import { EX, OBST } from '../../js/sim/examiner.js';
import { newBodyOf, strike, strikeStep, contactOf } from '../../js/sim/impact.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR } from '../../js/sim/traffic.js';
import { bend, dentMesh } from '../../js/render/dents.js';
import { crashFacts } from '../../js/ui/crash-facts.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;
const PARKED = { type: 'car', len: 4.3, wid: 1.8, v: 0, parked: true, h: 0 };

function driveInto(kmh, { ahead = 6, aside = 0, ...other } = {}, seed = 3) {
  setRng(mulberry32(seed));
  startSimDrive('free');
  Object.assign(TR, { veh: [], ab: [], peds: [], parked: [], density: 0 });
  const v = kmh / 3.6;
  playerReset(P.x, P.z, 0, v);
  Object.assign(P, { hand: false, gear: 'D' });
  const hit = { ...PARKED, ...other, x: P.x + ahead, z: P.z + aside };
  TR.parked.push(hit);
  const before = { x: hit.x, z: hit.z, h: hit.h };
  for (let i = 0; i < 240 && !EX.crash; i++) driveStep(DT, { gas: kmh < 8 }, null);
  assert.ok(EX.crash, 'the examiner saw it');
  startAccident(EX.crash, P);
  let steps = 0;
  while (!accidentStep(DT, P)) steps++;
  const deepest = (car) => Math.max(0, ...(ACC.now.bodies.find((b) => b.car === car)?.dents ?? []).map((d) => d.depth));
  return {
    hit,
    before,
    seconds: steps * DT,
    dent: deepest(P),
    otherDent: deepest(hit),
    pushed: Math.hypot(hit.x - before.x, hit.z - before.z),
    turned: Math.abs(hit.h - before.h),
    bag: ACC.now.airbag >= 0,
    dark: ACC.now.dark,
    end: [P.x, P.z, P.h, hit.x, hit.z, hit.h, ACC.now.energy],
  };
}

test('a tap leaves the car whole and is over quickly, 50 km/h crushes it and fires the airbag', () => {
  const tap = driveInto(4);
  const middle = driveInto(25);
  const hard = driveInto(50);
  assert.ok(tap.dent < 0.03 && tap.pushed < 0.2 && !tap.bag, JSON.stringify(tap));
  assert.ok(tap.seconds < 1.1, `${tap.seconds} s`);
  assert.ok(middle.dent > tap.dent + 0.05 && hard.dent > middle.dent * 1.5, `${middle.dent} and ${hard.dent}`);
  assert.ok(hard.bag && !middle.bag);
  assert.ok(hard.pushed > 2 && hard.pushed < 7, `pushed ${hard.pushed} m`);
  assert.ok(hard.seconds > 1.5 && hard.seconds < 2.7, `${hard.seconds} s`);
  endAccident();
});

test('a car hit off its middle turns, and a heavy truck hardly moves', () => {
  const middle = driveInto(45);
  const corner = driveInto(45, { aside: 1 });
  assert.ok(corner.turned > 0.15 && middle.turned < 0.03, `${corner.turned} and ${middle.turned}`);
  const truck = driveInto(45, { type: 'truck', len: 11.5, wid: 2.5, ahead: 10 });
  assert.ok(truck.pushed < middle.pushed / 5, `${truck.pushed} against ${middle.pushed}`);
  assert.ok(truck.dent > middle.dent * 1.3 && truck.otherDent < truck.dent);
  endAccident();
});

test('a wall and a post in a made-up town stop the car and stay where they are', () => {
  const into = (hl, hw, angle, aside = 0) => {
    town(3);
    setRng(mulberry32(3));
    startSimDrive('free');
    Object.assign(TR, { veh: [], ab: [], peds: [], parked: [], density: 0 });
    playerReset(P.x, P.z, 0, 50 / 3.6);
    Object.assign(P, { hand: false, gear: 'D' });
    const thing = { x: P.x + 6, z: P.z + aside, hl, hw, c: Math.cos(angle), s: Math.sin(angle) };
    const before = { ...thing };
    OBST.splice(0, OBST.length, thing);
    for (let i = 0; i < 240 && !EX.crash; i++) driveStep(DT, {}, null);
    assert.equal(EX.crash?.impact.kind, 'wall');
    startAccident(EX.crash, P);
    while (!accidentStep(DT, P));
    OBST.length = 0;
    assert.deepEqual(thing, before);
    const { bodies, change, airbag } = ACC.now;
    const depth = Math.max(...bodies.find((b) => b.car === P).dents.map((d) => d.depth));
    return { ahead: thing.x - P.x, depth, change, airbag, turned: Math.abs(P.h) };
  };
  const wall = into(5, 0.15, Math.PI / 2);
  assert.ok(wall.ahead > 1.4 && wall.ahead < 4, `stands ${wall.ahead} m before the wall`);
  assert.ok(wall.depth > driveInto(50).dent * 1.5 && wall.airbag >= 0, `${wall.depth} m`);
  const slant = into(8, 0.15, 0.35, 1);
  assert.ok(slant.change < wall.change * 0.7 && slant.turned > 0.1, JSON.stringify(slant));
  const post = into(0.1, 0.1, 0, 0.7);
  assert.ok(post.ahead > 1 && post.depth > 0.2 && post.turned > 0.1, JSON.stringify(post));
  endAccident();
});

test('each impact has a sound: louder when harder, of its material, and with glass only after a hard one', () => {
  const heard = [];
  busOn('impact', (hit) => heard.push(...crashSounds(hit)));
  driveInto(4);
  assert.deepEqual(
    heard.map(([, material]) => material),
    ['car'],
  );
  const [soft] = heard.splice(0).map(([strength]) => strength);
  driveInto(50);
  assert.deepEqual(
    heard.slice(0, 2).map(([, material]) => material),
    ['car', 'glass'],
  );
  assert.ok(soft < 0.2 && heard[0][0] > 0.9, `${soft} and ${heard[0][0]}`);
  assert.ok(heard.every(([strength]) => strength > 0 && strength <= 1));
  const hit = { own: true, speed: 8, change: 9 };
  for (const what of ['car', 'truck', 'wall', 'post', 'barrier'])
    for (const [, material] of crashSounds({ ...hit, what })) assert.ok(EFFECT_NAMES.includes(material), material);
  assert.equal(crashSounds({ ...hit, what: 'wall' })[0][1], 'wall');
  assert.equal(crashSounds({ ...hit, what: 'post' })[0][1], 'metal');
  endAccident();
});

test('an impact keeps the momentum and never makes energy', () => {
  const size = { len: 4.3, wid: 1.8, stiff: 9e5 };
  for (const [aside, h, mass] of [
    [0, Math.PI, 1400],
    [1.1, Math.PI, 1400],
    [-1.4, 1.9, 12000],
  ]) {
    const a = Object.assign(newBodyOf({ x: 0, z: 0, h: 0, mass: 1400, ...size }), { vx: 14, w: 0.2 });
    const reach = 2.15 + 2.15 * Math.abs(Math.cos(h)) + 0.9 * Math.abs(Math.sin(h));
    const b = Object.assign(newBodyOf({ x: reach - 0.2, z: aside, h, mass, ...size }), { vx: -6, vz: 2 });
    const sum = () => ({
      x: a.mass * a.vx + b.mass * b.vx,
      z: a.mass * a.vz + b.mass * b.vz,
      turn: [a, b].reduce((n, o) => n + o.w / o.turn + o.mass * (o.x * o.vz - o.z * o.vx), 0),
      energy: [a, b].reduce((n, o) => n + (o.mass * (o.vx ** 2 + o.vz ** 2) + o.w ** 2 / o.turn) / 2, 0),
    });
    const before = sum();
    const hit = strike(a, b, contactOf(a, b));
    while (strikeStep(hit, 1 / 240));
    const after = sum();
    for (const k of ['x', 'z', 'turn']) assert.ok(Math.abs(after[k] - before[k]) < 1, `${k} ${before[k]} ${after[k]}`);
    assert.ok(Math.abs(before.energy - after.energy - hit.energy) < 1, 'the lost energy bends the metal');
    assert.ok(hit.energy > 0);
  }
});

test('an accident adds no field to a car that is not named', () => {
  const unnamed = (car, fields) => Object.keys(car).filter((name) => !(name in fields));
  const { hit } = driveInto(50, { type: 'car' });
  assert.deepEqual([unnamed(P, PLAYER_FIELDS), unnamed(hit, { ...VEHICLE_FIELDS, parked: 0 })], [[], []]);
  endAccident();
});

test('the same seed gives the same accident', () => {
  assert.deepEqual(driveInto(40, { aside: 0.7 }).end, driveInto(40, { aside: 0.7 }).end);
  endAccident();
});

test('the picture is dark for a person or a cyclist, and nothing of the impact is worked out', () => {
  for (const other of [
    { type: 'ped', len: 0.5, wid: 0.5 },
    { type: 'bike', len: 1.8, wid: 0.6 },
  ]) {
    const hit = { ...other, x: P.x + 2.3, z: P.z, h: 0, v: 0 };
    assert.ok(startAccident({ impact: { kind: 'traffic', hit, sv: 9 } }, P).dark, other.type);
    for (let i = 0; i < 30; i++) accidentStep(DT, P);
    assert.equal(ACC.now.bodies.length, 0, other.type);
    assert.equal(hit.x, P.x + 2.3, other.type);
  }
  endAccident();
});

test('the picture is dark before a pushed car reaches a person on the pavement', () => {
  const { hit } = driveInto(50);
  const { bodies } = ACC.now;
  ACC.now.done = false;
  const van = bodies.find((b) => b.car === hit);
  const ahead = (gap) => ({ x: van.x + Math.cos(van.h) * (van.hl + gap), z: van.z + Math.sin(van.h) * (van.hl + gap) });
  walkerNear(ahead(0.5));
  assert.ok(!ACC.now.dark, 'the car stands still');
  van.vx = 5;
  walkerNear(ahead(2));
  assert.ok(!ACC.now.dark, 'the person is far away');
  walkerNear(ahead(0.8));
  assert.ok(ACC.now.dark);
  endAccident();
  walkerNear(ahead(0));
  assert.equal(ACC.now, null);
});

test('after the accident the cars are whole, and a parked car stands where it stood', () => {
  const { hit, before } = driveInto(50);
  assert.deepEqual([P.rpm, P.haz, P.stalled], [0, true, true], 'the engine stops and the hazard lights blink');
  recoverCar();
  assert.equal(ACC.now, null);
  assert.ok(!P.wreck && !hit.wreck && !P.haz && !P.stalled);
  assert.deepEqual({ x: hit.x, z: hit.z, h: hit.h }, before);
  driveInto(50);
  startSimDrive('free');
  assert.equal(ACC.now, null);
  assert.ok(!P.wreck);
});

function bonnet() {
  const positions = [];
  const index = [];
  const at = (x, z) => positions.push(x, 0.8, z);
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 4; j++) at(2.15 - i * 0.2, -0.8 + j * 0.4);
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++) {
      const a = i * 5 + j;
      index.push(a, a + 1, a + 5, a + 1, a + 6, a + 5);
    }
  const array = Float32Array.from(positions);
  return [{ position: { array, itemSize: 3 } }, Uint16Array.from(index)];
}

test('the metal bends in at the contact, deeper for a harder impact, and stays closed', () => {
  const dent = (depth) => ({ x: 2.15, z: 0, nx: -1, nz: 0, depth, width: 1.8 });
  const front = (depth) => {
    const [attributes, index] = bonnet();
    const whole = attributes.position.array.slice();
    const mesh = dentMesh(attributes, index, [dent(depth)]);
    assert.deepEqual(attributes.position.array, whole, 'the shared mesh stays whole');
    const at = mesh.attributes.position.array;
    assert.ok(at.every(Number.isFinite));
    const edges = new Map();
    for (let i = 0; i < mesh.index.length; i += 3)
      for (const [p, q] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const key = [mesh.index[i + p], mesh.index[i + q]].sort((a, b) => a - b).join();
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    const ends = new Map();
    for (const [key, n] of edges) {
      if (n !== 1) continue;
      for (const v of key.split(',')) ends.set(v, (ends.get(v) ?? 0) + 1);
    }
    assert.ok(
      [...ends.values()].every((n) => n === 2),
      'no crack inside',
    );
    return Math.max(...at.filter((_, i) => i % 3 === 0));
  };
  const [small, large] = [front(0.08), front(0.35)];
  assert.ok(small < 2.15 && large < small - 0.15, `${small} and ${large}`);
});

test('a dent is deepest at the contact, runs out softly and has no jagged edges', () => {
  const dent = { x: 2.15, z: 0.1, nx: -1, nz: 0, depth: 0.3, width: 1.8 };
  const moved = (x, y, z) => {
    const p = bend([dent], [x, y, z]);
    return [p[0] - x, p[1] - y, p[2] - z];
  };
  let [near, far] = [0, 0];
  for (let z = -0.8; z < 0.8; z += 0.05)
    for (let y = 0.4; y < 1.5; y += 0.05) {
      const a = moved(2.1, y, z);
      const b = moved(2.1, y, z + 0.05);
      const step = Math.hypot(...a.map((v, k) => v - b[k]));
      assert.ok(
        step < dent.depth * 0.15,
        `${step.toFixed(3)} m between neighbours at ${y.toFixed(2)}, ${z.toFixed(2)}`,
      );
      near = Math.max(near, -a[0]);
      far = Math.max(far, -moved(1.2, y, z)[0]);
    }
  assert.ok(near > 0.25 && near < 0.42 && far < 0.03, `${near} and ${far}`);
});

test('the folds in the bonnet have a few sharp edges, and the metal has no gap there', () => {
  const [{ position }, index] = bonnet();
  const count = position.array.length / 3;
  const normal = { array: new Float32Array(count * 3).map((_, i) => Number(i % 3 === 1)), itemSize: 3 };
  const dents = [{ x: 2.15, z: 0, nx: -1, nz: 0, depth: 0.35, width: 1.8 }];
  const soft = dentMesh({ position, normal }, index, dents);
  const sharp = dentMesh({ position, normal }, index, dents, { sharp: true });
  const places = ({ attributes: { position: p }, index: order }) =>
    Array.from(order, (v) => p.array.slice(v * 3, v * 3 + 3).join());
  assert.deepEqual(places(sharp), places(soft), 'every triangle stays where it was');
  const [few, more] = [soft, sharp].map((m) => m.attributes.position.array.length / 3);
  assert.ok(more > few && more < few * 2, `${few} and ${more} corners`);
  assert.ok(sharp.attributes.normal.array.every(Number.isFinite));
});

test('the page says the speed and what ten less would have changed', () => {
  assert.equal(crashFacts(0.1), null);
  const { de, en } = crashFacts(50 / 3.6);
  assert.equal(de, 'Du warst 50 km/h schnell. Mit 40 km/h wäre der Aufprall etwa 36 % schwächer gewesen.');
  assert.equal(en, 'You were driving at 50 km/h. At 40 km/h, the impact would have been about 36% weaker.');
  assert.match(crashFacts(5 / 3.6).de, /^[^.]*5 km\/h[^.]*\.$/);
});
