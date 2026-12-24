import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { junctionLines } from '../../js/core/junction-lines.js';
import { armKerb, junctionOutline, useFitTable } from '../../js/core/kerbs.js';
import { HALF, markSolids, roadLines, solidLines, strokes } from '../../js/core/road-lines.js';
import { crossedArms, markSignalCrossings, signalCrossings } from '../../js/core/signal-crossings.js';
import { CHANGE, laneChange, laneCount } from '../../js/core/lane-choice.js';
import { Poly, ms } from '../../js/core/util.js';
import { realTown, townDir } from '../helpers/real-town.js';

test.after(() => useFitTable(null));

function city({ id }) {
  useFitTable(JSON.parse(fs.readFileSync(path.join(townDir(id), 'fits.json'), 'utf8')));
  return realTown(id);
}
const inEveryCity = (name, check) => {
  for (const c of CITIES) test(`${c.id}: ${name}`, () => check(city(c), c));
};
const streets = (M) => M.edgeList.filter((e) => e.core && !e.lot);
const stopsAt = (e, n) => n.type === 'light' || !!n.stop?.includes(e.id);
const isLink = (e) => e.pairLink && e.core.len < 25;
const mapped = (e) => !!e.markings?.some(({ lines, dividers }) => lines || dividers?.some(Boolean));

const SEARCH_STEP = 0.25;

function street(length, more = {}) {
  const core = new Poly([
    { x: 0, z: 0 },
    { x: length, z: 0 },
  ]);
  const plain = { type: 'prio' };
  return { id: 'q', core, len: length, trimA: 0, trimB: 0, cs: 0, lw: 3, town: true, center: true, na: plain, ...more };
}
const lane = (e) => roadLines(e).filter(({ kind }) => kind === 'lane');
const centre = (e) => roadLines(e).filter(({ kind }) => kind === 'centre');
const light = { type: 'light' };

test('a street in town: thin dashes of 3 m, a warning line, then a solid line before the stop line', () => {
  const e = street(200, { nb: light });
  markSolids([e]);
  const lines = centre(e);
  assert.deepEqual(
    lines.map(({ from, to, dash }) => [from, to, dash]),
    [
      [0, 162, [3, 6]],
      [162, 180, [3, 1.5]],
      [180, 199.5, null],
    ],
  );
  assert.ok(lines.every(({ off, half }) => off === 0 && half === HALF.thin));
});

test('outside town the dashes are 4 m long and the solid line begins 40 m before the stop line', () => {
  const e = street(400, { nb: light, town: false, kind: 'land' });
  markSolids([e]);
  assert.deepEqual(
    centre(e).map(({ from, to, dash }) => [from, to, dash]),
    [
      [0, 288, [4, 8]],
      [288, 360, [4, 2]],
      [360, 399.5, null],
    ],
  );
});

test('a tight bend outside town has a solid centre line, a wide bend and a bend in town have not', () => {
  const bend = (radius) => {
    const at = (i) => ({ x: radius * Math.sin((i * 5) / radius), z: radius * (1 - Math.cos((i * 5) / radius)) });
    return new Poly(Array.from({ length: 41 }, (_, i) => at(i)));
  };
  const solid = (radius, town) => {
    const core = bend(radius);
    const e = { ...street(core.len, { town, nb: { type: 'prio' } }), core };
    markSolids([e]);
    return centre(e).some(({ dash }) => !dash);
  };
  assert.ok(solid(150, false));
  assert.ok(!solid(900, false));
  assert.ok(!solid(150, true));
});

test('the centre line opens where a street narrows, so that the obstacle can be passed', () => {
  const narrow = { s0: 170, s1: 176 };
  const e = street(200, { nb: light, narrow });
  markSolids([e]);
  for (const { dash, from, to } of centre(e)) assert.ok(dash || to <= narrow.s0 - 16 || from >= narrow.s1 + 16);
});

test('two lanes each way are parted by a double solid line, a third lane only by a single one', () => {
  const wide = (nl) => {
    const e = street(200, { nb: { type: 'prio' }, nl, band: 6 });
    markSolids([e]);
    return centre(e).map(({ off, dash }) => [off, dash]);
  };
  assert.deepEqual(wide([2, 2]), [
    [-0.12, null],
    [0.12, null],
  ]);
  assert.deepEqual(wide([2, 1]), [[0, null]]);
});

