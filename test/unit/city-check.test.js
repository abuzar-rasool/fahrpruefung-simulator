import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAP, START, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { decodeBuildingTile, encodeBuildingTile } from '../../js/core/tiles.js';
import { CITIES } from '../../js/data/cities.js';
import {
  checkConflicts,
  checkJunctions,
  checkLimits,
  checkMeetings,
  checkOncoming,
  checkOneLine,
  checkPack,
  checkRegistration,
  checkShortWays,
  checkStreets,
  findings,
  outsideShare,
} from '../../tools/city_check.js';
import { examAreas } from '../../tools/build_districts.js';
import { cityRecord, packDir } from '../../tools/city_sources.js';
import { waysToGiveWay } from '../../tools/lane_room.js';

for (const { id } of CITIES)
  test(`${id} passes the quality check: npm run city:check -- ${id}`, () => {
    const { problems } = checkPack(packDir(id), cityRecord(id));
    assert.deepEqual([...problems, ...checkRegistration(id).problems], []);
  });

const SMALL = 'frankfurt-kalbach';

function damaged(t, change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(packDir(SMALL), dir, { recursive: true });
  const edit = (name, fix) => {
    const file = path.join(dir, name);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    fix(data);
    fs.writeFileSync(file, JSON.stringify(data) + '\n');
    return fs.statSync(file).size;
  };
  change({ dir, edit });
  return dir;
}
const problemsOf = (dir, record = cityRecord(SMALL)) => checkPack(dir, record).problems.join('\n');

test('a pack with a lost tile or without facts is refused with the command that repairs it', (t) => {
  const [lost] = fs.readdirSync(packDir(SMALL)).filter((name) => name.startsWith('t_'));
  const noTile = damaged(t, ({ dir }) => fs.rmSync(path.join(dir, lost)));
  assert.match(problemsOf(noTile), /1 tiles are missing .*Build the city again/);
  const noFacts = damaged(t, ({ dir }) => fs.rmSync(path.join(dir, 'facts.json')));
  assert.match(problemsOf(noFacts), /facts\.json missing .*npm run city:add -- frankfurt-kalbach/);
});

test('a map whose houses lost their age is refused, also when only the tiles are new', (t) => {
  const none = damaged(t, ({ edit }) => edit('index.json', (index) => delete index.buildings.kinds));
  assert.match(problemsOf(none), /houses have no building age.*build_house_kinds\.js frankfurt-kalbach/);
  const few = damaged(t, ({ edit }) => edit('index.json', ({ buildings }) => (buildings.kinds.aged = 5)));
  assert.match(problemsOf(few), /known for only 5 of/);
  const bare = damaged(t, ({ dir, edit }) =>
    edit('index.json', ({ buildings }) => {
      for (const row of buildings.tiles) {
        const file = path.join(dir, `t_${row[0]}_${row[1]}.bin`);
        const { i, j, parts, flags, ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(file)));
        const plain = parts.map((part) => part.slice(0, 4));
        fs.writeFileSync(file, encodeBuildingTile(i, j, plain, flags, ground));
        row[3] = fs.statSync(file).size;
      }
    }),
  );
  assert.match(problemsOf(bare), /tiles hold 0 building ages/);
});

test('a house that a street hides completely still counts with its building age', (t) => {
  let shown = 0;
  let all = 0;
  const dir = damaged(t, ({ dir, edit }) =>
    edit('index.json', ({ buildings }) => {
      for (const row of buildings.tiles) {
        const file = path.join(dir, `t_${row[0]}_${row[1]}.bin`);
        const { i, j, parts, flags, ground } = decodeBuildingTile(new Uint8Array(fs.readFileSync(file)));
        const k = parts.findIndex((part) => part[4]);
        if (k < 0) continue;
        const [x, z] = parts[k][1];
        const look = [{ k, flag: flags[k], strips: [[x - 300, z, x + 300, z, 300]] }];
        const bytes = encodeBuildingTile(i, j, parts, flags, ground, look);
        fs.writeFileSync(file, bytes);
        row[3] = bytes.length;
        all = parts.length;
        shown = decodeBuildingTile(bytes).parts.length;
        return;
      }
    }),
  );
  assert.equal(shown, all - 1);
  assert.doesNotMatch(problemsOf(dir), /building ages/);
});

