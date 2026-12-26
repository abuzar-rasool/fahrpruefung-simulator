import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { closeCity } from '../helpers/exam-drive.js';
import { DT, crossJunction, moveTo, putCar, useTown } from '../helpers/district.js';
import { arrowsAllow, countRushed, laneChange, lettersOf } from '../../js/core/lane-choice.js';
import { MAP, START } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { EX, connFor, exStep } from '../../js/sim/examiner.js';
import { callDistance, metresIn, paceStep, secondsTo, spokenSeconds } from '../../js/sim/lane-call.js';
import { P } from '../../js/sim/player.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { VOICE } from '../../js/data/voice.js';

after(closeCity);

const wayTo = (inEdge, node, out) => connFor(MAP.nodes[node], MAP.edges[inEdge], out);

function listen(inEdge, node, out, { lane = 0, speed = 50, from = 400, to = 40, next = [], ind = 0 } = {}) {
  const c = wayTo(inEdge, node, out);
  const line = c.in.lanes?.[c.inIdx]?.[lane] || c.in.lane[c.inIdx];
  const v = ms(speed);
  const start = Math.min(from, line.len - 6);
  putCar(c.in, c.inIdx, start, v);
  EX.plan = [{ node, out }, ...next];
  const calls = [];
  for (let s = line.len - start - P.len / 2; s < line.len - to; s += v * DT) {
    moveTo(line, s, v);
    P.ind = ind;
    updatePlayerNav(P);
    exStep(DT);
    if (EX.said && EX.said !== calls.at(-1)?.said) calls.push({ said: EX.said, metres: P.apDist });
  }
  return calls.map(({ said, metres }) => ({
    de: said.de,
    en: said.en,
    lane: !!said.lane,
    metres,
    seconds: metres / v,
  }));
}

const recorded = ({ de, en }) => {
  const parts = [
    [VOICE.de, de.split(/ (?=Danach )/)],
    [VOICE.en, en.split(/ (?=Then )/)],
  ];
  for (const [clips, sentences] of parts)
    assert.deepEqual(
      sentences.filter((q) => !clips[q]),
      [],
    );
};

const TURN = ['Bitte biegen Sie an der nächsten Kreuzung nach links ab.', 'At the next junction, turn left.'];
const callAt = (limit, pace) => callDistance({ limit }, 0, { out: 'x' }, TURN, pace);

test('the turn is called by the seconds left at the speed driven', () => {
  for (const speed of [30, 50, 70]) {
    const v = ms(speed);
    const seconds = secondsTo(callAt(50, { v, gain: 0 }), { v, gain: 0 }, 50) - spokenSeconds(TURN);
    assert.ok(seconds >= 7 && seconds <= 10, `${speed} km/h: ${seconds} s after the sentence`);
  }
  assert.ok(callAt(100, { v: ms(100), gain: 0 }) > callAt(100, { v: ms(50), gain: 0 }) * 2);
});

test('in a queue the call waits until the junction is near, however long the queue is', () => {
  const queue = { v: 0, gain: 0 };
  assert.equal(callAt(50, queue), 40);
  assert.equal(secondsTo(80, queue, 50), Infinity);
  useTown('offenbach');
  const c = wayTo('q3397', 'Q1692', 'q2405');
  const [, left] = c.in.lanes[c.inIdx];
  for (const [metres, called] of [
    [80, false],
    [38, true],
  ]) {
    putCar(c.in, c.inIdx, metres, 0);
    EX.plan = [{ node: 'Q1692', out: 'q2405' }];
    for (let t = 0; t < 20; t += DT) {
      moveTo(left, left.len - metres - P.len / 2, 0);
      updatePlayerNav(P);
      exStep(DT);
    }
    assert.equal(!!EX.said, called, `${metres} m`);
  }
});

