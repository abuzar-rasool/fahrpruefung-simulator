import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { armSide, closedConn, closureProps, closureSigns, closuresOf } from '../../js/core/closures.js';
import { SIGN_IMG } from '../../js/data/signs.js';
import { TR, trafficInit } from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { town } from '../helpers/game.js';

const ROUTE_AT_A5390E6 = { 7: 'dfbbee7b', 43051: 'ea35bc77' };
const hash = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
};
const routeText = () => MAP.route.map((s) => s.node + '>' + s.out).join(' ');

function build(seed, real = null) {
  MAP.town = real;
  MAP.built = false;
  town(seed);
}

const endOf = (e, i) => (i === 0 ? e.nb : e.na);
function reach(from) {
  const key = (e, i) => e.id + '|' + i;
  const seen = new Set([key(from.e, from.i)]);
  const q = [from];
  while (q.length) {
    const { e, i } = q.pop();
    const n = endOf(e, i);
    const next =
      n.type === 'portal' || n.type === 'deadend'
        ? [{ e, i: 1 - i }]
        : (n.connMap[e.id] || []).filter((c) => !c.bike && !c.closed).map((c) => ({ e: c.out, i: c.outIdx }));
    for (const s of next)
      if (s.e.lane[s.i] && !seen.has(key(s.e, s.i))) {
        seen.add(key(s.e, s.i));
        q.push(s);
      }
  }
  return seen;
}

function survey(seed, real) {
  build(seed, real);
  const C = closuresOf(MAP);
  const route = MAP.route;
  const banned = [];
  for (let k = 1; k < route.length; k++) {
    const n = MAP.nodes[route[k].node];
    const c = closedConn(n, MAP.edges[route[k - 1].out], MAP.edges[route[k].out]);
    if (c || MAP.edges[route[k].out].closure) banned.push(route[k].node + '>' + route[k].out);
  }
  const fromStart = reach({ e: MAP.edges[START.edge], i: 0 });
  const lost = route
    .filter((s) => !s.ab && MAP.edges[s.out].kind !== 'ramp')
    .map((s) => s.out + '|' + (MAP.edges[s.out].na.id === s.node ? 0 : 1))
    .filter((k) => !fromStart.has(k));
  const stuck = [];
  const stateOf = (s) => s.out + '|' + (MAP.edges[s.out].na.id === s.node ? 0 : 1);
  for (const t of Object.values(C.traps)) {
    const n = MAP.nodes[t.node];
    const at = route.findIndex((s, k) => k > 0 && s.node === t.node && route[k - 1].out === t.inEdge);
    assert.ok(at > 0, 'the trap is on the route: ' + t.node);
    const ahead = route.slice(at + 1).filter((s) => !s.ab && MAP.edges[s.out].kind !== 'ramp');
    for (const c of n.connMap[t.inEdge] || []) {
      if (c.bike || c.closed || c.out.id === t.edge) continue;
      const seen = reach({ e: c.out, i: c.outIdx });
      if (!ahead.some((s) => seen.has(stateOf(s)))) stuck.push(t.node + '>' + c.out.id);
    }
  }
  const signs = closureSigns(MAP);
  return {
    seed,
    real,
    route: routeText(),
    traps: Object.values(C.traps).map((t) => ({ ...t })),
    list: C.list.map((c) => ({ ...c })),
    banned,
    lost,
    stuck,
    signs,
    props: closureProps(MAP),
    geometry: geometry(C, signs),
  };
}