test('a city never credits an authority of another state or hides one it uses', (t) => {
  const dir = damaged(t, () => {});
  const saxony = { ...cityRecord(SMALL), state: 'DE-SN', lod2Bulk: undefined, trees: undefined };
  assert.match(problemsOf(dir, saxony), /credits HVBG Hessen, but the city is in DE-SN/);
  const silent = damaged(t, ({ edit }) => edit('index.json', (index) => (index.attribution = ['OpenStreetMap'])));
  assert.match(problemsOf(silent), /credit for the LoD2 buildings is missing/);
});

test('a start that nobody has confirmed is named, but does not fail the city', (t) => {
  const dir = damaged(t, () => {});
  const record = { ...cityRecord(SMALL), startConfirmed: false, startSource: 'named by a school' };
  const { problems, looks } = checkPack(dir, record);
  assert.deepEqual(problems, []);
  assert.match(looks[0].what, /Nobody has confirmed .*named by a school/);
});

test('the share outside town counts country roads and the Autobahn by driving time', () => {
  const straight = (len) =>
    new Poly([
      { x: 0, z: 0 },
      { x: len, z: 0 },
    ]);
  const road = (id, kind, limit, len) => ({ id, kind, limit, len, poly: straight(len) });
  const M = {
    nodes: {},
    edges: { a: road('a', 'town', 50, 500), b: road('b', 'land', 100, 1000), r: road('r', 'ramp', 50, 500) },
    route: [],
  };
  assert.equal(outsideShare(M, M.edges.a), 0);
  M.nodes.n = { type: 'pass', connMap: {} };
  M.route = [{ node: 'n', out: 'b' }];
  assert.equal(outsideShare(M, M.edges.a).toFixed(2), '0.50');
  M.route = [{ node: 'n', out: 'r', ab: true }];
  assert.ok(outsideShare(M, M.edges.a, 120) > 0.75);
});

test('what the data names must be on the map: signs, town signs, lights, places and fronts', (t) => {
  const dir = damaged(t, ({ dir: folder, edit }) => {
    const bytes = edit('graph.json', (graph) => {
      const [sign] = graph.msigns.list;
      graph.msigns.list.push([sign[0], graph.edges.length, ...sign.slice(2)], [99, ...sign.slice(1)]);
      graph.limits = { names: [], rows: [[graph.edges.length + 1, 500, 1, 0, 0, 1]] };
      graph.lights.push([90000, 0]);
      graph.places.push({ kind: 'entrance', name: 'Nirgendwo', x: 0, z: 90000 });
    });
    const text = JSON.stringify({ version: 1, attribution: [], fronts: { '0.5,90000': {} } });
    fs.writeFileSync(path.join(folder, 'fronts.json'), text);
    edit('index.json', (index) => {
      if (index.graph) index.graph.bytes = bytes;
      index.fronts = { file: 'fronts.json', bytes: text.length };
    });
  });
  const found = problemsOf(dir);
  assert.match(found, /1 streets do not have all their signs: q375/);
  assert.match(found, /1 signs have no kind: 99 on q/);
  assert.match(found, /1 town signs stand on no street: q376/);
  assert.match(found, /1 lights lie at no street: 90000\/0/);
  assert.match(found, /1 places lie at no street: entrance Nirgendwo 0\/90000/);
  assert.match(found, /1 house fronts belong to no building: .*1\/90000/);
});

test('zebras and bus stops that do not lie on the map are reported', (t) => {
  const dir = damaged(t, ({ edit }) => {
    const bytes = edit('graph.json', (graph) => {
      graph.streetPoints = graph.streetPoints.map(([kind, x, z, ...rest]) => [kind, x + 130, z + 90, ...rest]);
    });
    edit('index.json', (index) => (index.graph.bytes = bytes));
  });
  assert.match(problemsOf(dir), /zebras and crossings are away from every road/);
});

