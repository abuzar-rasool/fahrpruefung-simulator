import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { EX, connFor, exLook, mirrorOk, shJudge } from '../../js/sim/examiner.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { lookNeed, turnSide } from '../../js/ui/lookneed.js';
import { cameraOn } from '../helpers/camera.js';
import { exam } from '../helpers/game.js';

test.before(() => cameraOn());

function approach(metres, turn = 'left', type = 'light') {
  exam();
  for (const n of MAP.nodeList) {
    if (n.type !== type || !n.connMap) continue;
    for (const [edgeId, list] of Object.entries(n.connMap)) {
      const c = list.find((q) => q.turn === turn && !q.closed && !q.bike);
      const e = MAP.edges[edgeId];
      const lane = e && e.lane[e.nb === n ? 0 : 1];
      if (!c || !lane || lane.len < metres + 10) continue;
      const q = lane.at(lane.len - metres - 2.2);
      playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
      P.hand = false;
      updatePlayerNav(P);
      if (P.apNode !== n || !connFor(n, P.e, c.out.id)) continue;
      EX.started = true;
      EX.t = 100;
      EX.plan = [{ node: n.id, out: c.out.id, said: true }];
      EX.look = { shL: -99, shR: -99, mirror: -99 };
      EX.lookHist = { shL: [], shR: [] };
      return n;
    }
  }
  throw new Error('no approach found');
}

test('the hint and the examiner use the same rule for mirror and shoulder', () => {
  approach(20);
  assert.equal(turnSide(), -1);
  for (const ago of [0, 1, 3, 5, 8, 12, 25]) {
    EX.t = 100 - ago;
    EX.look.mirror = EX.t;
    EX.lookHist = { shL: [], shR: [] };
    exLook('shL');
    EX.t = 100;
    const need = lookNeed();
    assert.equal(need.mirror, !mirrorOk(-1, EX.t), 'mirror ' + ago);
    assert.equal(need.shoulder, shJudge(-1, EX.t, EX.t) !== null, 'shoulder ' + ago);
  }
});

test('no hint gives a turn away before the examiner has announced it', () => {
  approach(20);
  EX.plan[0].said = false;
  assert.equal(turnSide(), 0);
  assert.equal(lookNeed(), null);
});

test('a look over the wrong shoulder does not end the hint', () => {
  approach(20);
  exLook('shR');
  assert.equal(lookNeed().shoulder, true);
  exLook('shL');
  assert.equal(lookNeed().shoulder, false);
});

test('the mirror is asked for first and the shoulder only close to the turn', () => {
  approach(50, 'right');
  assert.deepEqual(lookNeed(), { side: 1, mirror: true, shoulder: false, around: false });
  approach(20, 'right');
  assert.equal(lookNeed().shoulder, true);
});

test('without the camera only the shoulder check is asked for', (t) => {
  cameraOn(false);
  t.after(() => cameraOn());
  approach(50, 'right');
  assert.deepEqual(lookNeed(), { side: 1, mirror: false, shoulder: false, around: false });
  approach(20, 'right');
  assert.deepEqual(lookNeed(), { side: 1, mirror: false, shoulder: true, around: false });
});

test('a driver who follows the shoulder hint once gets no fault for looking too early, at any speed', () => {
  for (const speed of [2.2, 4.4, 7, 8.3, 11]) {
    approach(50, 'right');
    P.v = speed;
    let asked = 0;
    let left = 50;
    let reaction = 0;
    for (; left > 0; left -= speed / 60) {
      P.apDist = left;
      EX.t += 1 / 60;
      EX.dist += speed / 60;
      exLook('mirror');
      if (!lookNeed().shoulder) continue;
      reaction += 1 / 60;
      if (reaction < 0.8) continue;
      exLook('shR');
      asked++;
      reaction = 0;
    }
    EX.t += 1;
    assert.equal(asked, 1, speed + ' m/s: asked once');
    assert.equal(shJudge(1, EX.t), null, speed + ' m/s: no fault');
  }
});

test('nothing is asked for while waiting at a red light', () => {
  const n = approach(2);
  P.v = 0;
  for (let i = 0; i < 100 && sigState(n, P.e.id, TR.time, 'left') !== 'r'; i++) TR.time += 1;
  assert.equal(lookNeed(), null);
  for (let i = 0; i < 100 && sigState(n, P.e.id, TR.time, 'left') !== 'g'; i++) TR.time += 1;
  assert.equal(lookNeed().shoulder, true);
});

test('pulling out from the kerb asks for the mirror and the left shoulder', () => {
  approach(50);
  EX.started = false;
  assert.deepEqual(lookNeed(), { side: -1, mirror: true, shoulder: true, around: false });
});