test('lanes stay open for a change on a street that is too short for one', () => {
  const lanes = (length) => {
    const e = street(length, { nb: light, oneway: true, nl: [2, 0] });
    markSolids([e]);
    return lane(e).map(({ dash }) => !dash);
  };
  assert.deepEqual(lanes(100), [false, true]);
  assert.deepEqual(lanes(30), [false]);
});

test('a dash is never shorter than 30 cm and stays on its line', () => {
  for (const [from, to] of strokes({ from: 4, to: 61, dash: [3, 6] }, 61)) {
    assert.ok(to - from > 0.3 && to - from <= 3);
    assert.ok(from >= 4 && to <= 61);
  }
});

inEveryCity('lane lines are solid before a stop line and leave room to choose the lane, more with more lanes', (M) => {
  let seen = 0;
  for (const e of streets(M))
    for (const idx of e.oneway ? [0] : [0, 1]) {
      if ((e.nl?.[idx] || 1) < 2 || mapped(e) || isLink(e) || !stopsAt(e, idx ? e.na : e.nb)) continue;
      const side = idx ? -1 : 1;
      const own = lane(e).filter(({ off }) => e.oneway || (off - (e.mid || 0)) * side > 0);
      const toStop = ({ from, to }) => (idx ? to : e.core.len - from);
      const solid = own.filter(({ dash }) => !dash);
      const room = 31 + 28 * (e.nl[idx] - 2);
      if (e.core.len >= room + 30) {
        assert.equal(solid.length, e.nl[idx] - 1, e.id);
        seen++;
      }
      for (const line of solid) assert.ok(toStop(line) <= e.core.len / 2 + 0.01, e.id);
      if (solid.length) assert.ok(e.core.len - Math.max(...solid.map(toStop)) >= room - 0.01, e.id);
    }
  assert.ok(seen > 0);
});

inEveryCity('the line before a stop line never makes a street too short to reach the right lane', (M) => {
  let seen = 0;
  for (const n of M.nodeList)
    for (const c of n.conns) {
      const [e, idx] = [c.in, c.inIdx];
      if (c.bike || !stopsAt(e, n) || mapped(e) || isLink(e) || laneCount(e, idx) < 2 || e.tl?.[idx]) continue;
      const v = ms(Math.min(e.limit, 50));
      const task = laneChange(e, idx, 0, c, v);
      const room = task && e.core.len - task.changes * v * CHANGE.seconds - CHANGE.finish;
      if (!task || room < 0) continue;
      assert.ok(task.line <= e.core.len + SEARCH_STEP, `${c.id} needs ${task.line} of ${e.core.len} m`);
      seen++;
    }
  assert.ok(seen > 0);
});

inEveryCity('the centre line follows the number of lanes', (M) => {
  let seen = 0;
  for (const e of streets(M)) {
    if (e.oneway || e.cs || !e.center || mapped(e) || isLink(e)) continue;
    const lines = centre(e);
    const both = e.nl || [1, 1];
    seen += lines.length;
    if (Math.min(...both) > 1) assert.equal(lines.length, 2, e.id);
    if (Math.max(...both) > 1)
      assert.ok(
        lines.every(({ dash }) => !dash),
        e.id,
      );
    const size = e.town ? 3 : 4;
    assert.ok(
      lines.every(({ dash }) => !dash || dash[0] === size),
      e.id,
    );
  }
  assert.ok(seen > 0);
});

inEveryCity('no way through the town crosses a solid line', (M) => {
  let checked = 0;
  const crossed = [];
  for (const n of M.nodeList)
    for (const c of n.conns) {
      if (c.bike || c.appr) continue;
      const solid = solidLines(c.in);
      if (!solid.length) continue;
      checked++;
      for (const way of [c.lead, ...(c.in.lanes?.[c.inIdx] || [c.in.lane[c.inIdx]])].filter(Boolean)) {
        const at = way.p.map((p) => c.in.core.project(p.x, p.z));
        for (const { from, to, off } of solid)
          for (let i = 1; i < at.length; i++) {
            const inside = Math.min(at[i - 1].s, at[i].s) > from && Math.max(at[i - 1].s, at[i].s) < to;
            if (inside && at[i - 1].d < off !== at[i].d < off) crossed.push(`${c.id} at ${at[i].s.toFixed(0)} m`);
          }
      }
    }
  assert.ok(checked > 10);
  assert.deepEqual(crossed, []);
});

const within = (ring, p) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
};

