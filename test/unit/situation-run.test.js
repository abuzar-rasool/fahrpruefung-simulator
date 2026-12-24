import test from 'node:test';
import assert from 'node:assert/strict';
import { quietStraight } from '../../js/core/exam-route.js';
import { MAP } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { CITIES } from '../../js/data/cities.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { EX, exInit, pedChecks } from '../../js/sim/examiner.js';
import {
  aimAt,
  approach,
  arrival,
  junctionsAhead,
  letWalk,
  notePassing,
  ownSignal,
  stageCrossing,
} from '../../js/sim/meeting.js';
import { P, playerReset } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { SITUATIONS, castOf, situationOf, startPlaces } from '../../js/sim/situations.js';
import { surpriseCame } from '../../js/sim/surprises.js';
import { TR, endNode, mkVeh, placeOnLane, trafficInit, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { useRoute } from '../helpers/mock-test.js';
import { driveWithCare, placesOnMap, tryPlace } from '../helpers/planned-place.js';

const TRIES = 3;
const cities = CITIES.filter(({ mockTest }) => mockTest);

function meetsOne(id) {
  const tried = [];
  for (const planned of placesOnMap(id).take(TRIES)) {
    const { name, problems, missed } = tryPlace(planned);
    assert.deepEqual(problems, [], name);
    if (!missed.length) return true;
    tried.push(`${name}: ${missed}`);
  }
  assert.ok(tried.length < TRIES, tried.join('\n'));
  return false;
}

test('a careful driver meets each kind of situation without a fault, one who ignores it gets the fault that belongs to it', async (t) => {
  const neverMet = new Set(SITUATIONS.map(({ id }) => id));
  for (const city of cities)
    await t.test(city.id, () => {
      useRoute(city, 1);
      for (const { id } of SITUATIONS) if (meetsOne(id)) neverMet.delete(id);
    });
  assert.deepEqual([...neverMet], []);
});

function turnWithPeople(fits) {
  for (const city of cities.toReversed()) {
    useRoute(city, 1);
    const planned = placesOnMap('turnPeds').find(fits);
    if (planned) return planned;
  }
  throw new Error('no city has such a turn');
}
const faultCodes = () => EX.faults.filter(({ sev }) => sev > 0).map(({ code }) => code);
const peopleAtATurn = () => turnWithPeople(({ conn }) => conn.out.lane[1 - conn.outIdx]);
const roomBefore = ({ in: e, inIdx }) => e.lane[inIdx].len;

test('a planned situation comes at the next fitting junction when its own is no longer on the way', () => {
  const planned = peopleAtATurn();
  assert.equal(driveWithCare({ ...planned, ahead: -1 }).state, 'met');
});

test('no situation comes shortly after a surprise', () => {
  let surprise = null;
  let situation = null;
  const watch = () => {
    if (surprise == null) surpriseCame('child', (surprise = EX.t));
    if (RUN.now) situation ??= EX.t;
  };
  assert.equal(driveWithCare(peopleAtATurn(), { watch }).state, 'met');
  assert.ok(situation - surprise > 10, `${situation - surprise} s later`);
});

test('no situation starts in the calm first minute of a mock test', () => {
  const planned = placesOnMap('leftOncoming').next().value;
  const calm = () => Object.assign(EX, { mode: 'exam', pullOutT: EX.t });
  assert.equal(driveWithCare(planned, { watch: calm }).state, 'nothing came');
});

test('nothing is prepared at a junction that lies behind an exercise which is still to come', () => {
  const planned = turnWithPeople(({ ahead, spot }) => ahead > 0 && quietStraight(MAP.edges[spot.plan[0].out]));
  const [exercise, ...rest] = planned.spot.plan;
  const spot = { ...planned.spot, plan: [{ ...exercise, task: 'gb' }, ...rest] };
  let tooEarly = false;
  const watch = () => {
    tooEarly ||= !!RUN.now && EX.plan.some(({ node, task }) => task && node === exercise.node);
  };
  driveWithCare({ ...planned, spot }, { watch });
  assert.equal(tooEarly, false);
  assert.ok(EX.faults.some(({ code }) => code === 'gbok'));
});

test('behind the last junction before a dead end there is no other junction', () => {
  useRoute(cities.at(-1), 1);
  const intoDeadEnd = ({ bike, closed, out, outIdx }) => !bike && !closed && endNode(out, outIdx).type === 'deadend';
  const { node, in: e, inIdx: dir, out } = MAP.nodeList.flatMap(({ conns }) => conns).find(intoDeadEnd);
  startSimDrive('free', true, { edgeId: e.id, dir, s: 20, v: 5, plan: [{ node: node.id, out: out.id }] });
  assert.deepEqual(
    junctionsAhead().map(({ n }) => n.id),
    [node.id],
  );
});

test('somebody who comes fast to a turn is still expected to take it slowly, so nobody crosses too early', () => {
  const { conn, spot } = peopleAtATurn();
  const { len } = conn.in.lane[conn.inIdx];
  startSimDrive('free', true, { ...spot, edgeId: conn.in.id, dir: conn.inIdx, s: len - 25, v: 13, plan: [] });
  const S = { node: conn.node, conn };
  const seconds = arrival(S, conn.poly.len, false) - arrival(S, 0, false);
  assert.ok(seconds > conn.poly.len / 7, `through the turn in ${seconds.toFixed(1)} s`);
});

test('when the light turns yellow, only somebody who can no longer stop is expected to drive on', () => {
  const { conn, spot } = turnWithPeople(({ conn: c }) => c.node.type === 'light' && roomBefore(c) > 50);
  const S = { node: conn.node, conn };
  const secondsToTheLine = (metres) => {
    const s = roomBefore(conn) - metres;
    startSimDrive('free', true, { ...spot, edgeId: conn.in.id, dir: conn.inIdx, s, v: 12, plan: [] });
    for (const signal of ['g', 'y']) while (ownSignal(S) !== signal) TR.time += DT;
    return arrival(S, 0);
  };
  assert.ok(secondsToTheLine(10) < 3);
  assert.ok(secondsToTheLine(40) > 10);
});

test('people step onto the road only as long as the learner can still stop', () => {
  const { conn } = peopleAtATurn();
  for (const [metres, state] of [
    [15, 'kerb'],
    [30, 'cross'],
  ]) {
    const S = { conn };
    TR.density = 0;
    trafficInit(P);
    stageCrossing(S, 1);
    const [person] = S.crossers;
    const { x, z, dx, dz } = person.meet;
    const back = metres + P.len / 2;
    playerReset(x - dx * back, z - dz * back, Math.atan2(dz, dx), 8);
    person.delay = 0;
    for (let t = 0; t < 3; t += DT) trafficStep(DT);
    assert.equal(person.state, state, `${metres} m before the crossing at 29 km/h`);
  }
});

test('whoever drives on while people cross gets a fault, also when they just manage to run off the road', () => {
  const { conn } = peopleAtATurn();
  const S = { conn, node: conn.node };
  let ran = 0;
  for (const metres of [9, 12, 15, 18]) {
    TR.density = 0;
    trafficInit(P);
    exInit('exam', P);
    EX.started = true;
    stageCrossing(S, 1);
    const [person] = S.crossers;
    const { x, z, dx, dz } = person.meet;
    Object.assign(person, { state: 'kerb', kerbT: 0, delay: 0 });
    Object.assign(person, { x: person.cx - person.dirX * conn.out.hw, z: person.cz - person.dirZ * conn.out.hw });
    playerReset(x - dx * 30, z - dz * 30, Math.atan2(dz, dx), 0);
    for (let t = 0; t < 1; t += DT) trafficStep(DT);
    const back = metres + P.len / 2;
    playerReset(x - dx * back, z - dz * back, Math.atan2(dz, dx), 5);
    for (let t = 0; t < (metres + 6) / 5; t += DT) {
      Object.assign(P, { x: P.x + dx * 5 * DT, z: P.z + dz * 5 * DT });
      EX.t += DT;
      trafficStep(DT);
      updatePlayerNav(P);
      pedChecks();
    }
    if (person.pushedT == null) continue;
    ran++;
    assert.ok(
      faultCodes().some((code) => code === 'pedturn' || code === 'pednear'),
      `${metres} m: ${faultCodes()}`,
    );
    assert.ok(!EX.faults.some(({ code }) => code === 'pedturnok'), `${metres} m: praised`);
  }
  assert.ok(ran >= 2, `only ${ran} people had to run`);
});

test('people cross a narrow one-way street one after the other, so whoever does not wait gets a fault there too', () => {
  const planned = turnWithPeople(({ conn }) => conn.out.oneway && conn.out.hw <= 2);
  const { name, problems, missed } = tryPlace(planned);
  assert.deepEqual({ problems, missed }, { problems: [], missed: [] }, name);
});

test('people wait at the kerb while the learner stands at a red light and cross when it turns green', () => {
  const { conn, spot } = turnWithPeople(({ conn: c }) => c.node.type === 'light' && roomBefore(c) > 20);
  startSimDrive('free', true, {
    ...spot,
    edgeId: conn.in.id,
    dir: conn.inIdx,
    s: roomBefore(conn) - 4,
    plan: [],
    v: 0,
  });
  TR.density = 0;
  trafficInit(P);
  const S = { node: conn.node, conn, walking: true };
  stageCrossing(S, 2);
  for (const p of S.crossers) {
    const toKerb = conn.out.hw + 0.4;
    Object.assign(p, { state: 'kerb', kerbT: 0, delay: 0, x: p.cx - p.dirX * toKerb, z: p.cz - p.dirZ * toKerb });
  }
  const statesAt = (signal) => {
    while (ownSignal(S) !== signal) TR.time += DT;
    for (let t = 0; t < 0.5; t += DT) {
      letWalk(S, 4);
      trafficStep(DT);
    }
    return S.crossers.map(({ state }) => state);
  };
  assert.deepEqual(statesAt('r'), ['kerb', 'kerb']);
  assert.deepEqual(statesAt('g'), ['cross', 'cross']);
});

test('an oncoming car that waited for others and starts together with the learner was not forced to brake', () => {
  const { conn, spot, place } = placesOnMap('leftOncoming').next().value;
  startSimDrive('free', true, spot);
  const [found] = startPlaces(castOf(situationOf(place.id), conn), () => true, 10, Infinity);
  const S = { node: conn.node, conn };
  const other = aimAt(
    S,
    approach('car', found.conn, found.start, () => true),
    0,
  );
  Object.assign(P, { conn, jx: { node: conn.node }, s: 2, v: 3 });
  for (const tookPrio of [false, true]) {
    S.forced = false;
    S.actors = [Object.assign(other, { tookPrio, lead: P, acc: -6, brakedT: null })];
    notePassing(S);
    assert.equal(S.forced, !tookPrio);
  }
});

test('people cross in front of a car that waits behind the crossing, not through one that stands on it', () => {
  const planned = peopleAtATurn();
  for (const [behind, state] of [
    [3, 'met'],
    [-2, 'apart'],
  ]) {
    const waiting = mkVeh('car');
    const watch = () => {
      if (!RUN.now) return;
      const { conn, crossers } = RUN.now;
      const { out: e, outIdx } = conn;
      const { cs } = crossers[0];
      const crossing = outIdx === 1 ? cs - e.trimA : e.len - e.trimB - cs;
      placeOnLane(waiting, e, 1 - outIdx, crossing - behind - waiting.len / 2);
      waiting.v = 0;
      if (!TR.veh.includes(waiting)) TR.veh.push(waiting);
    };
    assert.equal(driveWithCare(planned, { watch }).state, state, `${behind} m behind the crossing`);
  }
});
