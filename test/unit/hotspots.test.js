import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFacts } from '../../js/core/facts.js';
import { openFacts } from '../../tools/facts_files.js';
import { MAP, START, buildPieceMap, setCityGraph, sigState } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { JUNCTIONS, PATTERN_HINTS } from '../../js/data/hotspots.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { discoverSpots } from '../../js/sim/spots.js';
import { TR } from '../../js/sim/traffic.js';
import { practiceItems } from '../../js/ui/practice-list.js';
import { forgetHints, hotspotHint, patternOf, practiceJunctions, sourcesHtml, useFacts } from '../../js/ui/hotspots.js';
import { promptFor } from '../../js/ui/prompts.js';

const TOWNS = path.join(import.meta.dirname, '..', '..', 'public', 'towns');
const read = (id, name) => JSON.parse(fs.readFileSync(path.join(TOWNS, id, 'v1', name), 'utf8'));

function openCity(id) {
  const graph = read(id, 'graph.json');
  setCityGraph(graph);
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false, builtKey: null });
  assert.ok(buildPieceMap(7));
  useFacts(openFacts(path.join(TOWNS, id, 'v1'), graph));
}

const runUp = (spot) =>
  spot.plan.reduce((sum, { node }, i) => {
    const id = i ? spot.plan[i - 1].out : spot.edgeId;
    const conn = MAP.nodes[node].connMap[id][0];
    return sum + conn.in.lane[conn.inIdx].len;
  }, -spot.s);

for (const { id } of CITIES)
  test(`${id} offers three to five real junctions with room to prepare on the street that leads there`, () => {
    openCity(id);
    const spots = practiceJunctions();
    assert.equal(spots.length, JUNCTIONS[id].length);
    assert.ok(spots.length >= 3 && spots.length <= 5);
    assert.equal(new Set(spots.map((s) => s.tipDe)).size, spots.length, 'each junction trains something else');
    for (const spot of spots) {
      const edge = MAP.edges[spot.edgeId];
      const node = MAP.nodes[spot.targetNode];
      const last = MAP.edges[spot.scene.from];
      const streets = node.arms.map((arm) => arm.e.street);
      assert.equal(spot.scene.node, node.id);
      assert.ok(node.armOf[last.id], 'the last street leads to the junction');
      assert.ok(runUp(spot) >= 55, `${spot.id} starts too close`);
      assert.deepEqual(spot.plan.at(-1), { node: node.id, out: spot.scene.out });
      assert.ok(spot.de.split(' / ').includes(edge.street));
      assert.ok(spot.de.split(' / ').some((name) => name !== edge.street));
      assert.ok(streets.includes(edge.street));
    }
  });

test('every junction and every hint has a short line in German and English without numbers', () => {
  const lines = [
    ...Object.values(JUNCTIONS).flatMap((list) => list.map((j) => [j.watchDe, j.watchEn])),
    ...Object.values(PATTERN_HINTS),
  ];
  for (const [de, en] of lines) {
    assert.ok(de && en && de !== en);
    for (const line of [de, en]) {
      assert.ok(line.length <= 72, line);
      assert.doesNotMatch(line, /\d|gefährlich|dangerous|Unfall|accident/i);
    }
  }
});

test('the hint is the last prompt in line and needs the help and the hints', () => {
  const notice = { id: 'hotspot', keys: [], icon: 'eye', de: 'a', en: 'b' };
  const snap = { help: true, hints: true, t: 9, v: 8, notice };
  assert.equal(promptFor(snap), notice);
  assert.equal(promptFor({ ...snap, speedWarning: true }).id, 'speed');
  assert.equal(promptFor({ ...snap, slowTo: 20 }).id, 'slow');
  assert.equal(promptFor({ ...snap, help: false }), null);
  assert.equal(promptFor({ ...snap, hints: false }), null);
  for (const [de, en] of Object.values(PATTERN_HINTS)) assert.ok(de.length <= 40 && en.length <= 40);
});

test('only enough accidents with one clear pattern give a hint', () => {
  const bikes = { pattern: 'crossing', clear: true, count: 9, typeCount: 8, typeBike: 8, typeFoot: 0 };
  assert.equal(patternOf(bikes, false), 'crossingBike');
  assert.equal(patternOf({ ...bikes, typeBike: 1 }, true), 'crossingLight');
  assert.equal(patternOf({ ...bikes, pattern: 'turning', typeBike: 0, typeFoot: 4 }, true), 'turningFoot');
  assert.equal(patternOf({ ...bikes, clear: false }, false), null);
  assert.equal(patternOf({ ...bikes, count: 4 }, false), null);
  assert.equal(patternOf({ ...bikes, pattern: 'other' }, false), null);
});

