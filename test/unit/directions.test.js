import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { CW } from '../../js/core/carriageway.js';
import { MAP } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, exSay, exStep } from '../../js/sim/examiner.js';
import { spokenSeconds } from '../../js/sim/lane-call.js';
import { P } from '../../js/sim/player.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { listenToRoute } from '../helpers/directions.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';
import { sameCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';
import { useRoute } from '../helpers/mock-test.js';
import { recordedSeconds, sentencesOf } from '../helpers/recording.js';

const LEAST = 5;
const FULL_CALL = 12;
const wordsOf = ({ said }) => [said.de, said.en];

after(closeCity);

const listen = (options) =>
  CITIES.filter((city) => city.mockTest).flatMap((city) =>
    [1, 2].flatMap((seed) => {
      useRoute(city, seed);
      return listenToRoute(options).map((drive) => ({ ...drive, name: `${city.id} ${seed}` }));
    }),
  );
const drives = listen();

function secondsLeft(turns, turn) {
  const words = wordsOf(turn.call);
  const [first] = sentencesOf(words);
  const namedFirst =
    turns.find((q) => q.calledAt === turn.calledAt) === turn && !/ordnen|wechseln|geradeaus/.test(first[0]);
  return turn.t - turn.call.t - recordedSeconds(namedFirst ? first : words);
}

const showsStreet = ({ c, kind }, way) => {
  if (kind !== 'straight' || way === 'fork') return true;
  const { d } = c.node.armOf[c.in.id];
  const side = way === 'left' ? -1 : 1;
  return c.node.arms.some((o) => o.e !== c.in && (o.d.x * d.z - o.d.z * d.x) * side > 0.5);
};

function streetBetween(turns, k) {
  const { c, s, kind } = turns[k];
  const full = ms(c.in.limit) * FULL_CALL;
  return turns.slice(0, k).some((q) => s - q.s < full && showsStreet(q, kind));
}

const isDirection = ({ said }) => !!said.until;

function signPraised(heard, call) {
  const before = heard[heard.indexOf(call) - 1];
  return !!before && !isDirection(before) && call.t - before.t < FULL_CALL / 2;
}

test('in every city a direction is over in time, except behind a sign or a street on the same side', () => {
  const late = [];
  let judged = 0;
  for (const { name, heard, turns, start } of drives)
    for (const [k, turn] of turns.entries()) {
      if (turn.kind === 'straight' || turn.lost || !turn.call || streetBetween(turns, k)) continue;
      if (turn.call.s < start + 10 || signPraised(heard, turn.call)) continue;
      judged++;
      const left = secondsLeft(turns, turn);
      if (left < LEAST) late.push(`${name} ${turn.c.id}: ${left.toFixed(1)} s after "${turn.call.said.de}"`);
    }
  assert.ok(judged > 60, `${judged} directions`);
  assert.deepEqual(late, []);
});

test('no sentence breaks into a direction', () => {
  const cut = drives.flatMap(({ name, heard }) =>
    heard
      .slice(1)
      .map((now, i) => [heard[i], now])
      .filter(
        ([before, now]) => isDirection(before) && !now.lost && now.t - before.t < recordedSeconds(wordsOf(before)),
      )
      .map(([before, now]) => `${name}: "${before.said.de}" and "${now.said.de}"`),
  );
  assert.deepEqual(cut, []);
});

test('the examiner knows how long a direction takes to say', () => {
  const sentences = new Map(
    drives
      .flatMap(({ turns }) => turns.filter((turn) => turn.call).flatMap((turn) => sentencesOf(wordsOf(turn.call))))
      .map((words) => [words[0], words]),
  );
  assert.ok(sentences.size > 15, `${sentences.size} sentences`);
  for (const words of sentences.values()) {
    const wrong = spokenSeconds(words) - recordedSeconds(words);
    assert.ok(wrong > -0.5 && wrong < 1.2, `${words[0]}: ${wrong.toFixed(1)} s`);
  }
});

test('a learner who signals as soon as the direction is over gets no fault for it', () => {
  const wrong = listen({ signalsAtOnce: true }).flatMap(({ name, faults }) =>
    faults.filter((f) => /^ind/.test(f.code)).map((f) => `${name} ${f.road}: ${f.en}`),
  );
  assert.deepEqual(wrong, []);
});

const KEEP_ON = 'Wir fahren hier weiter.';

test('on a long road the examiner says that we carry on, never soon after a sentence or just before a direction', () => {
  let count = 0;
  for (const { name, heard } of drives)
    for (const [k, { said, t }] of heard.entries()) {
      if (said.de !== KEEP_ON) continue;
      count++;
      const [before, next] = [heard[k - 1], heard[k + 1]];
      const least = before.said.de === KEEP_ON ? 150 : 75;
      assert.ok(t - before.t >= least - DT, `${name}: ${t - before.t} s of silence before`);
      const spoken = recordedSeconds(wordsOf({ said }));
      if (next) assert.ok(next.t - t > spoken + 5, `${name}: ${next.t - t} s to ${next.said.de}`);
    }
  assert.ok(count >= CITIES.length, `said ${count} times`);
});

function silentRoad(mode, seconds) {
  useTown('offenbach');
  const e = MAP.edgeList.find((q) => q.kind === 'land' && !q.oneway && q.len > 60 + ms(q.limit) * 30);
  const c = e.nb.connMap[e.id].find((q) => !q.bike && !q.closed);
  putCar(e, 0, e.lane[0].len - 40, ms(50), mode);
  EX.plan = [{ node: c.node.id, out: c.out.id }];
  exSay('Bitte fahren Sie los.', 'Please drive off.');
  const times = [];
  EX.onSay = (de) => de === KEEP_ON && times.push(Math.round(EX.t));
  while (EX.t < seconds) {
    moveTo(e.lane[0], 40, ms(50));
    updatePlayerNav(P);
    exStep(DT);
  }
  return times;
}

test('without any direction the examiner says it after 75 seconds, then every two and a half minutes', () => {
  assert.deepEqual(silentRoad('exam', 700), [75, 225, 375, 525, 675]);
  assert.deepEqual(silentRoad('train', 200), []);
});

function silentMotorway(beforeExitCall) {
  sameCity(1, 'exam');
  const start = MAP.edgeList.find((q) => q.kind === 'land' && !q.oneway && q.len > 60);
  putCar(start, 0, start.lane[0].len - 40, ms(100), 'exam');
  EX.plan = [{ node: MAP.role.abEntry, out: MAP.role.exitRamp, ab: true }];
  exSay('Fahren Sie bitte auf die Autobahn.', 'Please drive onto the Autobahn.');
  const s = CW.exitCall - beforeExitCall;
  const times = [];
  EX.onSay = (de) => de === KEEP_ON && times.push(Math.round(EX.t));
  while (EX.t < 100 && EX.phase === 'drive') {
    const at = CW.world(s, CW.laneE[0]);
    Object.assign(P, { x: at.x, z: at.z, h: CW.worldHeading(s, 0), v: ms(100), sv: ms(100) });
    updatePlayerNav(P);
    exStep(DT);
  }
  return times;
}

test('the examiner also says it on the Autobahn, but not shortly before the exit is called', () => {
  assert.deepEqual(silentMotorway(1000), [75]);
  assert.deepEqual(silentMotorway(300), []);
});
