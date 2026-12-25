import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openFacts } from '../../tools/facts_files.js';
import { defaultProgress, nextAfterDrive, recordLessonAttempt } from '../../js/core/learning.js';
import { levelAt } from '../../js/core/levels.js';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { onCarriageway } from '../../js/core/pavement.js';
import { DT, SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { JUNCTIONS } from '../../js/data/hotspots.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { SCENE } from '../../js/sim/junction-scene.js';
import { ownSignal } from '../../js/sim/meeting.js';
import { P } from '../../js/sim/player.js';
import { junctionSpots } from '../../js/sim/spots.js';
import { TRAMS } from '../../js/sim/trams.js';
import { practiceItems } from '../../js/ui/practice-list.js';
import { practiceJunctions, useFacts } from '../../js/ui/hotspots.js';
import { factsLine, junctionLesson, junctionVerdict } from '../../js/ui/junction-practice.js';
import { LESSON_RUN, lessonById, lessonCard, lessonClear, lessonSpotFor, lessonStart } from '../../js/ui/lesson-run.js';
import { driveVerdict } from '../../js/ui/verdict.js';
import { demoToJunction } from '../helpers/learner.js';

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');
const read = (id, name) => JSON.parse(fs.readFileSync(path.join(TOWNS, id, 'v1', name), 'utf8'));

function openCity(id) {
  const graph = read(id, 'graph.json');
  setCityGraph(graph);
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, builtKey: null });
  assert.ok(buildPieceMap(7));
  useFacts(openFacts(path.join(TOWNS, id, 'v1'), graph));
}

const visit = (n) =>
  junctionSpots(MAP, openFacts(path.join(TOWNS, MAP.town, 'v1')).hazards, JUNCTIONS[MAP.town], () => n);

test('the list says how many accidents there were, with whom and when, in both languages', () => {
  const scene = { count: 11, from: 9, to: 18, workdays: 10 };
  assert.deepEqual(factsLine({ count: 16, scene }, 'crossingBike'), [
    '16 Unfälle mit Verletzten, davon 11 mit einem Rad von der Seite, meist werktags von 9 bis 18 Uhr.',
    '16 accidents with injuries, 11 of them with a bike from the side, mostly on weekdays from 9:00 to 18:00.',
  ]);
  const [every] = factsLine({ count: 6, scene: { ...scene, count: 6, workdays: 3 } }, 'pedestrian');
  assert.equal(every, '6 Unfälle mit Verletzten, alle mit jemandem zu Fuß, meist von 9 bis 18 Uhr.');
  for (const vague of [
    { ...scene, from: -1, to: -1 },
    { ...scene, from: 3, to: 16 },
  ])
    assert.doesNotMatch(factsLine({ count: 16, scene: vague }, 'crossingLight').join(' '), /Uhr|:00/);
  assert.deepEqual(factsLine({ count: 5 }, 'turning'), ['5 Unfälle mit Verletzten.', '5 accidents with injuries.']);
});

test('no line about a junction tells details about a person or an injury', () => {
  for (const { id } of CITIES) {
    openCity(id);
    for (const spot of practiceJunctions())
      for (const line of factsLine(spot.facts, spot.scene.hint)) {
        assert.ok(line.length <= 130, line);
        assert.doesNotMatch(line, /schwer|\btot|Opfer|\bKind|severe|dead|victim|child|undefined|\bNaN\b/i);
      }
  }
});

test('the first two visits differ where the junction allows it, and the third brings nobody', () => {
  for (const { id } of CITIES) {
    openCity(id);
    const [first, second, third] = [0, 1, 2].map(visit);
    first.forEach((spot, k) => {
      const { ways } = JUNCTIONS[id][k];
      const key = ({ scene }) => [scene.other, scene.out, scene.more].join();
      if (ways.length > 1) assert.notEqual(key(second[k]), key(spot), spot.id);
      assert.equal(spot.scene.calm, false);
      assert.equal(third[k].scene.calm, true);
      for (const s of [spot, second[k], third[k]]) assert.ok(MAP.edges[s.scene.out], s.id);
    });
  }
});

test('an exercise that names a street leads into it, also where the map calls the turn straight on', () => {
  openCity('frankfurt-rebstock');
  const wald = () => visit(0).find(({ id }) => id === 'junction-waldschul')?.scene;
  const { node, from, out } = wald();
  assert.equal(MAP.edges[out].street, 'Mainzer Landstraße');
  const way = MAP.nodes[node].connMap[from].find((c) => !c.bike && c.out.id === out);
  way.turn = way.turn === 'straight' ? 'right' : 'straight';
  assert.equal(wald()?.out, out);
});

test('people who want to cross wait beside the road and not in the lane of the other direction', () => {
  for (const { id } of CITIES) {
    openCity(id);
    for (const spot of [0, 1].flatMap(visit).filter((s) => s.scene.other === 'crossing')) {
      setRng(mulberry32(1));
      startSimDrive('free', true, spot);
      const { crossers } = SCENE.now;
      assert.ok(crossers.length >= 2, spot.id);
      for (const { x, z, e, cs } of crossers)
        assert.equal(onCarriageway(MAP, x, z, e, levelAt(e, cs))?.street, undefined, `${spot.id} to ${e.street}`);
    }
  }
});

