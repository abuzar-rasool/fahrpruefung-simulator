import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { LEVEL, heightAt, levelAt, rampShape } from '../../js/core/levels.js';
import { Poly } from '../../js/core/util.js';
import { STREAM_TILE, mapRoads, roadIndex } from '../../js/render/stream-mesh.js';
import { BRIDGE, bridgeInstances, embankments, heightLine, lowerRoads, piers } from '../../js/render/bridges.js';
import { SPAN, groundHeight, levelRuns, roadProfiles } from '../../js/render/road-height.js';
import { useTown } from '../helpers/district.js';
import { useCity } from '../helpers/fingerprint.js';

const close = () => {
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.town = undefined;
  MAP.built = false;
};

test.after(close);

let city = null;
function cityRoads() {
  if (city) return city;
  useCity(1, 'exam');
  const { roads, nodes } = mapRoads(MAP);
  const index = roadIndex(roads, nodes);
  city = { roads, nodes, index, lines: roads.map((r) => ({ poly: new Poly(r.pts), y: heightLine(r) })) };
  return city;
}

function crossingsOf(roads, lines, i) {
  const r = roads[i];
  const A = lines[i].poly;
  const out = [];
  roads.forEach((o, j) => {
    if (j === i || o.a === r.a || o.a === r.b || o.b === r.a || o.b === r.b) return;
    const B = lines[j].poly;
    for (let k = 1; k < A.p.length; k++)
      for (let m = 1; m < B.p.length; m++) {
        const [a, b, c, d] = [A.p[k - 1], A.p[k], B.p[m - 1], B.p[m]];
        const rx = b.x - a.x;
        const rz = b.z - a.z;
        const sx = d.x - c.x;
        const sz = d.z - c.z;
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
        const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        out.push({
          j,
          s: A.cum[k - 1] + t * (A.cum[k] - A.cum[k - 1]),
          so: B.cum[m - 1] + u * (B.cum[m] - B.cum[m - 1]),
          sin: Math.abs(den) / Math.hypot(rx, rz) / Math.hypot(sx, sz),
        });
      }
  });
  return out;
}

test('ramps keep a steady grade with rounded ends and never climb faster than the design grade allows', () => {
  assert.equal(rampShape(0), 0);
  assert.equal(rampShape(1), 1);
  let steepest = 0;
  for (let w = 0; w < 1; w += 0.001) steepest = Math.max(steepest, (rampShape(w + 0.001) - rampShape(w)) / 0.001);
  assert.ok(Math.abs(steepest - 1 / (1 - LEVEL.round)) < 0.01, `${steepest}`);
  assert.ok((LEVEL.height * steepest) / (LEVEL.height / LEVEL.grade) < 0.07);
});

test('city road heights are continuous along every road and equal for all arms at every node', () => {
  const { roads, nodes } = cityRoads();
  const steepest = LEVEL.grade / (1 - LEVEL.round) + 0.002;
  for (const r of roads)
    for (let k = 1; k < r.pts.length; k++) {
      const a = r.pts[k - 1];
      const b = r.pts[k];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const dy = Math.abs((b.y || 0) - (a.y || 0));
      assert.ok(dy <= steepest * L + 0.02, `${MAP.edgeList[r.i].id} step ${dy.toFixed(2)} m over ${L.toFixed(2)} m`);
    }
  for (const n of nodes) {
    const ys = n.arms.map(({ r, end }) => {
      const p = roads[r].pts;
      return (end ? p[p.length - 1] : p[0]).y || 0;
    });
    assert.ok(Math.max(...ys) - Math.min(...ys) < 0.05, `node at ${n.x.toFixed(0)}, ${n.z.toFixed(0)}: ${ys}`);
  }
});

test('only bridges over a drawn road or long viaducts are raised, and a building passage stays level', () => {
  cityRoads();
  const runs = levelRuns(MAP.edgeList);
  assert.ok(runs.filter((r) => r.raised).every((r) => r.group.crossed || r.group.length >= SPAN.keep));
  const flat = runs.filter((r) => !r.raised && r.level > 0);
  assert.ok(flat.length >= 8, `${flat.length} short bridges over nothing drawn`);
  const profiles = roadProfiles(MAP);
  for (const r of flat) {
    const s = (r.a + r.b) / 2;
    const profile = profiles.get(r.e);
    assert.ok(!profile || Math.abs(heightAt(profile, s)) < LEVEL.height - 0.5, r.e.id);
  }
  const a3 = MAP.edgeList.filter((e) => e.kind === 'motorway');
  assert.ok(a3.some((e) => e.levels && levelAt(e, e.levels[0][0] + 1) === 1));
  const passage = MAP.edgeList.find((e) => e.street === 'Schloßstraße' && e.len > 100 && e.len < 140);
  assert.ok(passage && !passage.levels);
  const dietzenbacher = MAP.edgeList.find((e) => e.street === 'Dietzenbacher Straße' && e.levels);
  const [a, b] = dietzenbacher.levels[0];
  assert.equal(heightAt(profiles.get(dietzenbacher), (a + b) / 2), LEVEL.height);
});

test('a road under a raised deck sees the deck at full height over its whole width', () => {
  const { roads, lines } = cityRoads();
  let checked = 0;
  roads.forEach((r, i) => {
    if (!r.sections?.some((sec) => sec.kind === 'deck')) return;
    for (const { j, s, so, sin } of crossingsOf(roads, lines, i)) {
      const o = roads[j];
      const below = lines[j].y(so);
      const above = lines[i].y(s);
      if (above - below < BRIDGE.deck + 1) continue;
      const half = (o.hw + o.sw) / Math.max(sin, 0.3);
      let low = Infinity;
      for (let q = s - half; q <= s + half; q += 0.5) low = Math.min(low, lines[i].y(q));
      assert.ok(low - below >= BRIDGE.deck + 1.5, `${MAP.edgeList[i].id} over ${MAP.edgeList[j].id}`);
      checked++;
    }
  });
  assert.ok(checked > 60, `${checked} crossings`);
});

