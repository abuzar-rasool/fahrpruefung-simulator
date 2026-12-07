import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CORNER_FIT, DESIGN_CAR, cornerCurve, cornerFits, cornerKerbs, mouthExt } from '../../js/core/kerbs.js';
import { Poly } from '../../js/core/util.js';
import { TYRE, kerbContact } from '../../js/sim/kerb.js';
import { CAR } from '../../js/sim/player.js';
import { town } from '../helpers/game.js';

const TOWNS = [
  [undefined, 1],
  [undefined, 3],
  [undefined, 8],
  ['hanau', 1],
  ['offenbach', 1],
];
const build = (id, seed) => {
  MAP.town = id;
  town(seed);
  MAP.town = undefined;
  return MAP;
};
const fitted = (f) => f.ea || f.eb || f.push;
const room = (e) =>
  Math.min(
    ...e.lane.filter(Boolean).map((ln) => {
      const q = ln.at(ln.len / 2);
      return e.hw - e.poly.project(q.x, q.z).dist - TYRE.side;
    }),
  );
const label = (id, seed) => (id || 'generated') + ' ' + seed;

function worstOnLine(n, c) {
  let most = -Infinity;
  let where = '';
  const at = (x, z, h, e, s) => {
    const body = { x: x + Math.cos(h) * CAR.cRear, z: z + Math.sin(h) * CAR.cRear, h };
    const P = e ? { ...body, e, jx: null, loc: { e, s } } : { ...body, e: null, loc: null, jx: { node: n } };
    const o = kerbContact(P, null).worst.overlap;
    if (o > most) {
      most = o;
      where = (e ? 'after ' : 'in ') + s.toFixed(1);
    }
  };
  for (let s = 0; s <= c.poly.len; s += 0.25) {
    const p = c.poly.at(s);
    at(p.x, p.z, Math.atan2(p.dz, p.dx), null, s);
  }
  const lo = c.out.lane[c.outIdx];
  for (let s = 0.25; s <= Math.min(6, lo.len); s += 0.25) {
    const p = lo.at(s);
    const es = c.out.poly.project(p.x, p.z).s;
    at(p.x, p.z, Math.atan2(p.dz, p.dx), c.out, es);
  }
  return { most, where };
}

test('the corner fit plans for the car that is driven: same wheelbase and tyre track, a turn it can make', () => {
  assert.equal(DESIGN_CAR.wheelbase, CAR.L);
  assert.equal(DESIGN_CAR.track, TYRE.side);
  assert.ok(DESIGN_CAR.turn >= CAR.L / Math.tan(CAR.maxSteer));
});

test('a tight corner is widened by at most 2 m along each street and 75 cm at its middle, so crossings and signs stay on the pavement', () => {
  let count = 0;
  for (const [id, seed] of TOWNS) {
    build(id, seed);
    for (const n of MAP.nodeList)
      for (const f of cornerFits(n)) {
        if (!fitted(f)) continue;
        count++;
        assert.ok(f.ea <= CORNER_FIT.pull && f.eb <= CORNER_FIT.pull, `${label(id, seed)} ${n.id}`);
        assert.ok(f.push <= CORNER_FIT.bulge, `${label(id, seed)} ${n.id}`);
      }
  }
  assert.ok(count > 20, `only ${count} corners were widened`);
});

test('at every widened corner the traffic lines keep the tyres off the corner and off the street kerb next to it', () => {
  for (const [id, seed] of TOWNS) {
    build(id, seed);
    const bad = [];
    for (const n of MAP.nodeList) {
      const fits = cornerFits(n);
      if (!fits.some(fitted)) continue;
      for (const c of n.conns) {
        if (c.bike) continue;
        const w = worstOnLine(n, c);
        if (w.most > -Math.min(0.1, room(c.in), room(c.out)) + 0.02)
          bad.push(`${n.id} ${c.id} ${w.most.toFixed(2)} ${w.where}`);
      }
    }
    assert.deepEqual(bad.slice(0, 5), [], label(id, seed));
  }
});

test('the narrow left turn from a 4 m street into a 5.5 m street leaves the front tyre room at the far kerb', () => {
  build(undefined, 8);
  const n = MAP.nodes.K23;
  const c = n.connMap.v22.find((k) => k.out.id === 'h13');
  assert.equal(c.turn, 'left');
  const i = n.arms.findIndex((a) => a.e.id === 'h13');
  assert.ok(fitted(cornerFits(n)[i]));
  assert.ok(mouthExt(MAP.edges.h13, n === MAP.edges.h13.na ? 0 : 1, MAP.edges.h13.na === n ? 1 : -1) > 0);
  assert.ok(worstOnLine(n, c).most < -0.15, `front tyre only ${(-worstOnLine(n, c).most).toFixed(2)} m from the kerb`);
});

test('a corner that already leaves room keeps exactly its old kerb', () => {
  for (const [id, seed] of TOWNS) {
    build(id, seed);
    let same = 0;
    for (const n of MAP.nodeList) {
      const fits = cornerFits(n);
      const K = n.arms.length;
      const kerbs = cornerKerbs(n);
      let k = 0;
      for (let i = 0; i < K && K >= 2 && n.type !== 'roundabout'; i++) {
        const a = n.arms[i];
        const b = n.arms[(i + 1) % K];
        if (!a.e.sw && !b.e.sw) continue;
        if (K === 2 && Math.abs(a.d.x * b.d.x + a.d.z * b.d.z) > 0.95) continue;
        const kerb = kerbs[k++];
        if (fitted(fits[i])) continue;
        assert.deepEqual(kerb.poly.p, new Poly(cornerCurve(a, b, a.e.hw, b.e.hw, 16, { ea: 0, eb: 0, push: 0 })).p);
        for (const [arm, end] of [
          [a, a.end],
          [b, b.end],
        ])
          for (const side of [1, -1]) if (mouthExt(arm.e, end, side)) assert.ok(arm.e.sw);
        same++;
      }
    }
    assert.ok(same > 50, label(id, seed));
  }
});

test('widening the corners changes nothing in the town plan, so every route stays the same', () => {
  build(undefined, 8);
  const before = JSON.stringify({ route: MAP.route, info: MAP.info, role: MAP.role });
  const keys = MAP.nodeList.map((n) => Object.keys(n).join(','));
  const edgeKeys = MAP.edgeList.map((e) => Object.keys(e).join(','));
  for (const n of MAP.nodeList) cornerFits(n);
  assert.equal(JSON.stringify({ route: MAP.route, info: MAP.info, role: MAP.role }), before);
  assert.deepEqual(
    MAP.nodeList.map((n) => Object.keys(n).join(',')),
    keys,
  );
  assert.deepEqual(
    MAP.edgeList.map((e) => Object.keys(e).join(',')),
    edgeKeys,
  );
});