test('a city whose list of districts was dropped says so and names the test that found no route', (t) => {
  const graph = JSON.parse(fs.readFileSync(path.join(packDir(SMALL), 'graph.json'), 'utf8'));
  const before = { ...MAP };
  const exam = examAreas(graph, [
    ['Nord', 0, -5000],
    ['Süd', 0, 5000],
  ]);
  Object.assign(MAP, before, { built: false });
  assert.deepEqual(exam, { dropped: 2, seed: 1 });
  const dir = damaged(t, ({ dir: pack }) =>
    fs.writeFileSync(path.join(pack, 'validation.json'), JSON.stringify({ areas: exam })),
  );
  const { notes } = checkPack(dir, cityRecord(SMALL));
  assert.match(notes.join('\n'), /list of 2 districts is not used: test 1 found no route/);
});

test('trees and buildings of another coordinate zone are noticed on the carriageways', (t) => {
  const dir = damaged(t, ({ dir: pack }) => {
    for (const name of fs.readdirSync(pack).filter((n) => n.startsWith('t_'))) {
      const file = path.join(pack, name);
      const tile = decodeBuildingTile(new Uint8Array(fs.readFileSync(file)));
      const parts = tile.parts.map(([use, [x, z, ...box], ...rest]) => [use, [x + 14, z + 14, ...box], ...rest]);
      if (tile.ground) tile.ground.trees = tile.ground.trees.map((v) => v + 14);
      fs.writeFileSync(file, encodeBuildingTile(tile.i, tile.j, parts, tile.flags, tile.ground));
    }
    const index = JSON.parse(fs.readFileSync(path.join(pack, 'index.json'), 'utf8'));
    for (const row of index.buildings.tiles) row[3] = fs.statSync(path.join(pack, `t_${row[0]}_${row[1]}.bin`)).size;
    fs.writeFileSync(path.join(pack, 'index.json'), JSON.stringify(index));
  });
  const problems = problemsOf(dir);
  assert.match(problems, /trees stand on a carriageway/);
  assert.match(problems, /buildings stand on a carriageway/);
});

function smallMap() {
  setCityGraph(JSON.parse(fs.readFileSync(path.join(packDir(SMALL), 'graph.json'), 'utf8')));
  Object.assign(MAP, { town: SMALL, city: true, cityOnly: true, built: false, route: [] });
  buildPieceMap(7);
  return MAP;
}
const problemsFrom = (check, M) => {
  const out = findings();
  check(M, out);
  return out.problems.join('\n');
};

test('a one-way exit of a dead end is no fault, a street that nobody can enter is one', () => {
  const lostStreets = (extra, links) => {
    const nodes = {};
    const node = (id) => (nodes[id] ??= { id, type: id.startsWith('end') ? 'deadend' : 'prio', connMap: {} });
    const edges = {};
    const road = ([id, a, b, { oneway = false, dead = false } = {}]) =>
      (edges[id] = { id, street: id, na: node(a), nb: node(b), lane: oneway ? [{}] : [{}, {}], dead });
    [[START.edge, 'n1', 'n2'], ['ring', 'n2', 'n1'], ...extra].forEach(road);
    for (const [from, to, outIdx = 0] of [[START.edge, 'ring'], ['ring', START.edge], ...links]) {
      const at = outIdx ? edges[to].nb : edges[to].na;
      (at.connMap[from] ??= []).push({ in: edges[from], out: edges[to], outIdx });
    }
    const said = [];
    checkStreets(
      { edgeList: Object.values(edges) },
      { bad: () => {}, share: (count, of, limit, what) => said.push([count, what]) },
    );
    return said[0];
  };
  const yard = ['yard', 'n3', 'end1', { dead: true }];
  const slip = ['slip', 'n3', 'n2', { oneway: true }];
  assert.equal(
    lostStreets(
      [yard, slip],
      [
        ['yard', 'slip'],
        ['slip', 'ring'],
      ],
    )[0],
    0,
  );

  const banned = lostStreets([slip], [['slip', 'ring']]);
  assert.equal(banned[0], 1);
  assert.match(banned[1], /slip/);

  const island = ['island', 'n3', 'n4'];
  const court = ['court', 'n4', 'end2', { dead: true }];
  const cutOff = lostStreets(
    [island, court, slip],
    [
      ['island', 'court'],
      ['court', 'island', 1],
      ['island', 'slip'],
      ['slip', 'ring'],
    ],
  );
  assert.equal(cutOff[0], 2);
  assert.match(cutOff[1], /island.*slip/);
});

