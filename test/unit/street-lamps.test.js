import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { junctionOutline } from '../../js/core/kerbs.js';
import { MAP } from '../../js/core/map.js';
import { bayDepth } from '../../js/core/bays.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { CITIES } from '../../js/data/cities.js';
import { isLit } from '../../js/core/town-limits.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { BRIDGE } from '../../js/render/bridges.js';
import { riverPieces } from '../../js/render/river.js';
import { LAMP_TOPS, PROP_FIELDS } from '../../js/render/stream-detail.js';
import { buildingTilesFor, mapRoads, meshTile, roadIndex, tileParts } from '../../js/render/stream-mesh.js';
import { streetProps } from '../../js/render/streetprops.js';
import { workerDetail } from '../../js/render/world-detail.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { closeCity } from '../helpers/exam-drive.js';
import { realTown, townDir } from '../helpers/real-town.js';
import { gridTown } from '../helpers/world.js';

const finish = (job) => runSlice(job, () => true).value;

test('the map decides which street has lamps; without data the town is lit and the country is dark', () => {
  const lit = [
    { kind: 'zone' },
    { kind: 'town' },
    { kind: 'main' },
    { kind: 'zone', sw: 0, vb: true },
    { kind: 'main', slip: true },
    { kind: 'land', outside: false },
    { kind: 'land', lit: true },
    { kind: 'ramp', lit: true },
    { kind: 'town', outside: true, lit: true },
  ];
  const dark = [
    { kind: 'land' },
    { kind: 'town', outside: true },
    { kind: 'main', outside: true },
    { kind: 'motorway' },
    { kind: 'motorway', outside: false },
    { kind: 'ramp', outside: false },
    { kind: 'main', lit: false },
    { kind: 'zone', lit: false },
    { kind: 'land', outside: false, lit: false },
  ];
  for (const e of lit) assert.equal(isLit(e), true, JSON.stringify(e));
  for (const e of dark) assert.equal(isLit(e), false, JSON.stringify(e));
});

const files = new Map();
function buildings(id, [a, b]) {
  const file = path.join(townDir(id), `t_${a}_${b}.bin`);
  if (!files.has(file))
    files.set(
      file,
      fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] },
    );
  return files.get(file);
}

function lampsIn(id, wanted) {
  const { roads, nodes } = mapRoads(MAP);
  const worldLamps = streetProps(MAP, { lampProps: true })
    .poles.filter((p) => p.lamp != null)
    .map((p) => ({ x: p.x, z: p.z, y: p.y, h: p.lamp }));
  const lamps = [];
  for (const [key, keys] of roadIndex(roads, nodes)) {
    if (![...keys.roads].some((ri) => wanted.has(MAP.edgeList[ri]))) continue;
    const [i, j] = key.split(',').map(Number);
    const decoded = buildingTilesFor(i, j).map((at) => buildings(id, at));
    const parts = tileParts(decoded, i, j);
    const { props } = meshTile({ i, j, parts, roads, nodes, keys, detail: true, skipRoads: true, decoded, worldLamps });
    for (const name of Object.keys(LAMP_TOPS))
      for (let k = 0; k < (props[name]?.length || 0); k += PROP_FIELDS)
        lamps.push({ name, x: props[name][k], z: props[name][k + 1], y: props[name][k + 3], decoded });
  }
  return lamps;
}

const beside = (e, lamps) =>
  lamps.filter((l) => {
    const at = e.poly.project(l.x, l.z);
    return at.s > e.trimA && at.s < e.len - e.trimB && at.dist < e.hw + 1.2;
  });

function inside(outline, { x, z }) {
  return outline.reduce((odd, a, i) => {
    const b = outline.at(i - 1);
    return a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x ? !odd : odd;
  }, false);
}

const isMapped = ({ x, z, decoded }) =>
  decoded.some(({ ground }) =>
    ground?.lamps.some((at, i, all) => i % 2 === 0 && Math.hypot(at - x, all[i + 1] - z) < 0.01),
  );

for (const { id } of CITIES)
  test(`${id}: a lit junction without traffic lights has a lamp at its corner, and no invented one on its road`, () => {
    realTown(id);
    const lamps = lampsIn(id, new Set(MAP.edgeList));
    const junctions = MAP.nodeList.filter(
      (n) => n.arms.length > 2 && ['rvl', 'prio'].includes(n.type) && n.arms.every(({ e }) => isLit(e) && !e.lot),
    );
    const near = (n, metres) => lamps.filter((l) => Math.hypot(l.x - n.x, l.z - n.z) < metres);
    const dark = junctions.filter((n) => !near(n, 20).length);
    assert.ok(junctions.length > 40, `${junctions.length} lit junctions`);
    assert.ok(
      dark.length < 0.15 * junctions.length,
      `${dark.length} of ${junctions.length} without a lamp within 20 m`,
    );
    const onRoad = junctions.filter((n) => {
      const outline = junctionOutline(n).flat();
      return near(n, 30).some((l) => !isMapped(l) && inside(outline, l));
    });
    assert.deepEqual(
      onRoad.map((n) => n.id),
      [],
    );
    closeCity();
  });