inEveryCity('a crossing with traffic lights lies on the junction, behind the stop line', (M) => {
  let drawn = 0;
  let wanted = 0;
  for (const n of M.nodeList) {
    const crossings = signalCrossings(n);
    wanted += crossedArms(n).length;
    drawn += crossings.length;
    if (n.type !== 'light') assert.equal(crossings.length, 0);
    const ring = crossings.length && junctionOutline(n).flat();
    for (const { arm, lines, width, onArm } of crossings) {
      if (onArm) continue;
      const { x, z, d } = armKerb(arm, 0, 1);
      assert.ok(width >= 2.5 && width <= 4);
      for (const points of lines) {
        const line = new Poly(points);
        for (const share of [0.02, 0.25, 0.5, 0.75, 0.98]) {
          const p = line.at(line.len * share);
          assert.ok(within(ring, p), `${n.id} ${arm.e.id}`);
          assert.ok((x - p.x) * d.x + (z - p.z) * d.z > 0.7, `${n.id} ${arm.e.id}`);
        }
      }
    }
  }
  assert.ok(drawn > wanted * 0.75, `${drawn} of ${wanted}`);
});

inEveryCity('a real crossing can lie on a street that only leads away, clear of other streets and lines', (M) => {
  let seen = 0;
  for (const n of M.nodeList)
    for (const { arm, lines, onArm } of signalCrossings(n)) {
      if (!onArm) continue;
      seen++;
      const { e } = arm;
      assert.ok(e.oneway && !arm.canIn && n.crossings.includes(e.id), e.id);
      const at = lines.flat().map((p) => ({ ...e.core.project(p.x, p.z), p }));
      const [from, to] = [Math.min(...at.map(({ s }) => s)), Math.max(...at.map(({ s }) => s))];
      assert.ok(from > 0.5 && to < e.core.len - 1.5, `${e.id} ${from} to ${to} of ${e.core.len} m`);
      for (const { dist, p } of at) {
        assert.ok(Math.abs(dist - e.hw) < 0.05, e.id);
        for (const other of n.arms)
          if (other !== arm) assert.ok(other.e.poly.project(p.x, p.z).dist > other.e.hw, `${e.id} on ${other.e.id}`);
      }
      for (const line of roadLines(e))
        for (const [a, b] of strokes(line, e.core.len)) assert.ok(b < from || a > to, `${e.id} line at ${a} m`);
    }
  assert.ok(seen > 0);
});

const side = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) > 0;
const cross = ([a, b], [p, q]) => side(a, b, p) !== side(a, b, q) && side(p, q, a) !== side(p, q, b);

inEveryCity('no two crossings of a junction lie across each other', (M) => {
  let seen = 0;
  for (const n of M.nodeList) {
    const crossings = signalCrossings(n);
    for (const [i, a] of crossings.entries())
      for (const b of crossings.slice(i + 1)) {
        seen++;
        assert.ok(!a.lines.some((p) => b.lines.some((q) => cross(p, q))), `${n.id} ${a.arm.e.id} ${b.arm.e.id}`);
      }
  }
  assert.ok(seen > 0);
});

inEveryCity('the real crossings with traffic lights decide which arms get one', (M, { id }) => {
  const { signalCrossings: points } = JSON.parse(fs.readFileSync(path.join(townDir(id), 'graph.json'), 'utf8'));
  assert.ok(points.length > 0);
  const { mapped: placed } = markSignalCrossings(M.nodeList, points);
  assert.ok(placed > points.length * 0.6, `${placed} of ${points.length}`);
  const known = M.nodeList.filter((n) => n.crossings);
  assert.ok(known.length > 0);
  for (const n of known)
    assert.deepEqual(
      crossedArms(n)
        .map(({ e }) => e.id)
        .sort(),
      [...n.crossings].sort(),
    );
});

inEveryCity('lines inside a junction are short dashes and stay on the road', (M) => {
  let seen = 0;
  for (const n of M.nodeList) {
    if (n.type !== 'light' && n.type !== 'prio') continue;
    for (const { kind, dash, poly } of junctionLines(n)) {
      if (kind === 'crossing') continue;
      seen++;
      assert.equal(dash[0], dash[1]);
      const reach = Math.max(...n.arms.map(({ e, trim }) => trim + e.hw));
      for (const p of poly.p) assert.ok(Math.hypot(p.x - n.x, p.z - n.z) <= reach + 0.1, n.id);
    }
  }
  assert.ok(seen > 0);
});
