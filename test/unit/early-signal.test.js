import test from 'node:test';
import assert from 'node:assert/strict';
import { laneTask } from '../../js/core/lane-choice.js';
import { MAP } from '../../js/core/map.js';
import { ringPart, signalSide } from '../../js/core/roundabouts.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, connFor, exStep, forkSide } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { endNode, updatePlayerNav } from '../../js/sim/traffic.js';
import { closeCity } from '../helpers/exam-drive.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';
import { drive } from '../helpers/scene-driver.js';
import { car } from '../helpers/scene-traffic.js';

const SPEED = 8;
const BEFORE = 20;
const SEEN_AFTER = 0.6;
const HARD = -3;

test.after(closeCity);

const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.far && !ringPart(c) && c.node.type !== 'pass';
const turnTo = (c, side) => c.node.connMap[c.in.id].find((o) => isOpen(o) && signalSide(o) === side);

function waysToAskedLaneOrFork() {
  const ways = MAP.nodeList.flatMap(({ conns }) => conns || []);
  return ways
    .filter((c) => isOpen(c) && c.turn === 'straight' && laneInto(c).len > BEFORE + P.len)
    .flatMap((c) => {
      const after = endNode(c.out, c.outIdx).connMap?.[c.out.id] || [];
      return after
        .filter((next) => isOpen(next) && connFor(c.node, c.in, c.out.id, next.out.id) === c)
        .filter((next) => laneTask(next.in, next.inIdx, next) || forkSide(next.node, next.in, next))
        .map((next) => ({ c, next, fork: forkSide(next.node, next.in, next) }));
    });
}

const called = ({ node, out }) => ({ node: node.id, out: out.id, said: true, said2: true, calledAt: 0 });

function askedAt({ c, next, fork }) {
  putCar(c.in, c.inIdx, BEFORE, SPEED, 'exam');
  EX.t = 60;
  EX.plan = [c, next].map(called);
  moveTo(laneInto(c), laneInto(c).len - BEFORE, SPEED);
  updatePlayerNav(P);
  exStep(DT);
  return EX.laneWish?.side ?? fork;
}

function drivesWithSignal(place, way, side) {
  const from = laneInto(place.c);
  askedAt(place);
  P.ind = side;
  const seen = { before: false, inside: Infinity };
  for (let s = -BEFORE; s < way.poly.len + P.len; s += SPEED * DT) {
    if (s <= 0) moveTo(from, from.len + s, SPEED);
    else if (s <= way.poly.len) moveTo(way.poly, s, SPEED);
    else moveTo(way.out.lane[way.outIdx], s - way.poly.len, SPEED);
    updatePlayerNav(P);
    if (P.apNode === way.node && signalSide(P.apConn) === side) seen.before = true;
    if (P.jx?.node === way.node && signalSide(P.conn) === side) seen.inside = Math.min(seen.inside, s);
    exStep(DT);
  }
  return seen;
}

for (const { id } of CITIES)
  test(`${id}: a signal for the lane or fork behind a junction is not taken for a turn at this junction`, () => {
    useTown(id);
    const wrong = [];
    for (const place of waysToAskedLaneOrFork()) {
      const side = askedAt(place);
      const turn = side && turnTo(place.c, side);
      if (!turn) continue;
      const name = `${place.c.id}, then ${place.next.id}`;
      const { before, inside } = drivesWithSignal(place, place.c, side);
      if (before || inside < Infinity) wrong.push(`${name}: taken for ${turn.id}`);
      if (EX.faults.some(({ code }) => code === 'indwrong')) wrong.push(`${name}: a mistake for the signal`);
      if (drivesWithSignal(place, turn, side).inside > SEEN_AFTER * turn.poly.len)
        wrong.push(`${name}: who turns there after all is seen too late`);
    }
    assert.deepEqual(wrong, []);
  });

const FORK = { town: 'frankfurt-rebstock', from: 'q133', junction: 'Q73', street: 'q269', left: 'q180' };

function meetsOncomingCar(metres, { turnsLeft = false, ...habits } = {}) {
  useTown(FORK.town);
  const junction = MAP.nodes[FORK.junction];
  const towards = (id) => (MAP.edges[id].nb === junction ? 0 : 1);
  const straightOn = connFor(junction, MAP.edges[FORK.from], FORK.street, FORK.left);
  const fork = connFor(endNode(straightOn.out, straightOn.outIdx), straightOn.out, FORK.left);
  let other;
  let hardest = 0;
  const seen = drive(
    {
      ...{ from: FORK.from, dir: towards(FORK.from), back: 60, v: 12 },
      to: turnsLeft ? turnTo(straightOn, -1).out.id : FORK.left,
      traffic: () => {
        EX.plan = [straightOn, fork].map(called);
        other = car({ on: FORK.street, dir: towards(FORK.street), to: FORK.from, metres, kmh: 45 });
      },
      act: () => {
        P.ind = -1;
        hardest = Math.min(hardest, other.acc);
      },
      until: () => P.lastEdge.id !== FORK.from && other.e.id === FORK.from,
    },
    { kmh: 45, ...habits },
  );
  return { ...seen, hardest };
}

test('an oncoming car drives on when the learner already signals for the fork behind the junction', () => {
  for (const metres of [50, 60, 70, 80, 90]) {
    const { faults, arrived, hardest } = meetsOncomingCar(metres);
    assert.ok(arrived, `${metres} m`);
    assert.deepEqual(faults, [], `${metres} m`);
    assert.ok(hardest > HARD, `${metres} m: brakes with ${hardest.toFixed(1)}`);
  }
});

test('a learner who turns left there after all, in front of the oncoming car, still gets the right-of-way mistake', () => {
  for (const metres of [80, 90, 100]) {
    const { faults } = meetsOncomingCar(metres, { turnsLeft: true, givesWay: false });
    assert.ok(faults.includes('rowH') || faults.includes('crash'), `${metres} m: ${faults}`);
  }
});