test('a car that pulls away is expected to reach the speed of the road', () => {
  let pace = null;
  let v = 0;
  for (let t = 0; t < 3; t += DT) pace = paceStep(pace, (v += 1.5 * DT), DT);
  assert.ok(metresIn(8, pace, 50) > v * 8 * 1.5);
  assert.ok(metresIn(60, pace, 50) < ms(50) * 60);
  const stopped = paceStep(pace, 0, DT);
  assert.deepEqual(stopped, { v: 0, gain: 0 }, 'a car that is put somewhere else starts again');
});

test('the examiner asks for the lane before the line between the lanes gets solid', () => {
  useTown('frankfurt');
  const c = wayTo('q635', 'Q143', 'q571');
  const change = laneChange(c.in, c.inIdx, 0, c, ms(30));
  assert.equal(change.changes, 2);
  const [lane, turn] = listen('q635', 'Q143', 'q571', { speed: 30 });
  assert.equal(lane.de, 'Bitte ordnen Sie sich links ein.');
  assert.equal(lane.en, 'Please move into the left lane.');
  assert.ok(lane.lane);
  const spare = (lane.metres - change.line) / ms(30);
  assert.ok(spare >= 8, `${spare} s to the last safe start`);
  assert.equal(turn.de, 'Bitte biegen Sie an der Ampel nach links ab.');
  assert.ok(turn.metres < lane.metres - 40);
});

test('where the next road is straight on, the lane sentence says so', () => {
  useTown('offenbach');
  const [first] = listen('q29', 'Q13', 'q30', { speed: 75 });
  assert.equal(first.de, 'Bitte ordnen Sie sich links ein, wir fahren geradeaus weiter.');
  assert.equal(first.en, 'Please move into the left lane; we are going straight on.');
  useTown('frankfurt');
  const [middle] = listen('q682', 'Q136', 'q208');
  assert.equal(middle.de, 'Bitte wechseln Sie einen Fahrstreifen nach links, wir fahren geradeaus weiter.');
});

test('without lane arrows the lane and the turn come in one call when both are due', () => {
  useTown('offenbach');
  const [call, ...more] = listen('q3397', 'Q1692', 'q2405', { to: 50 });
  assert.equal(call.de, 'Bitte ordnen Sie sich links ein. Danach biegen Sie an der Ampel nach links ab.');
  assert.equal(call.en, 'Please move into the left lane. Then at the traffic lights, turn left.');
  assert.ok(call.seconds > 9, `${call.seconds} s`);
  assert.deepEqual(more, []);
  recorded(call);
});

test('in the right lane already, the examiner says only the turn', () => {
  useTown('offenbach');
  const calls = listen('q3397', 'Q1692', 'q2405', { lane: 1, to: 50 });
  assert.deepEqual(
    calls.map((q) => q.de),
    ['Bitte biegen Sie an der Ampel nach links ab.'],
  );
  assert.ok(calls[0].seconds >= 9 && calls[0].seconds <= 11);
});

test('one lane over with arrows in sight and time enough stays the task of the learner', () => {
  useTown('frankfurt-rebstock');
  const calls = listen('q46', 'Q22', 'q42');
  assert.deepEqual(
    calls.map((q) => q.de),
    ['Bitte biegen Sie an der Ampel nach links ab.'],
  );
  assert.ok(calls[0].seconds > 9, 'the turn itself is called earlier');
});

test('two close turns from different lanes are called together with the lane', () => {
  useTown('frankfurt');
  const next = [{ node: 'Q341', out: 'q418' }];
  const [call] = listen('q4', 'Q1', 'q468', { speed: 30, next });
  assert.equal(
    call.de,
    'Bitte biegen Sie an der Ampel nach rechts ab. Danach ordnen Sie sich gleich links ein und biegen an der nächsten Kreuzung nach links ab.',
  );
  assert.match(call.en, /turn right\. Then move into the left lane straight away; at the next junction, turn left\.$/);
  recorded(call);
});