test('every bridge pier stands beside the lanes below, never in a lower carriageway', () => {
  const { roads, index, lines } = cityRoads();
  const lower = lowerRoads(roads, index, STREAM_TILE);
  let columns = 0;
  const withPiers = new Set();
  roads.forEach((r) => {
    for (const box of piers(r, lower)) {
      const [x, y, z, angle, length, height, width] = box;
      if (width !== BRIDGE.pier) continue;
      columns++;
      withPiers.add(MAP.edgeList[r.i].street || MAP.edgeList[r.i].id);
      const top = y + height / 2;
      const c = Math.cos(-angle);
      const s = Math.sin(-angle);
      for (const [u, v] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ]) {
        const px = x + c * u * length - s * v * width;
        const pz = z + s * u * length + c * v * width;
        roads.forEach((o, j) => {
          if (o === r || o.lot) return;
          const at = lines[j].poly.project(px, pz);
          if (at.dist > o.hw + o.sw + 5) return;
          if (lines[j].y(at.s) > top - 1) return;
          assert.ok(at.dist >= o.hw + o.sw, `pier of ${MAP.edgeList[r.i].id} in ${MAP.edgeList[j].id}`);
        });
      }
    }
  });
  assert.ok(columns > 100, `${columns} columns`);
  assert.ok(withPiers.has('Waldstraße') && withPiers.has('Dietzenbacher Straße'), [...withPiers].join(', '));
  const instances = [...bridgeInstances(roads, index, STREAM_TILE).values()].flat();
  assert.ok(instances.every((box) => box.length === 8 && box.every((v) => Number.isFinite(v))));
});

test('raised roads have side slopes or walls, abutments at the deck ends and a motorway median rail', () => {
  const { roads, index } = cityRoads();
  const sections = roads.flatMap((r) => r.sections || []);
  const fills = sections.filter((sec) => sec.kind === 'fill' && !sec.junction);
  assert.ok(fills.some((sec) => sec.wl[0] > 0) && fills.some((sec) => sec.wl[0] === 0));
  for (const sec of fills)
    for (const w of [...sec.wl, ...sec.wr])
      assert.ok(w === 0 || w <= Math.max(...sec.ring.map((p) => p[1])) * BRIDGE.slope + 1e-6);
  const decks = sections.filter((sec) => sec.kind === 'deck');
  assert.ok(decks.some((sec) => sec.startA) && decks.some((sec) => sec.endB));
  const motorway = roads.find((r) => r.kind === 'motorway' && r.oneway && !r.sections);
  const rails = [...bridgeInstances([motorway], index, STREAM_TILE).values()].flat();
  assert.ok(rails.length > motorway.len / BRIDGE.post - 2);
});

test('a sign beside a raised road stands on the deck, and one beside the road below stays on the ground', () => {
  cityRoads();
  const profiles = roadProfiles(MAP);
  const deck = MAP.edgeList.find((e) => e.street === 'Waldstraße' && e.kind === 'land' && e.levels);
  const [a, b] = deck.levels[0];
  const { x, z } = deck.poly.at((a + b) / 2);
  const middle = [x, z];
  const below = MAP.edgeList.find(
    (e) => e.kind === 'motorway' && !levelAt(e, e.poly.project(...middle).s) && e.poly.project(...middle).dist < 30,
  );
  const over = Array.from({ length: Math.floor(b - a) }, (_, k) => deck.poly.at(a + k));
  const [q] = over.sort((p, r) => below.poly.project(p.x, p.z).dist - below.poly.project(r.x, r.z).dist);
  const side = deck.hw + 1;
  assert.equal(groundHeight(MAP, profiles, q.x - q.dz * side, q.z + q.dx * side), LEVEL.height);
  const p = below.poly.at(below.poly.project(q.x, q.z).s);
  const off = below.hw + 1;
  assert.equal(groundHeight(MAP, profiles, p.x + p.dz * off, p.z - p.dx * off), 0);
});

test('a bridge that goes on in the next street has no wall at the end between them', () => {
  for (const [id, street] of [
    ['frankfurt', 'Untermainbrücke'],
    ['bamberg', 'Marienbrücke'],
  ]) {
    useTown(id);
    const { roads, nodes } = mapRoads(MAP);
    embankments(roads, nodes, roadIndex(roads, nodes), STREAM_TILE);
    const decks = nodes
      .map(({ arms }) =>
        arms.flatMap(({ r, end }) => {
          const road = roads[r];
          const goesOn = (road.spans || []).some(
            ([a, b, level]) => level > 0 && (end ? b >= road.len - SPAN.touch : a <= SPAN.touch),
          );
          return goesOn ? [{ road, end, sec: road.sections.at(end ? -1 : 0) }] : [];
        }),
      )
      .filter((list) => list.length > 1)
      .flat();
    assert.ok(
      decks.some(({ road }) => road.street === street),
      `${street} goes on in the next street`,
    );
    for (const { road, end, sec } of decks)
      assert.ok(sec.kind === 'deck' && !(end ? sec.endB : sec.startA), `${id}: a wall on ${road.street || road.kind}`);
  }
});
