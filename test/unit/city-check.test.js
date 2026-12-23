import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { decodeBuildingTile, encodeBuildingTile } from '../../js/core/tiles.js';
import { CITIES } from '../../js/data/cities.js';
import {
  checkConflicts,
  checkJunctions,
  checkLimits,
  checkPack,
  checkRegistration,
  checkStreets,
  findings,
} from '../../tools/city_check.js';
import { cityRecord, packDir } from '../../tools/city_sources.js';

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

test('a city never credits an authority of another state or hides one it uses', (t) => {
  const dir = damaged(t, () => {});
  const bavaria = { ...cityRecord(SMALL), state: 'DE-BY', lod2Bulk: undefined, trees: undefined };
  assert.match(problemsOf(dir, bavaria), /credits HVBG Hessen, but the city is in DE-BY/);
  const silent = damaged(t, ({ edit }) => edit('index.json', (index) => (index.attribution = ['OpenStreetMap'])));
  assert.match(problemsOf(silent), /credit for the LoD2 buildings is missing/);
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

test('a city that is not registered is told where to register', () => {
  assert.match(checkRegistration('musterstadt').problems.join(), /js\/data\/cities\.js/);
  const city = { ...CITIES.find((c) => c.id === SMALL), id: 'musterstadt', profile: 'exam' };
  const problems = checkRegistration('musterstadt', city).problems.join('\n');
  for (const part of [
    'hotspots.js',
    'public/boot.js',
    'place-pics -- --only musterstadt',
    'docs/CREDITS.md',
    'district',
  ])
    assert.ok(problems.includes(part), part);
});