test('at a fork the lane with the arrow of that side is right, the other one is not', () => {
  useTown('offenbach');
  const right = wayTo('q122', 'Q72', 'q121');
  const left = wayTo('q122', 'Q72', 'q3256');
  assert.deepEqual(
    [lettersOf(right), lettersOf(left)],
    [
      ['S', 'R'],
      ['S', 'L'],
    ],
  );
  const spec = right.in.turns[right.inIdx];
  assert.deepEqual(
    [0, 1].map((lane) => arrowsAllow(spec, lane, right)),
    [true, false],
  );
  assert.deepEqual(
    [0, 1].map((lane) => arrowsAllow(spec, lane, left)),
    [false, true],
  );
});

test('a turn that was called too late does not cost an indicator fault', () => {
  useTown('offenbach');
  const c = wayTo('q3397', 'Q1692', 'q2405');
  const missing = (secondsAgo) => {
    putCar(c.in, c.inIdx, 2, 8);
    EX.t = 100;
    EX.plan = [{ node: 'Q1692', out: 'q2405', said: true, said2: true, calledAt: 100 - secondsAgo }];
    crossJunction(c);
    return EX.faults.some((f) => /^ind/.test(f.code));
  };
  assert.equal(missing(1), false);
  assert.equal(missing(9), true);
});

test('no planned test leaves only a hurried lane change after a turn', () => {
  for (const [town, seeds] of [
    ['offenbach', [3, 7, 11, 19]],
    ['frankfurt', [1, 4]],
    ['frankfurt-kalbach', [2, 5]],
    ['frankfurt-rebstock', [1, 3]],
  ])
    for (const seed of seeds) {
      useTown(town, seed);
      assert.ok(MAP.route.length > 10, `${town} seed ${seed}`);
      assert.equal(countRushed(MAP, MAP.edges[START.edge], MAP.route), 0, `${town} seed ${seed}`);
    }
});

test('a left turn over two junctions of a divided road needs the left lane before the first of them', () => {
  useTown('offenbach');
  const route = (last) => [
    { node: 'Q564', out: 'q883' },
    { node: 'Q1439', out: 'q3124' },
    { node: 'Q94', out: 'q158' },
    { node: 'Q96', out: last },
  ];
  assert.equal(countRushed(MAP, MAP.edges.q610, route('q3058')), 1);
  assert.equal(countRushed(MAP, MAP.edges.q610, route('q3340')), 0);
  const [call] = listen('q3124', 'Q94', 'q158', { lane: 1, speed: 20, to: 15, next: [{ node: 'Q96', out: 'q3058' }] });
  assert.equal(call.de, 'Bitte ordnen Sie sich links ein. Danach biegen Sie bei der nächsten Möglichkeit links ab.');
  recorded(call);
});

test('time for a lane change starts only after a junction that must be crossed in another lane', () => {
  useTown('frankfurt');
  const route = [
    { node: 'Q341', out: 'q618' },
    { node: 'Q424', out: 'q609' },
  ];
  assert.equal(countRushed(MAP, MAP.edges.q468, route), 1);
  const { turns } = MAP.edges.q468;
  const dir = wayTo('q468', 'Q341', 'q618').inIdx;
  const arrows = turns[dir];
  turns[dir] = ['SR', 'S', 'S'];
  assert.equal(countRushed(MAP, MAP.edges.q468, route), 0);
  turns[dir] = arrows;
});

test('a test avoids a right lane that leads off only on its last metres, after arrows that go straight on', () => {
  useTown('frankfurt-kalbach');
  const route = [
    { node: 'Q248', out: 'q323' },
    { node: 'Q229', out: 'q361' },
  ];
  assert.equal(countRushed(MAP, MAP.edges.q331, route), 1);
  const { turns } = MAP.edges.q331;
  const dir = wayTo('q331', 'Q248', 'q323').inIdx;
  const arrows = turns[dir];
  turns[dir] = ['R', 'S', 'S', 'L'];
  assert.equal(countRushed(MAP, MAP.edges.q331, route), 0);
  turns[dir] = arrows;
});

test('nobody is asked for a lane that begins and ends inside the same crossing', () => {
  useTown('frankfurt');
  assert.ok(MAP.edges.q391.core.len < 9 && MAP.edges.q208.core.len < 9);
  const calls = listen('q208', 'Q311', 'q391', { speed: 25, to: 1, next: [{ node: 'Q419', out: 'q447' }] });
  assert.deepEqual(calls, []);
});

