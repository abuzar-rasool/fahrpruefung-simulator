import test from 'node:test';
import assert from 'node:assert/strict';
import { quietStraight } from '../../js/core/exam-route.js';
import { defaultProgress, recordDrive } from '../../js/core/learning.js';
import { MAP } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { hyp, mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exInit, pedChecks } from '../../js/sim/examiner.js';
import {
  aimAt,
  approach,
  arrival,
  beyondCrossing,
  junctionsAhead,
  letWalk,
  notePassing,
  ownSignal,
  stageCrossing,
} from '../../js/sim/meeting.js';
import { P, playerReset } from '../../js/sim/player.js';
import { RUN } from '../../js/sim/situation-plan.js';
import { drawByNeed, startRun } from '../../js/sim/situation-run.js';
import { SITUATIONS, castOf, situationOf, startPlaces } from '../../js/sim/situations.js';
import { surpriseCame } from '../../js/sim/surprises.js';
import {
  TR,
  endNode,
  leaveToLearner,
  mkVeh,
  placeOnLane,
  trafficInit,
  trafficStep,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { useRoute } from '../helpers/mock-test.js';
import { driveAgain, driveWithCare, driveWithoutLooking, placesOnMap, tryPlace } from '../helpers/planned-place.js';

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

function firstPlace(id, fits) {
  for (const city of cities.toReversed()) {
    useRoute(city, 1);
    const planned = placesOnMap(id).find(fits);
    if (planned) return planned;
  }
  throw new Error(`no city has such a place for ${id}`);
}
const turnWithPeople = (fits) => firstPlace('turnPeds', fits);
const carWays = () => MAP.nodeList.flatMap(({ conns }) => conns).filter((c) => !c.bike && !c.far && !c.closed);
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
  const intoDeadEnd = ({ bike, closed, in: e, inIdx, out, outIdx }) =>
    !bike && !closed && e.lane[inIdx].len < 100 && endNode(out, outIdx).type === 'deadend';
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
  let places = 0;
  const expectAt = ({ conn, spot }) => {
    const S = { node: conn.node, conn };
    const secondsToTheLine = (metres) => {
      const s = roomBefore(conn) - metres;
      startSimDrive('free', true, { ...spot, edgeId: conn.in.id, dir: conn.inIdx, s, v: 12, plan: [] });
      for (const signal of ['g', 'y']) while (ownSignal(S) !== signal) TR.time += DT;
      return arrival(S, 0);
    };
    assert.ok(secondsToTheLine(10) < 3, conn.id);
    const seconds = secondsToTheLine(40);
    const yellowAt = TR.time;
    while (ownSignal(S) !== 'g') TR.time += DT;
    const untilGreen = TR.time - yellowAt;
    assert.ok(seconds >= untilGreen, `${conn.id}: ${seconds.toFixed(1)} s, green in ${untilGreen.toFixed(1)} s`);
    places++;
  };
  for (const city of cities) {
    useRoute(city, 1);
    const atALight = ({ conn: c }) => c.node.type === 'light' && roomBefore(c) > 50;
    for (const planned of placesOnMap('turnPeds').filter(atALight).take(TRIES)) expectAt(planned);
  }
  assert.ok(places > TRIES);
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

const pastTheKerb = ({ x, z, cx, cz, dirX, dirZ, e }) => (x - cx) * dirX + (z - cz) * dirZ + e.hw;
for (const city of cities)
  test(`${city.id}: people who have to wait for the learner stand at the kerb and not on the road`, () => {
    useRoute(city, 1);
    for (const planned of placesOnMap('turnPeds').take(TRIES)) {
      let waited = 0;
      const watch = () => {
        for (const p of RUN.now?.crossers || []) {
          if (p.state !== 'kerb') continue;
          waited += DT;
          assert.ok(pastTheKerb(p) < 0, `${planned.conn.id}: ${pastTheKerb(p).toFixed(1)} m on the road`);
        }
      };
      driveWithCare(planned, { watch });
      assert.ok(waited > 0, planned.conn.id);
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

function standAtLight(conn, spot, { front = 2, ...more } = {}) {
  startSimDrive('free', true, { ...spot, edgeId: conn.in.id, dir: conn.inIdx, s: 4, plan: [], v: 0 });
  const { x, z, dx, dz } = conn.in.lane[conn.inIdx].at(roomBefore(conn) - front - P.len / 2);
  Object.assign(P, { x, z, h: Math.atan2(dz, dx) });
  updatePlayerNav(P);
  TR.density = 0;
  trafficInit(P);
  const S = { node: conn.node, conn, ...more };
  stageCrossing(S, 2);
  return S;
}

test('people wait at the kerb while the learner stands at a red light, also a little over the line, and cross when it turns green', () => {
  const { conn, spot } = turnWithPeople(({ conn: c }) => c.node.type === 'light' && roomBefore(c) > 20);
  for (const front of [2, 0, -1]) {
    const S = standAtLight(conn, spot, { front, walking: true });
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
    assert.deepEqual(statesAt('r'), ['kerb', 'kerb'], `${front} m before the line`);
    assert.deepEqual(statesAt('g'), ['cross', 'cross'], `${front} m before the line`);
  }
});

test('people at a light are across early enough, so the learner can still turn at the same green', () => {
  for (const city of cities) {
    useRoute(city, 1);
    const turns = MAP.nodeList
      .filter(({ type }) => type === 'light')
      .flatMap(({ conns }) => conns)
      .filter((c) => !c.bike && !c.closed && roomBefore(c) > 20 && castOf(situationOf('turnPeds'), c));
    for (const conn of turns.toSorted((a, b) => b.out.hw - a.out.hw).slice(0, TRIES)) {
      const S = standAtLight(conn, {});
      while (ownSignal(S) !== 'r') TR.time += DT;
      let green = 0;
      while (S.crossers.some(({ state }) => state !== 'leave')) {
        const eta = arrival(S, beyondCrossing(S));
        letWalk(S, ownSignal(S) === 'g' ? Math.min(eta, S.walkAt) : eta);
        trafficStep(DT);
        if (ownSignal(S) === 'g') green += DT;
        assert.ok(
          !green || ownSignal(S, 2) === 'g',
          `${city.id} ${conn.id}: no green left after ${green.toFixed(0)} s`,
        );
      }
      assert.ok(green > 1, `${city.id} ${conn.id}: they cross at green`);
    }
  }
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

test('a learner who stood at the line together with the oncoming car did not force it to brake', () => {
  const { conn, spot, place } = placesOnMap('leftOncoming').next().value;
  startSimDrive('free', true, spot);
  const [found] = startPlaces(castOf(situationOf(place.id), conn), () => true, 10, Infinity);
  const S = { node: conn.node, conn };
  const other = aimAt(
    S,
    approach('car', found.conn, found.start, () => true),
    0,
  );
  Object.assign(P, { conn, jx: { node: conn.node }, s: 2 });
  for (const [learner, car, forced] of [
    [0, 0, false],
    [0, 5, true],
    [3, 0, true],
  ]) {
    S.forced = false;
    S.actors = [Object.assign(other, { v: car, lead: null, acc: 0, brakedT: null, stoodToo: false })];
    P.v = learner;
    notePassing(S);
    P.v = 3;
    Object.assign(other, { lead: P, acc: -6 });
    notePassing(S);
    assert.equal(S.forced, forced, `learner ${learner} m/s, car ${car} m/s`);
  }
});

test('on a way round the block nobody comes to the junction before the learner has left it for the first time', () => {
  const metresRound = ({ conn, spot: { plan } }) => {
    const from = plan.findIndex(({ node }) => node === conn.node.id);
    return plan.slice(from, -1).reduce((metres, { out }) => metres + MAP.edges[out].len, 0);
  };
  const round = cities.flatMap((city) => {
    useRoute(city, 1);
    return [...placesOnMap('sideRoadBothWays')]
      .filter((planned) => metresRound(planned) > 0 && metresRound(planned) < 280)
      .map((planned) => {
        let wasThere = false;
        let tooEarly = false;
        const watch = () => {
          wasThere ||= EX.lastExit?.node === planned.conn.node;
          tooEarly ||= !!RUN.now && !wasThere;
        };
        const { codes } = driveWithCare(planned, { watch });
        return { name: `${city.id} ${planned.conn.id}`, tooEarly, codes };
      });
  });
  assert.ok(round.length > 0);
  assert.deepEqual(
    round.filter(({ tooEarly }) => tooEarly),
    [],
  );
});

test('everybody who comes to a junction starts on a street, not beyond its end', () => {
  useRoute(cities[0], 1);
  const beyond = carWays()
    .flatMap((c) => SITUATIONS.flatMap((sit) => castOf(sit, c)?.actors ?? []))
    .flatMap(({ starts }) => starts)
    .filter(({ s, lane }) => s > lane.len)
    .map(({ e, s, lane }) => `${e.id}: ${s.toFixed(1)} of ${lane.len.toFixed(1)} m`);
  assert.deepEqual([...new Set(beyond)], []);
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

test('who drives a mistake again meets the same situation at the same place', () => {
  useRoute(cities.at(-1), 1);
  const repeated = [];
  for (const { id } of SITUATIONS) {
    const [planned] = placesOnMap(id);
    const code = planned && driveWithoutLooking(planned).code;
    if (!code) continue;
    const again = driveAgain(EX.faults.find((fault) => fault.code === code));
    assert.deepEqual([again.id, again.state, again.codes], [id, 'met', []]);
    repeated.push(id);
  }
  assert.ok(repeated.length > 2, `only ${repeated}`);
});

test('free roam brings what went wrong more often and what goes well less often, but neither always nor never', () => {
  startRun('free');
  const [weak, known] = ['bikeRight', 'turnPeds'].map((id) => ({ sit: situationOf(id) }));
  const [wrong, well] = [[{ id: 'bikeRight', state: 'missed' }], [{ id: 'turnPeds', state: 'met' }]];
  SIM.learned = [well, well, well, wrong, [{ id: 'rvlRight', state: 'met' }]].reduce(
    (progress, done) => recordDrive(progress, 0, done),
    defaultProgress(),
  );
  const outOfThousand = () => {
    const dice = mulberry32(1);
    const drawn = Array.from({ length: 1000 }, () => drawByNeed([weak, known], 0.3, dice));
    return [weak, known].map((place) => drawn.filter((q) => q === place).length);
  };
  const [weakCame, knownCame] = outOfThousand();
  assert.ok(knownCame > 0 && weakCame > 10 * knownCame && weakCame < 500, `${weakCame} and ${knownCame}`);
  RUN.done = wrong;
  assert.ok(outOfThousand()[0] < weakCame / 3, 'the same one comes much less often in the same drive');
  SIM.learned = null;
});

test('a cyclist ahead keeps their own pace as soon as the learner is close behind them', () => {
  useRoute(cities.at(-1), 1);
  const [planned] = placesOnMap('bikeAhead');
  const paces = [];
  const watch = () => {
    const [cyclist] = RUN.now?.actors ?? [];
    if (cyclist && hyp(cyclist.x - P.x, cyclist.z - P.z) < 35 && cyclist.vb !== paces.at(-1)) paces.push(cyclist.vb);
  };
  assert.equal(driveWithCare(planned, { watch }).state, 'met');
  assert.equal(paces.length, 1, `rides at ${paces.map((v) => v.toFixed(1))} m/s`);
});

test('a cyclist who comes in close ahead when the learner drives a place again rides on at once', () => {
  const { conn, spot } = firstPlace('bikeAhead', ({ ahead, conn: c }) => ahead === 0 && roomBefore(c) > 120);
  const stage = { node: conn.node.id, ids: ['bikeAhead'] };
  startSimDrive('free', true, { ...spot, s: roomBefore(conn) - 92, v: 0, stage });
  for (let t = 0; t < 2; t += DT) driveStep(DT, {}, null);
  const [cyclist] = RUN.now.actors;
  assert.ok(hyp(cyclist.x - P.x, cyclist.z - P.z) < 40, 'close ahead');
  assert.ok(cyclist.v > 2, `rides at ${cyclist.v.toFixed(1)} m/s`);
});

test('a cyclist ahead comes only when the learner sees nobody else on the way to them', () => {
  const planned = firstPlace('bikeAhead', ({ ahead }) => ahead === 0);
  const other = mkVeh('car');
  const watch = () => {
    const [{ e, idx, metres }] = junctionsAhead();
    const { len } = e.lane[idx];
    placeOnLane(other, e, idx, Math.max(1, Math.min(len - 1, len - metres + 30)));
    other.v = P.v;
    if (!TR.veh.includes(other)) TR.veh.push(other);
  };
  assert.equal(driveWithCare(planned, { watch }).state, 'nothing came');
  assert.equal(driveWithCare(planned).state, 'met');
});

function secondsOver(street, demo) {
  useRoute(cities.at(-1), 1);
  const { conn, spot } = placesOnMap('bikeAhead').find(({ ahead }) => ahead > 0);
  startSimDrive('free', true, spot);
  P.demo = demo;
  const { e } = P;
  const { vcap, limit } = e;
  const S = { node: conn.node, conn };
  const usual = arrival(S, 0, false);
  Object.assign(e, street);
  const changed = arrival(S, 0, false);
  Object.assign(e, { vcap, limit });
  return { usual, changed };
}

test('a slow street on the way makes the learner arrive later at the junction behind it', () => {
  for (const demo of [false, true]) {
    const { usual, changed } = secondsOver({ limit: 15 }, demo);
    assert.ok(changed > usual + 3, `${usual.toFixed(1)} s, on the slow street ${changed.toFixed(1)} s`);
  }
});

test('one tight bend slows the demo drive on the whole street, but not a person', () => {
  const demo = secondsOver({ vcap: 4 }, true);
  assert.ok(demo.changed > demo.usual + 3, `${demo.usual.toFixed(1)} s, with the bend ${demo.changed.toFixed(1)} s`);
  const person = secondsOver({ vcap: 4 }, false);
  assert.equal(person.changed, person.usual);
});

test('other cars leave the way to a cyclist ahead free, but nobody sees a car change its mind', () => {
  useRoute(cities.at(-1), 1);
  setRng(mulberry32(1));
  const openWays = ({ node, in: e }) => node.connMap[e.id].filter((c) => !c.bike && !c.closed && !c.out.noAI);
  const way = carWays().find((c) => openWays(c).includes(c) && openWays(c).length > 2 && c.in.lane[c.inIdx].len > 150);
  const { len } = way.in.lane[way.inIdx];
  const car = mkVeh('car');
  TR.veh = [car];
  const keepsItsWay = (metresBefore, learnerBehind) => {
    leaveToLearner([]);
    for (let k = 0; k < 100 && car.next?.out !== way.out; k++) placeOnLane(car, way.in, way.inIdx, len - metresBefore);
    const { x, z, dx, dz } = car.poly.at(car.s);
    TR.player = { x: x - dx * learnerBehind, z: z - dz * learnerBehind, h: Math.atan2(dz, dx) };
    leaveToLearner([way.out]);
    return car.next.out === way.out;
  };
  assert.ok(!keepsItsWay(20, 500), 'nobody sees it');
  assert.ok(!keepsItsWay(100, 30), 'the learner cannot know its way yet');
  assert.ok(keepsItsWay(40, 30), 'close to the junction it keeps its way');
});

test('a learner who has to stop on the way still meets the others, who wait where nobody sees them', () => {
  useRoute(cities.at(-1), 1);
  const [planned] = placesOnMap('leftOncoming');
  const obstacle = mkVeh('car');
  let since = null;
  const watch = () => {
    if (!RUN.now || P.jx || (since != null && EX.t - since > 25)) TR.veh = TR.veh.filter((w) => w !== obstacle);
    if (!RUN.now || P.jx || since != null) return;
    since = EX.t;
    placeOnLane(obstacle, P.e, P.dir, P.e.lane[P.dir].project(P.x, P.z).s + 25);
    TR.veh.push(obstacle);
  };
  assert.equal(driveWithCare(planned, { watch }).state, 'met');
});