function nearJunction(id, mode = 'free') {
  const spot = practiceJunctions().find((s) => s.id === 'junction-' + id);
  setRng(mulberry32(1));
  Object.assign(SIM, { mode, help: mode !== 'exam', lesson: null });
  SIM.opt.hint = true;
  startSimDrive('free', true, spot);
  driveStep(DT, {}, null);
  forgetHints();
  EX.said = null;
  Object.assign(P, { v: 8, apDist: 70 });
  return spot;
}

test('a hint near a real junction', async (t) => {
  openCity('offenbach');
  t.beforeEach(() => nearJunction('bleichstrasse'));

  await t.test('names what to watch for once and then leaves the drive alone', () => {
    const hint = hotspotHint();
    assert.deepEqual([hint.de, hint.en], PATTERN_HINTS.crossingBike);
    EX.t += 2;
    assert.equal(hotspotHint(), hint);
    EX.t += 4;
    assert.equal(hotspotHint(), null);
    EX.t += 60;
    assert.equal(hotspotHint(), null, 'once per junction');
    forgetHints();
    assert.ok(hotspotHint(), 'a new drive tells it again');
  });

  await t.test('never appears in the mock test, in the demo, in a lesson or with hints switched off', () => {
    for (const mode of ['exam', 'demo']) {
      SIM.mode = mode;
      assert.equal(hotspotHint(), null, mode);
    }
    SIM.mode = 'free';
    SIM.lesson = { id: 'rvl' };
    assert.equal(hotspotHint(), null);
    SIM.lesson = { id: 'junction-bleichstrasse', junction: true };
    assert.ok(hotspotHint(), 'practising this very junction keeps the hint');
    SIM.lesson = null;
    forgetHints();
    SIM.opt.hint = false;
    assert.equal(hotspotHint(), null);
    SIM.opt.hint = true;
    SIM.mode = 'train';
    assert.ok(hotspotHint());
  });

  await t.test('waits for an instruction and gives way to a warning or another prompt', () => {
    EX.said = { de: 'a', en: 'b', t: EX.t };
    assert.equal(hotspotHint(), null);
    EX.t += 5;
    assert.equal(hotspotHint(true), null, 'another prompt is on screen');
    assert.ok(hotspotHint());
    EX.speedWarning = true;
    assert.equal(hotspotHint(), null);
    EX.speedWarning = false;
  });

  await t.test('comes neither far away nor at the last moment', () => {
    for (const apDist of [140, 12]) {
      P.apDist = apDist;
      assert.equal(hotspotHint(), null);
    }
  });

  await t.test('stays away while the light is not green', () => {
    nearJunction('taunusring');
    const seen = new Set();
    for (let i = 0; i < 60; i++, TR.time++) {
      const signal = sigState(P.apNode, P.e.id, TR.time, P.apConn?.turn);
      forgetHints();
      assert.equal(!!hotspotHint(), signal === 'g', signal);
      seen.add(signal);
    }
    assert.ok(seen.has('g') && seen.has('r'));
  });
});

test('without the facts the city offers its usual exercises and no hint', () => {
  openCity('frankfurt-kalbach');
  const spots = discoverSpots(MAP, START);
  const items = () => practiceItems({ spots, junctions: practiceJunctions(), progress: {} });
  const withFacts = items();
  nearJunction('berner');
  useFacts(readFacts(null));
  assert.deepEqual(practiceJunctions(), []);
  assert.deepEqual(
    items().map((i) => i.id),
    withFacts.map((i) => i.id).filter((id) => !id.startsWith('lesson:junction-')),
  );
  assert.equal(hotspotHint(), null);
});

test('the source notes show every credit with a link in both languages', () => {
  const { sources } = read('offenbach', 'facts.json');
  const html = sourcesHtml(sources);
  assert.equal(html.match(/<li>/g).length, sources.length);
  for (const part of ['Unfallatlas', 'OpenStreetMap', 'DELFI', 'BASt', 'bearbeitet', 'modified', 'by-2-0'])
    assert.ok(html.includes(part), part);
  assert.ok(html.includes('href="https://www.govdata.de/dl-de/by-2-0"'));
  assert.ok(sourcesHtml(['<b>']).includes('&lt;b&gt;'));
});