test('a fork just behind a crossing is announced before the crossing', () => {
  useTown('frankfurt');
  const next = [
    { node: 'Q459', out: 'q12' },
    { node: 'Q8', out: 'q650' },
  ];
  const [call] = listen('q617', 'Q336', 'q414', { lane: 1, speed: 30, from: 30, to: 5, next });
  assert.equal(call?.de, 'Bitte halten Sie sich an der nächsten Gabelung rechts.');
});

test('a turn right behind a fork is announced together with the fork', () => {
  useTown('frankfurt');
  const next = [
    { node: 'Q349', out: 'q426' },
    { node: 'Q350', out: 'q427' },
  ];
  const [call] = listen('q415', 'Q338', 'q416', { speed: 45, to: 5, next });
  assert.equal(
    call?.de,
    'Bitte halten Sie sich an der nächsten Gabelung rechts. Danach biegen Sie an der Ampel nach rechts ab.',
  );
  recorded(call);
});

test('a fork right behind a bend of the road is announced before the bend', () => {
  useTown('offenbach');
  const c = wayTo('q857', 'Q547', 'q859');
  assert.deepEqual([c.node.type, c.turn], ['pass', 'right']);
  const [call] = listen('q857', 'Q547', 'q859', { speed: 30, to: 5, next: [{ node: 'Q2082', out: 'q1385' }] });
  assert.equal(call?.de, 'Bitte halten Sie sich an der nächsten Gabelung rechts.');
});

test('a call that leaves no time to listen and signal costs no indicator fault', () => {
  useTown('offenbach');
  const c = wayTo('q3397', 'Q1692', 'q2405');
  const faults = (secondsAgo, signalled) => {
    putCar(c.in, c.inIdx, 2, 8);
    EX.t = 100;
    if (signalled) Object.assign(EX, { indSince: 100 - signalled, lastInd: -1 });
    EX.turnExitT = 60;
    EX.plan = [{ node: 'Q1692', out: 'q2405', said: true, said2: true, calledAt: 100 - secondsAgo }];
    crossJunction(c, { ind: signalled ? -1 : 0 });
    return EX.faults.filter((f) => /^ind/.test(f.code)).map((f) => f.code + f.sev);
  };
  assert.deepEqual(faults(4, 0), [], 'the sentence alone takes three seconds');
  assert.deepEqual(faults(6.8, 1), []);
  assert.deepEqual(faults(12, 1), ['ind1']);
  assert.deepEqual(faults(12, 0), ['ind2']);
});

test('signalling for the lane the examiner asked for is not misleading at the junction before it', () => {
  useTown('frankfurt-kalbach');
  const c = MAP.nodes.Q61.connMap.q106.find((q) => q.turn === 'straight');
  const faults = (asked) => {
    putCar(c.in, c.inIdx, 2, 8);
    EX.t = 100;
    Object.assign(EX, { indSince: 95, lastInd: -1, laneWish: asked && { side: -1 } });
    EX.plan = [{ node: 'Q61', out: c.out.id, said: true, calledAt: 90 }];
    crossJunction(c, { ind: -1 });
    return EX.faults.filter((f) => f.code === 'indwrong').length;
  };
  assert.deepEqual([faults(true), faults(false)], [0, 1]);
});

test('a turn on a short street behind a junction is called before that junction', () => {
  useTown('paderborn');
  const behind = MAP.edges.q6886;
  assert.ok(behind.core.len < 10);
  const [call] = listen('q5499', 'Q5171', 'q6886', { speed: 20, to: 5, next: [{ node: 'Q19', out: 'q6806' }] });
  assert.equal(call?.de, 'Bitte biegen Sie bei der nächsten Möglichkeit rechts ab.');
  recorded(call);
});