function geometry(C, signs) {
  const out = { corners: [], readable: [], works: [], turnSigns: [] };
  for (const cl of C.list) {
    if (cl.kind === 'anlieger') {
      const e = MAP.edges[cl.edge];
      for (const n of [e.na, e.nb]) {
        const here = signs.filter((s) => s.node === n.id && s.edge === e.id);
        const main = here.filter((s) => s.type === 'nokfz');
        const plates = here.filter((s) => s.type === 'zz:Anlieger frei');
        const a = n.armOf[e.id];
        const sides = main.map((s) => Math.sign((s.x - n.x) * -a.d.z + (s.z - n.z) * a.d.x));
        const towardsRoad = main.every((s) => Math.cos(s.h) * a.d.x + Math.sin(s.h) * a.d.z > 0.3);
        const atCorner = main.every((s) => (s.x - n.x) * a.d.x + (s.z - n.z) * a.d.z <= a.trim + 0.01);
        const offRoad = main.every((s) =>
          n.arms.every((q) => {
            const along = (s.x - n.x) * q.d.x + (s.z - n.z) * q.d.z;
            const across = Math.abs((s.x - n.x) * q.d.z - (s.z - n.z) * q.d.x);
            return along <= 0 || across >= q.e.hw + 0.3;
          }),
        );
        out.corners.push({
          main: main.length,
          plates: plates.length,
          sides: sides.sort().join(','),
          towardsRoad,
          atCorner,
          offRoad,
        });
      }
    }
    if (cl.trap && cl.kind !== 'noentry' && cl.kind !== 'oneway') {
      const n = MAP.nodes[cl.node];
      const inE = MAP.edges[cl.inEdge];
      const lane = inE.lane[n.armOf[inE.id].inIdx];
      const eye = lane.at(Math.max(0, lane.len - 50));
      const best = Math.max(
        ...signs
          .filter((s) => s.node === n.id && !/^zz/.test(s.type))
          .map((s) => {
            const dx = s.x - eye.x;
            const dz = s.z - eye.z;
            const L = Math.hypot(dx, dz);
            return L > 70 ? -1 : (Math.cos(s.h) * dx + Math.sin(s.h) * dz) / L;
          }),
      );
      out.readable.push({ kind: cl.kind, best });
    }
    if (cl.kind === 'turnban') {
      const n = MAP.nodes[cl.node];
      const allowed = (n.connMap[cl.inEdge] || []).filter((c) => !c.bike && !c.closed).map((c) => c.turn);
      out.turnSigns.push({ sign: cl.sign, banned: cl.side, allowed: [...new Set(allowed)].sort().join(',') });
    }
  }
  return out;
}

let cache = null;
function towns() {
  if (cache) return cache;
  cache = [];
  for (let seed = 1; seed <= 20; seed++) cache.push(survey(seed, null));
  cache.push(survey(43051, null));
  cache.push(survey(7, 'offenbach'));
  cache.push(survey(7, 'hanau'));
  MAP.town = null;
  return cache;
}
const generated = () => towns().filter((t) => !t.real);

test('closed roads and sign traps leave the town and the exam route exactly as before', () => {
  for (const seed of [7, 43051]) {
    const t = towns().find((q) => q.seed === seed && !q.real);
    assert.equal(hash(t.route), ROUTE_AT_A5390E6[seed], 'route of town ' + seed);
  }
});

test('the same town number always gives the same closed roads and sign traps', () => {
  const first = towns().find((q) => q.seed === 7 && !q.real);
  const again = survey(7, null);
  assert.deepEqual(again.list, first.list);
  assert.deepEqual(again.traps, first.traps);
});

test('no step of the exam route drives into a closed road or makes a banned turn', () => {
  for (const t of towns()) assert.deepEqual(t.banned, [], (t.real || 'town') + ' ' + t.seed);
});

test('every junction of the route stays reachable with the closed roads shut', () => {
  for (const t of towns()) assert.deepEqual(t.lost, [], (t.real || 'town') + ' ' + t.seed);
});

test('every other open road at a sign trap leads back to the route', () => {
  for (const t of towns()) assert.deepEqual(t.stuck, [], (t.real || 'town') + ' ' + t.seed);
});

test('the exam route meets a sign trap in nearly every town number, and sign 260 Anlieger frei is the most common one', () => {
  const all = generated();
  const withTrap = all.filter((t) => t.traps.length).length;
  assert.ok(withTrap >= 0.9 * all.length, withTrap + ' of ' + all.length);
  const count = {};
  for (const t of all) for (const q of t.traps) count[q.kind] = (count[q.kind] || 0) + 1;
  const top = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  assert.equal(top, 'anlieger', JSON.stringify(count));
});

test('the kinds of sign trap vary: Anlieger frei is not the only trap in most towns and a second trap is always another kind', () => {
  const all = generated();
  const onlyAnlieger = all.filter((t) => t.traps.length && t.traps.every((q) => q.kind === 'anlieger')).length;
  assert.ok(onlyAnlieger <= 0.35 * all.length, onlyAnlieger + ' of ' + all.length);
  const kinds = new Set(all.flatMap((t) => t.traps.map((q) => q.kind)));
  assert.deepEqual([...kinds].sort(), ['anlieger', 'noentry', 'oneway', 'turnban', 'works']);
  for (const t of towns()) {
    assert.ok(t.traps.length <= 2, (t.real || 'town') + ' ' + t.seed);
    if (t.traps.length === 2) assert.notEqual(t.traps[0].kind, t.traps[1].kind, (t.real || 'town') + ' ' + t.seed);
  }
});