const longest = (count, fits) =>
  MAP.edgeList
    .filter((e) => !e.lot && e.len > 120 && fits(e))
    .sort((a, b) => b.len - a.len)
    .slice(0, count);

test('Offenbach: living streets have lamps, slip roads of the Autobahn and country roads have none', () => {
  realTown('offenbach');
  const living = longest(12, (e) => e.vb);
  const country = longest(4, (e) => e.kind === 'land' || e.kind === 'ramp');
  const lamps = lampsIn('offenbach', new Set([...living, ...country]));
  for (const e of living) {
    const n = beside(e, lamps).length;
    assert.ok(n >= Math.floor(e.len / 90), `${e.street} ${e.id}: ${n} lamps on ${Math.round(e.len)} m`);
  }
  const own = country.map((e) => [e, beside(e, lamps)]);
  for (const [e, here] of own) {
    const others = MAP.edgeList.filter((o) => o !== e && isLit(o));
    const stray = here.filter((l) => !others.some((o) => o.poly.project(l.x, l.z).dist < o.hw + 1.2));
    assert.deepEqual(stray, [], `${e.street} ${e.id} stays dark`);
  }
});

test('Paderborn: a ring road outside town has lamps where the map says so, and no own lamps elsewhere', () => {
  realTown('paderborn');
  const ring = MAP.edgeList.filter((e) => e.street === 'Heinz-Nixdorf-Ring' && e.outside && e.len > 80);
  const lit = ring.filter((e) => e.lit);
  const dark = ring.filter((e) => e.lit === false);
  assert.ok(lit.length > 5 && dark.length > 2, `${lit.length} lit and ${dark.length} dark parts`);
  const lamps = lampsIn('paderborn', new Set(ring));
  for (const e of lit) assert.ok(beside(e, lamps).length >= Math.floor(e.len / 90), `${e.id} is lit`);
  for (const e of dark) {
    const others = MAP.edgeList.filter((o) => o !== e && isLit(o));
    const stray = beside(e, lamps).filter((l) => !others.some((o) => o.poly.project(l.x, l.z).dist < o.hw + 1.2));
    assert.deepEqual(stray, [], `${e.id} stays dark`);
  }
});

test('Paderborn: the field e.lit of a street wins over the simple rule', () => {
  realTown('paderborn');
  for (const e of MAP.edgeList) e.lit = undefined;
  const living = longest(3, (e) => e.vb);
  const main = longest(3, (e) => e.kind === 'main' && !e.outside);
  const country = longest(3, (e) => e.outside && !e.levels);
  const ramps = longest(3, (e) => e.kind === 'ramp');
  const before = lampsIn('paderborn', new Set([...living, ...main]));
  for (const e of [...living, ...main]) assert.ok(beside(e, before).length > 1, `${e.street} ${e.id} is lit`);
  for (const e of [...living, ...main]) e.lit = false;
  for (const e of [...country, ...ramps]) e.lit = true;
  const after = lampsIn('paderborn', new Set([...living, ...main, ...country, ...ramps]));
  for (const e of [...living, ...main])
    assert.ok(beside(e, after).length < beside(e, before).length / 2, `${e.street} ${e.id} is dark`);
  for (const e of [...country, ...ramps])
    assert.ok(beside(e, after).length >= e.len / 90, `${e.street} ${e.id} ${e.kind}: ${beside(e, after).length} lamps`);
});

