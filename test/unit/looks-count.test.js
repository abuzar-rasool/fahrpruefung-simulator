import test from 'node:test';
import assert from 'node:assert/strict';
import { D as DEG, HT, P, SIM, ease, head, looks, reset, run } from '../helpers/virtual-head.js';
import { INPUT } from '../../js/input/controls.js';
import { exLook } from '../../js/sim/examiner.js';
import { kerbStop } from '../helpers/examiner-scenes.js';
import { drive } from '../helpers/scene-driver.js';
import { useSceneTown } from '../helpers/scene-town.js';
import { lampShows } from '../helpers/scene-traffic.js';

const DT = 1 / 60;
const STANDS = 9;
const green = (D) => lampShows(D.way.conns[0], 'g', 9);
const turn = (to) => ({ from: 'light.west', to: 'light.' + to, back: 90, traffic: green });
const beforeTheMove = (D) => {
  const next = D.manoeuvres[0];
  return (next.from - D.front) / Math.max(P.v, 0.1);
};
const MOVES = {
  'turning right': { scene: turn('south'), side: -1, fault: 'sh', left: beforeTheMove },
  'turning left': { scene: turn('north'), side: 1, fault: 'sh', left: beforeTheMove },
  'changing lanes': {
    scene: { from: 'widening', at: 40, stopShort: 250, moves: [{ at: 100, by: -3, over: 40 }] },
    side: 1,
    fault: 'lcSh',
    left: beforeTheMove,
  },
  'pulling out': {
    scene: { ...kerbStop, stands: { at: 81, seconds: STANDS } },
    side: 1,
    fault: 'pullSh',
    left: (D) => (D.stood ? STANDS - D.stood : Infinity),
  },
};
const JUST_BEFORE = [2, 1.2, 0.5];
const LOOKS = {
  'a tap on the key': { key: 0.1 },
  'the key held for 1 s': { key: 1 },
  'the key held for 3 s': { key: 3 },
  'a short head turn': { turned: 0.3 },
  'the head turned for 2.5 s': { turned: 2.5 },
};

function looking({ key, turned }, { side, left }, early) {
  let since = null;
  reset();
  SIM.opt.htMode = 'direct';
  INPUT.held.clear();
  HT.on = !key;
  INPUT.lookKeys = !!key;
  const code = INPUT.map[side > 0 ? 'shL' : 'shR'][0];
  return (D) => {
    if (left(D) <= early) since ??= D.t;
    const t = since == null ? -1 : D.t - since;
    if (key && t === 0) INPUT.tap = side > 0 ? 'shL' : 'shR';
    if (key && t >= 0 && t < key) INPUT.held.add(code);
    else INPUT.held.delete(code);
    if (turned && t >= 0)
      head.yaw = side * (t < 0.25 + turned ? ease(0, 30 * DEG, 0.25)(t) : ease(30 * DEG, 0, 0.3)(t - 0.25 - turned));
    const before = looks.length;
    run(DT);
    for (const { k } of looks.slice(before)) if (k !== 'mirror') exLook(k);
    exLook('mirror');
  };
}

function faultsWith(look, move, early) {
  useSceneTown();
  try {
    return drive(move.scene, { shoulder: false, act: looking(look, move, early) }).faults;
  } finally {
    INPUT.held.clear();
    HT.on = true;
  }
}

for (const [what, move] of Object.entries(MOVES))
  test(`${what}: every shoulder check just before it counts, with the key and with the camera`, () => {
    for (const [name, look] of Object.entries(LOOKS))
      for (const early of (look.key || look.turned) > 2 ? [4, 3, ...JUST_BEFORE] : JUST_BEFORE)
        assert.deepEqual(faultsWith(look, move, early), [], `${name}, ${early} s before`);
  });

for (const [what, move] of Object.entries(MOVES))
  test(`${what}: no shoulder check, or one long before, is still a mistake`, () => {
    assert.deepEqual(faultsWith({ key: 0.1 }, move, -99), [move.fault]);
    if (what === 'pulling out') assert.deepEqual(faultsWith({ key: 0.1 }, move, 8), [move.fault]);
  });