test('a dead end, a missing conflict, contradicting signs and an odd limit each have their own message', () => {
  const M = smallMap();
  for (const check of [checkStreets, checkConflicts, checkJunctions, checkLimits])
    assert.equal(problemsFrom(check, M), '');

  const joined = M.nodeList.find((n) => n.arms.length > 2 && n.arms.some((a) => a.canIn && !a.e.oneway));
  const arm = joined.arms.find((a) => a.canIn && !a.e.oneway);
  for (const c of joined.connMap[arm.e.id]) c.closed = true;
  assert.match(problemsFrom(checkStreets, M), /lead cars into a dead end/);

  for (const n of M.nodeList) n.cr = {};
  assert.match(problemsFrom(checkConflicts, M), /Crossing ways without a conflict/);

  const main = M.nodeList.find((n) => n.type === 'prio');
  main.stop = [main.prio[0]];
  assert.match(problemsFrom(checkJunctions, M), /contradicting signs/);

  M.edgeList[0].limit = 45;
  assert.match(problemsFrom(checkLimits, M), /Implausible speed limits/);
});

test('ways that are too short before a give-way line and oncoming lanes that lie too close are named', () => {
  const M = smallMap();
  for (const check of [checkShortWays, checkOncoming]) assert.equal(problemsFrom(check, M), '');

  const ways = waysToGiveWay(M).slice(0, 3);
  for (const { e } of ways) e.lane = e.lane.map((lane) => lane && lane.slice(0, 2));
  assert.match(problemsFrom(checkShortWays, M), /3 of \d+ ways to a give-way line are shorter than 3 m: .*2\.0 m/);

  const pairs = M.edgeList.filter((e) => e.lane?.[1]?.len > 40 && !e.dead && !e.noAI).slice(0, 4);
  assert.equal(pairs.length, 4);
  for (const [a, b] of [pairs.slice(0, 2), pairs.slice(2)]) b.lane = [a.lane[0].reversed(), null];
  assert.match(problemsFrom(checkOncoming, M), /streets where oncoming cars can touch: .*-1\.85 m/);
});

test('junctions where two oncoming cars have no room and no place to wait are named', () => {
  assert.equal(problemsFrom(checkMeetings, smallMap()), '');
  const M = smallMap();
  const lastMetres = (lane) => lane && lane.slice(Math.max(0, lane.len - 5), lane.len);
  for (const e of M.edgeList) e.lane = e.lane?.map(lastMetres);
  assert.match(problemsFrom(checkMeetings, M), /\d+ of \d+ meetings in a junction have no room .*: Q\d+ \(/);
});

test('two directions of a street on one line are named, two that lie side by side are not', () => {
  const notesAt = (off) => {
    const out = findings();
    const nodes = [
      [0, 0],
      [60, 0],
      [30, off],
    ].map((at) => [...at, 0]);
    const way = (a, b) => [a, b, 'town', 1, 50, 0, []];
    checkOneLine({ names: ['Allee'], nodes, edges: [way(0, 1), way(1, 2), way(2, 0)] }, out);
    return out.notes.join();
  };
  assert.match(notesAt(0.2), /3 one-way pieces lie on the line of the opposite direction.*q0 Allee/);
  assert.equal(notesAt(8), '');
});

test('a city that is not registered is told where to register', () => {
  assert.match(checkRegistration('musterstadt').problems.join(), /js\/data\/cities\.js/);
  const city = { ...CITIES.find((c) => c.id === SMALL), id: 'musterstadt', profile: 'exam', plates: [] };
  const problems = checkRegistration('musterstadt', city).problems.join('\n');
  for (const part of [
    'hotspots.js',
    'public/boot.js',
    'place-pics -- --only musterstadt',
    'docs/CREDITS.md',
    'district',
    'number plates',
  ])
    assert.ok(problems.includes(part), part);
});