test('a road that nobody may enter does not hold the call back when the street behind it is short', () => {
  useTown('paderborn');
  const before = MAP.nodes.Q1324;
  const mayTurnRight = before.connMap.q6854.some((c) => c.turn === 'right' && !c.bike && !c.closed);
  assert.equal(mayTurnRight, false);
  assert.ok(before.arms.some((a) => a.e.id !== 'q6854' && !a.canIn));
  const [call] = listen('q6854', 'Q1324', 'q2112', { speed: 40, to: 5, next: [{ node: 'Q4127', out: 'q5745' }] });
  assert.equal(call?.de, 'Bitte biegen Sie bei der nächsten Möglichkeit rechts ab.');
});

test('the way to the Autobahn is called before a bend of the road when the street behind it is short', () => {
  useTown('bamberg');
  assert.equal(MAP.nodes.Q868.type, 'pass');
  const next = [{ node: 'Q410', out: 'q454' }];
  const calls = listen('q2681', 'Q868', 'q2410', { lane: 1, speed: 60, to: 5, next });
  assert.ok(calls.some((q) => /Autobahn/.test(q.de)));
});

test('a signal for the called turn is a forgotten indicator only after the turn, one on the wrong side always', () => {
  useTown('paderborn');
  const c = wayTo('q2823', 'Q1791', 'q2821');
  const forgotten = () => EX.faults.filter((f) => f.code === 'indon').length;
  const approach = (ind) => {
    const [call] = listen('q2823', 'Q1791', 'q2821', { speed: 100, from: 340, to: 1, ind });
    assert.equal(call.en, 'At the next junction, turn left.');
    return forgotten();
  };
  assert.equal(approach(1), 1);
  assert.equal(approach(-1), 0);
  for (const line of [c.poly, c.out.lane[c.outIdx]])
    for (let s = 0; s < Math.min(line.len, 220); s += ms(30) * DT) {
      moveTo(line, s, ms(30));
      updatePlayerNav(P);
      exStep(DT);
    }
  assert.equal(P.e, c.out);
  assert.equal(forgotten(), 1);
});

test('a turn behind a junction without that turn is not called at the next junction', () => {
  useTown('offenbach');
  const next = [
    { node: 'Q692', out: 'q1106' },
    { node: 'Q786', out: 'q1263' },
  ];
  const [call] = listen('q1138', 'Q708', 'q1105', { from: 140, to: 20, next });
  assert.equal(
    call.de,
    'Bitte fahren Sie an der nächsten Kreuzung geradeaus. Danach biegen Sie bei der nächsten Möglichkeit rechts ab.',
  );
  assert.equal(call.en, 'At the next junction, go straight on. Then take the next available right turn.');
  recorded(call);
});

test('going straight on with a signal is right only where the called turn is the next one on that side', () => {
  useTown('offenbach');
  const faults = (inEdge, node, out, plan, ind = 1) => {
    const c = wayTo(inEdge, node, out);
    putCar(c.in, c.inIdx, 2, 8);
    EX.t = 100;
    Object.assign(EX, { indSince: 95, lastInd: ind, plan });
    crossJunction(c, { ind });
    return EX.faults.filter((f) => f.code === 'indwrong').length;
  };
  const turn = { node: 'Q786', out: 'q1263', said: true, calledAt: 90 };
  const noRight = { node: 'Q692', out: 'q1106' };
  assert.equal(faults('q1105', 'Q692', 'q1106', [noRight, turn]), 0);
  assert.equal(faults('q1105', 'Q692', 'q1106', [noRight, turn], -1), 1, 'the wrong side');
  assert.equal(faults('q1105', 'Q692', 'q1106', [noRight, { ...turn, calledAt: null }]), 1, 'nothing called');
  assert.equal(faults('q1138', 'Q708', 'q1105', [{ node: 'Q708', out: 'q1105' }, noRight, turn]), 1, 'a turn before');
  const right = MAP.nodes.Q708.connMap.q1138.find((c) => c.turn === 'right');
  const missed = [{ node: 'Q708', out: right.out.id, said: true, calledAt: 90 }];
  assert.equal(faults('q1138', 'Q708', 'q1105', missed), 1, 'the called turn was missed');
});
