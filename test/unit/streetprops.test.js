import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { SIGN_IMG } from '../../js/data/signs.js';
import { clearances, roadIndex } from '../../js/render/carriageways.js';
import { PIC_ONLY, streetProps } from '../../js/render/streetprops.js';
import { lampShows } from '../../js/render/world.js';
import { useCity } from '../helpers/fingerprint.js';
import { town } from '../helpers/game.js';

const MARGIN = 0.5;
const drawn = (t) => !PIC_ONLY.test(t) || t in SIGN_IMG;

function city() {
  useCity(7, 'exam');
  return streetProps(MAP, { has: drawn, lampProps: true });
}

test.after(() => {
  MAP.city = false;
  MAP.town = undefined;
  MAP.built = false;
});

const allPoles = (SP) => SP.poles.flatMap((p) => [p, ...(p.shared || []).map((q) => ({ ...q, x: p.x, z: p.z }))]);
const group = (p) => (p.kind === 'sign' ? (p.real ? 'real sign' : 'sign') : p.kind);
const where = (p) =>
  `${group(p)} ${p.type || ''} ${p.edge || ''} ${p.node || ''} at ${p.x.toFixed(1)},${p.z.toFixed(1)} ` +
  `${p.gap.toFixed(2)} m from ${p.road}`;

function onRoad(SP) {
  return clearances(MAP, SP.poles)
    .filter((p) => p.gap < MARGIN)
    .sort((a, b) => a.gap - b.gap);
}

test('no pole of a city sign, signal or street lamp stands on a carriageway or within half a metre of it', () => {
  const SP = city();
  const bad = onRoad(SP);
  const kinds = {};
  for (const p of bad) kinds[group(p)] = (kinds[group(p)] || 0) + 1;
  assert.equal(bad.length, 0, JSON.stringify(kinds) + '\n' + bad.slice(0, 15).map(where).join('\n'));
  assert.ok(SP.poles.length > 15000, 'the city has its signs and lamps: ' + SP.poles.length);
});

test('every signal approach in the city keeps a signal head and every stop and give-way sign is drawn', () => {
  const SP = city();
  let protectedLefts = 0;
  let approaches = 0;
  let inView = 0;
  for (const L of SP.lights)
    for (const a of L.n.arms)
      if (a.canIn) {
        const heads = L.heads.filter((h) => h.e === a.e);
        const where = `light ${L.n.id} approach ${a.e.id}`;
        assert.ok(
          heads.some((h) => !h.arrow),
          where + ' needs a main lamp',
        );
        const lane = a.e.lane[a.inIdx];
        const mouth = lane.at(lane.len);
        approaches++;
        if (
          heads.some((h) => {
            if (h.arrow) return false;
            const x = h.x - mouth.x;
            const z = h.z - mouth.z;
            const ahead = x * mouth.dx + z * mouth.dz;
            const across = z * mouth.dx - x * mouth.dz + 0.37 + h.bracket;
            return ahead >= 2.8 && Math.abs(across) < 0.48 * (ahead + 2.5);
          })
        )
          inView++;
        const t = 22 - L.n.sigOff;
        const phase = (turn) => sigState(L.n, a.e.id, t, turn);
        const separate = phase('left') !== phase('straight');
        if (separate) protectedLefts++;
        assert.equal(
          heads.some((h) => h.m === 'B' && h.arrow),
          separate,
          where + ' left arrow',
        );
      }
  assert.ok(protectedLefts > 0, 'exercise mapped left-only signals');
  assert.ok(inView > 0.9 * approaches, `only ${inView}/${approaches} main signals within the forward sight line`);
  const want = [];
  for (const e of MAP.edgeList)
    for (const m of e.msigns || []) if (m.draw && /^(stop|yield)$/.test(m.code)) want.push(m);
  const real = allPoles(SP).filter((p) => /^(stop|yield)$/.test(p.real || ''));
  assert.equal(real.length, want.length);
  const lost = Object.keys(SP.stats.lost).filter((t) => /^(stop|yield|noentry|z30|z30end|vb|vbend)$/.test(t));
  assert.deepEqual(lost, [], 'no stop, give-way, no-entry or zone sign is left out for want of room');
  assert.equal(SP.stats.stuck, 0);
});

test('each lamp at a junction shows the light that counts for its own street', () => {
  const { lights } = city();
  let extra = 0;
  for (const L of lights)
    for (const h of L.heads.filter((q) => !q.arrow)) {
      if (!['A', 'C', 'I'].includes(h.m)) extra++;
      for (let t = 0; t < 70; t += 2)
        assert.equal(lampShows(L, h.m, t), sigState(L.n, h.e.id, t, 'straight'), `${L.n.id} ${h.e.id} at ${t} s`);
    }
  assert.ok(extra > 5, 'lamps of a third group: ' + extra);
});

test('the carriageway shapes cover the lanes and turn paths that cars drive on', () => {
  useCity(7, 'exam');
  const roads = roadIndex(MAP);
  let all = 0;
  let out = 0;
  const probe = (poly) => {
    for (let s = 0.5; s < poly.len - 0.5; s += 4) {
      const p = poly.at(s);
      all++;
      if (roads.gap(p.x, p.z, NaN).gap > 0.05) out++;
    }
  };
  for (const e of MAP.edgeList) if (!e.lot) for (const l of e.lane || []) if (l) probe(l);
  for (const n of MAP.nodeList)
    for (const list of Object.values(n.connMap || {})) for (const c of list) if (c.poly && !c.bike) probe(c.poly);
  assert.ok(out / all < 0.003, `${out} of ${all} lane points lie off the carriageway shapes`);
});

test('generated towns keep signs, signals and lamps off the carriageway too', () => {
  for (const seed of [3, 7]) {
    MAP.city = false;
    MAP.town = undefined;
    MAP.built = false;
    town(seed);
    const SP = streetProps(MAP, { has: drawn, lampProps: true });
    const bad = onRoad(SP);
    assert.equal(bad.length, 0, `seed ${seed}\n` + bad.slice(0, 10).map(where).join('\n'));
  }
});

test('every street into a mapped roundabout shows the roundabout sign, and the ring itself no priority sign', () => {
  const SP = city();
  const poles = new Map();
  for (const p of allPoles(SP)) if (p.kind === 'sign' && !p.real) poles.set(`${p.type} ${p.node} ${p.edge}`, p);
  const round = SP.signs.filter((q) => q.type === 'round');
  let entries = 0;
  for (const n of MAP.nodeList) {
    const ring = n.arms.filter((a) => a.e.ring);
    if (n.type !== 'prio' || ring.length !== 2 || n.arms.length < 3) continue;
    for (const { e } of ring) assert.ok(!poles.has(`prio ${n.id} ${e.id}`), `${n.id} ${e.id}`);
    for (const { e } of n.arms) {
      const pole = !e.ring && poles.get(`yield ${n.id} ${e.id}`);
      if (!pole) continue;
      const near = round.some((q) => Math.hypot(q.x - pole.x, q.z - pole.z) < 0.2);
      assert.ok(near, `${n.id} ${e.id}`);
      entries++;
    }
  }
  assert.ok(entries >= 8, `${entries} entries`);
});