test('no lamp of a street without pavement stands on a road, in a house, on a driveway or in a parking bay', () => {
  realTown('paderborn');
  const streets = new Set(longest(150, (e) => !e.sw && isLit(e)));
  const near = lampsIn('paderborn', streets);
  const wrong = [];
  let seen = 0;
  for (const e of streets)
    for (const l of beside(e, near)) {
      if (Math.abs(e.poly.project(l.x, l.z).dist - e.hw - 0.9) > 0.01) continue;
      seen++;
      const where = `${e.street} ${Math.round(l.x)},${Math.round(l.z)}`;
      for (const o of MAP.edgeList) {
        const [x0, x1, z0, z1] = o.bb;
        if (l.x < x0 - 12 || l.x > x1 + 12 || l.z < z0 - 12 || l.z > z1 + 12 || o.levels) continue;
        const at = o.poly.project(l.x, l.z);
        if (at.dist < o.hw + 0.3) wrong.push('road ' + where);
        const { bay } = o;
        if (bay && at.d * bay.side > 0 && at.s > bay.s0 && at.s < bay.s1 && at.dist < o.hw + bayDepth(bay))
          wrong.push('bay ' + where);
      }
      for (const { parts, ground } of l.decoded) {
        for (const [, [x, z, hl, hw, turn]] of parts) {
          const [dx, dz, c, s] = [l.x - x, l.z - z, Math.cos(turn), Math.sin(turn)];
          if (Math.abs(dx * c + dz * s) < hl && Math.abs(dz * c - dx * s) < hw) wrong.push('house ' + where);
        }
        for (const [kind, width] of [
          ['service', 4.6],
          ['lane', 3.2],
        ])
          for (const line of ground?.[kind] || [])
            for (let k = 0; k + 3 < line.length; k += 2) {
              const [ax, az, bx, bz] = line.slice(k, k + 4);
              const [ex, ez] = [bx - ax, bz - az];
              const t = Math.min(1, Math.max(0, ((l.x - ax) * ex + (l.z - az) * ez) / (ex * ex + ez * ez || 1)));
              if (Math.hypot(ax + ex * t - l.x, az + ez * t - l.z) < width / 2) wrong.push('driveway ' + where);
            }
      }
    }
  assert.ok(seen > 200, `${seen} lamps`);
  assert.deepEqual(wrong, []);
});

test('Bamberg: a lamp over water stands on a bridge, and none stands in or outside the railing of a flat bridge', () => {
  realTown('bamberg');
  const { roads } = mapRoads(MAP);
  const bridges = MAP.edgeList.filter(
    (e, i) => roads[i].flat || roads[i].sections?.some(({ kind }) => kind === 'deck'),
  );
  const flat = MAP.edgeList.flatMap((e, i) => (roads[i].flat && !e.sw ? [{ e, spans: roads[i].flat }] : []));
  assert.ok(flat.length > 3, `${flat.length} flat bridges without pavement`);
  for (const { e } of flat) e.lit = false;
  const mapped = new Set(lampsIn('bamberg', new Set(bridges)).map(({ x, z }) => `${x},${z}`));
  for (const e of MAP.edgeList) if (!e.lot) e.lit = true;
  const lamps = lampsIn('bamberg', new Set(bridges));
  const wrong = [];
  let over = 0;
  for (const l of lamps) {
    const where = `${Math.round(l.x)},${Math.round(l.z)}`;
    const river = riverPieces(l.decoded.flatMap(({ ground }) => ground?.water ?? []));
    if (river.inWater(l.x, l.z)) {
      over++;
      const holds = (e) => e.poly.project(l.x, l.z).dist < e.hw + e.sw + BRIDGE.beside + 0.01;
      if (!MAP.edgeList.some(holds)) wrong.push('water ' + where);
    }
    if (mapped.has(`${l.x},${l.z}`)) continue;
    for (const { e, spans } of flat) {
      const at = e.poly.project(l.x, l.z);
      if (at.dist < e.hw + 1 && spans.some(([a, b]) => at.s > a && at.s < b)) wrong.push('railing ' + where);
    }
  }
  assert.ok(over > 0, 'lamps on bridges over water');
  assert.deepEqual(wrong, []);
});

test('a joined map stores lamps by the same rule as a whole city', () => {
  const town = gridTown();
  const main = town.edges.flatMap(([, , kind], i) => (kind === 'main' ? [i] : []));
  const lampsOf = (limits) => {
    const { world, records } = bakeWorld({ ...town, limits });
    const stored = new Set();
    const roads = new Map();
    for (const key of world.keys) {
      const text = cellText(records, key);
      const M = finish(prepareView(world, null, new Map([[key, finish(decodeCell(key, text))]])))();
      for (const p of M.world.props.poles) if (p.lamp != null) stored.add(p.edge);
      if (world.detail.includes(key)) for (const r of workerDetail(key, text).roads) roads.set(`${r.i}`, r.lit);
    }
    return { stored, roads };
  };
  const all = lampsOf({ outside: [], unsure: [] });
  const [gone, ...kept] = main;
  const some = lampsOf({ outside: [gone], unsure: [] });
  assert.ok(all.stored.has('q' + gone) && all.roads.get(`${gone}`));
  assert.ok(!some.stored.has('q' + gone));
  assert.equal(some.roads.get(`${gone}`), false);
  for (const i of kept) assert.equal(some.stored.has('q' + i), all.stored.has('q' + i));
});