test('every town also has closed streets away from the route, as in a real town', () => {
  for (const t of towns()) {
    const fixed = t.list.filter((c) => !c.trap && c.kind === 'anlieger').length;
    assert.ok(fixed >= (t.real ? 2 : 3), (t.real || 'town') + ' ' + t.seed + ': ' + fixed);
  }
});

test('the real towns Offenbach and Hanau get sign traps too', () => {
  for (const real of ['offenbach', 'hanau']) assert.ok(survey(3, real).traps.length >= 1, real);
  MAP.town = null;
});

test('sign 260 with the Anlieger frei plate stands on both corners of the closed street, turned towards the approaching driver', () => {
  for (const t of towns())
    for (const c of t.geometry.corners) {
      assert.equal(c.main, 2);
      assert.equal(c.plates, 2);
      assert.equal(c.sides, '-1,1');
      assert.ok(c.towardsRoad);
    }
});

test('sign 260 stands on the kerb corner of the junction, not set back into the street behind the corner houses', () => {
  for (const t of towns())
    for (const c of t.geometry.corners) {
      assert.ok(c.atCorner, (t.real || 'town') + ' ' + t.seed);
      assert.ok(c.offRoad, (t.real || 'town') + ' ' + t.seed + ': on the pavement, not in the road');
    }
});

test('the sign of every trap faces the approach lane closely enough to be read from 50 m', () => {
  for (const t of towns())
    for (const r of t.geometry.readable) assert.ok(r.best > 0.5, t.seed + ' ' + r.kind + ' ' + r.best.toFixed(2));
});

test('a road closed for works has barriers across the whole carriageway and no traffic is placed in it', () => {
  const t = towns().find((q) => q.list.some((c) => c.kind === 'works' && !q.real));
  build(t.seed);
  const works = closuresOf(MAP).list.filter((c) => c.kind === 'works');
  for (const cl of works) {
    const e = MAP.edges[cl.edge];
    const bars = closureProps(MAP).filter((b) => b.closure === cl.id);
    for (const s of [e.trimA + 4, e.len - e.trimB - 4]) {
      const p = e.poly.at(s);
      const across = bars
        .filter((b) => Math.abs((b.x - p.x) * p.dx + (b.z - p.z) * p.dz) < 0.5)
        .map((b) => (b.x - p.x) * -p.dz + (b.z - p.z) * p.dx);
      assert.ok(Math.max(...across) - Math.min(...across) + 1 >= 2 * e.hw - 0.2, 'barriers span the road');
    }
  }
  playerReset(-9999, -9999, 0, 0);
  TR.density = 2;
  trafficInit(P);
  TR.density = 1;
  for (const cl of works) assert.ok(!TR.veh.some((v) => v.e && v.e.id === cl.edge));
  assert.ok(TR.parked.some((b) => b.type === 'barrier' && b.closure === works[0].id));
});

test('a banned turn gets the mandatory direction sign that shows the allowed ways', () => {
  const SIGN = {
    'right,straight': 'mustSR',
    'left,straight': 'mustSL',
    straight: 'mustS',
    right: 'mustR',
    left: 'mustL',
  };
  let seen = 0;
  for (const t of towns())
    for (const s of t.geometry.turnSigns) {
      seen++;
      assert.equal(s.sign, SIGN[s.allowed], JSON.stringify(s));
      assert.ok(!s.allowed.split(',').includes(s.banned));
    }
  assert.ok(seen > 3);
});

test('the new signs are the official drawings: sign 260 and the mandatory directions 209 and 214', () => {
  for (const k of ['nokfz', 'mustR', 'mustL', 'mustS', 'mustSR', 'mustSL', 'zz:Anlieger frei'])
    assert.match(SIGN_IMG[k] || '', /^data:image\/png;base64,/, k);
});

test('the side of a road at a junction is read the same way as the turn into it', () => {
  build(7);
  for (const n of MAP.nodeList)
    for (const k in n.connMap)
      for (const c of n.connMap[k])
        if (!c.bike && n.type === 'rvl') {
          const side = armSide(c.ai, c.ao);
          if (side) assert.equal(side, c.turn, c.id);
        }
});
