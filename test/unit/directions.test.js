import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { spokenSeconds } from '../../js/sim/lane-call.js';
import { listenToRoute } from '../helpers/directions.js';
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