test('a junction runs like an exercise: it is chosen from the list, starts, and remembers its visits', () => {
  openCity('offenbach');
  const items = practiceItems({ spots: [], junctions: practiceJunctions(), progress: {} });
  const item = items.find((i) => i.lessonId === 'junction-bleichstrasse');
  assert.match(item.note[0], /^16 Unfälle/);
  const lesson = lessonById(item.lessonId);
  const spot = lessonSpotFor(lesson);
  assert.equal(spot.introDe, spot.tipDe);
  assert.equal(lessonById('junction-nowhere'), null);
  let progress = defaultProgress();
  progress = recordLessonAttempt(progress, lesson.id, { completed: true });
  assert.equal(progress.skills[lesson.id].attempts, 1);
  setRng(mulberry32(1));
  SIM.mode = 'free';
  startSimDrive('free', true, spot);
  lessonStart(lesson, EX.dist);
  const card = lessonCard(LESSON_RUN, 0);
  assert.deepEqual([card.de, card.subEn], ['Bleichstraße / Friedrichstraße', lesson.goalEn]);
  assert.ok(SCENE.now.actors.length > 0);
  lessonClear();
});

test('nobody waits for a second red light at a junction, also when a tram and oncoming cars fill one green', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    openCity(id);
    const turns = [0, 1].flatMap(visit).filter((spot) => {
      const way = MAP.nodes[spot.scene.node].connMap[spot.scene.from].find(
        (c) => !c.bike && c.out.id === spot.scene.out,
      );
      return way?.node.type === 'light' && way.turn === 'left' && spot.scene.other === 'ahead';
    });
    for (const spot of turns)
      for (const [seed, trams] of [
        [2, 1],
        [4, 0],
        [5, 1],
      ]) {
        TRAMS.drives = trams;
        let [reds, before] = [0, 'g'];
        const watch = (S) => {
          const light = P.apNode === S.node ? ownSignal(S) : 'g';
          if (light === 'r' && before !== 'r') reds++;
          before = light;
        };
        const { seconds } = demoToJunction(spot, { seed, watch });
        driven++;
        assert.ok(reds <= 1, `${spot.id} with seed ${seed}: ${reds} red lights in ${seconds.toFixed(0)} s`);
      }
  }
  assert.ok(driven, 'no left turn behind another car at a light');
});

test('leaving the junction practice gives the street back its usual life', () => {
  openCity('frankfurt');
  const spot = junctionLesson('junction-hauptbahnhof').spot;
  const node = MAP.nodes[spot.scene.node];
  const before = node.sigOff;
  setRng(mulberry32(1));
  SIM.mode = 'free';
  startSimDrive('free', true, spot);
  for (let i = 0; i < 120; i++) driveStep(DT, {}, null);
  assert.notEqual(node.sigOff, before, 'the light waits for the learner');
  startSimDrive('free', true, null);
  assert.equal(node.sigOff, before);
  assert.equal(SCENE.now, null);
  assert.equal(EX.scene, false);
  assert.equal(P.level, 0);
});

const clean = { severe: 0, fatal: 0, light: 0 };
const met = { state: 'met', fault: null, hint: 'crossingBike', other: 'right' };

test('after the junction one line says whether the other one could go first', () => {
  const verdict = (scene, summary = clean) => driveVerdict({ kind: 'junction', scene, summary });
  assert.deepEqual(verdict(met).reason, [
    'Du hast das Rad gesehen und vorgelassen.',
    'You saw the bike and let it go first.',
  ]);
  assert.equal(verdict(met).state, 'done');
  assert.equal(verdict(met, { ...clean, severe: 1 }).state, 'nearly', 'another serious fault still counts');
  const row = { code: 'row', sev: 3, de: 'Nichtbeachten des Vorrangs eines Radfahrers', en: 'Endangered a cyclist' };
  const missed = verdict({ ...met, state: 'missed', fault: row });
  assert.equal(missed.state, 'nearly');
  assert.match(missed.reason[0], /Du hast das Rad nicht vorgelassen\.$/);
  assert.match(verdict({ ...met, state: 'calm' }).reason[0], /niemand/);
  assert.deepEqual(verdict({ ...met, state: 'apart' }).title, ['Noch einmal', 'Once more']);
  assert.equal(verdict(null).state, 'early');
  const states = ['met', 'missed', 'calm', 'apart'];
  for (const list of Object.values(JUNCTIONS))
    for (const { hint, ways } of list)
      for (const { other } of ways)
        for (const state of states)
          for (const text of junctionVerdict({ state, fault: null, hint, other }, clean).reason)
            assert.ok(text.length <= 80, text);
});

test('a crash with somebody else is not blamed on the bike that was never there or has already passed', () => {
  openCity('frankfurt-kalbach');
  const missedAt = (n, when) => {
    const crash = { code: 'crash', sev: 3, de: 'Zusammenstoß mit einem anderen Fahrzeug', en: 'Collision' };
    const { result } = demoToJunction(visit(n)[0], {
      watch(S) {
        if (EX.crash || !when(S)) return;
        EX.crash = crash;
        EX.faults.push({ ...crash, t: EX.t });
      },
    });
    assert.equal(result.state, 'missed');
    return junctionVerdict(result, clean).reason;
  };
  assert.deepEqual(
    missedAt(2, () => EX.t > 2),
    ['Zusammenstoß.', 'Collision.'],
  );
  assert.deepEqual(
    missedAt(0, (S) => S.met && EX.t > S.passT + 6),
    ['Zusammenstoß.', 'Collision.'],
  );
  assert.match(missedAt(0, (S) => S.met)[0], /Du hast das Rad nicht vorgelassen/);
  SIM.lesson = null;
});

test('after the junction the next step is to do it again', () => {
  assert.deepEqual(nextAfterDrive({ kind: 'junction', lessonId: 'junction-x', clean: true }), {
    main: 'retry',
    second: 'choose',
  });
});
