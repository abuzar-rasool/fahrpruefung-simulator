import { featureOrder, featureRng } from './world-format.js';
import { addAll, hyp, lineX, mulberry32 } from './util.js';

export const TRAPS = {
  anliegerFirst: 0.5,
  second: 0.5,
  gapSteps: 3,
  gapMetres: 400,
  anlieger: 4,
  anliegerReal: 3,
  works: 0.5,
  turnban: 0.6,
  free: 0.4,
  weights: { noentry: 1, oneway: 1, turnban: 1, works: 1, anlieger: 1 },
};
const CLOSURE_SIGN = { anlieger: 'nokfz', works: 'noveh' };
const TURN_SIGN = {
  'right,straight': 'mustSR',
  'left,straight': 'mustSL',
  straight: 'mustS',
  right: 'mustR',
  left: 'mustL',
};
const MEMO = new WeakMap();
const CORNER_SIGN = 0.85;
const CORNER_AT = 0.75;
const TRAINED_NEAR = 25;

const endOf = (e, idx) => (idx === 0 ? e.nb : e.na);
const plainConns = (n, e) => (n.connMap[e.id] || []).filter((c) => !c.bike);
const junction = (n) => (n.type === 'rvl' || n.type === 'prio') && !n.bend && !n.arrows;

export function armSide(ai, ao) {
  const fx = -ai.d.x;
  const fz = -ai.d.z;
  if (fx * ao.d.x + fz * ao.d.z > 0.7) return 'straight';
  const cr = fx * ao.d.z - fz * ao.d.x;
  return cr > 0.5 ? 'right' : cr < -0.5 ? 'left' : null;
}

export function closuresOf(M, tests = []) {
  if (M.world) return M.world.closures;
  const known = MEMO.get(M.edges);
  if (known) return known;
  const out = buildClosures(M, tests);
  MEMO.set(M.edges, out);
  return out;
}

function stateGraph(M) {
  const states = [];
  for (const e of M.edgeList)
    for (const i of [0, 1]) if (e.lane && e.lane[i] && e.kind !== 'ramp' && !e.dead) states.push([e, i]);
  const next = (e, i) => {
    const n = endOf(e, i);
    if (n.type === 'portal' || n.type === 'deadend') return [[e, 1 - i]];
    return plainConns(n, e)
      .filter((c) => !c.closed && c.out.kind !== 'ramp' && !c.out.dead)
      .map((c) => [c.out, c.outIdx]);
  };
  const fwd = new Map();
  const rev = new Map();
  const key = (e, i) => e.id + '|' + i;
  for (const [e, i] of states) {
    const k = key(e, i);
    if (!fwd.has(k)) fwd.set(k, []);
    for (const [o, j] of next(e, i)) {
      const t = key(o, j);
      fwd.get(k).push(t);
      if (!rev.has(t)) rev.set(t, []);
      rev.get(t).push(k);
    }
  }
  const reach = (g, from) => {
    const seen = new Set([from]);
    const q = [from];
    while (q.length)
      for (const t of g.get(q.pop()) || [])
        if (!seen.has(t)) {
          seen.add(t);
          q.push(t);
        }
    return seen;
  };
  const start = M.role.start + '|0';
  return { there: reach(fwd, start), back: reach(rev, start) };
}

function routeStates(M) {
  const out = [];
  for (const st of M.route) {
    const e = M.edges[st.out];
    if (!e || e.kind === 'ramp' || e.dead) continue;
    out.push(e.id + '|' + (e.na.id === st.node ? 0 : 1));
  }
  return out;
}

function closeConn(c, cl) {
  c.closed = true;
  c.closure = cl;
}
function closeEdge(e, cl) {
  const out = [];
  for (const n of [e.na, e.nb])
    for (const a of n.arms)
      if (a.e !== e) for (const c of n.connMap[a.e.id] || []) if (c.out === e && !c.closed) out.push(c);
  for (const c of out) closeConn(c, cl);
  e.closure = cl;
  if (cl.kind === 'works') e.noAI = true;
  return out;
}
function undo(conns, e) {
  for (const c of conns) {
    c.closed = false;
    c.closure = null;
  }
  if (e) {
    e.closure = null;
    e.noAI = false;
  }
}

const turnSign = (open) => TURN_SIGN[[...new Set(open.map((c) => c.turn))].sort().join(',')] || null;

export function closeMappedTurns(M, bans) {
  for (const e of M.edgeList)
    if (e.noThrough != null)
      for (const c of (e.noThrough === 0 ? e.na : e.nb).conns) if (c.out === e) closeConn(c, null);
  const approaches = new Map();
  for (const [n, from, to] of bans) {
    const key = 'Q' + n + '|q' + from;
    approaches.set(key, (approaches.get(key) || new Set()).add('q' + to));
  }
  M.turnBans = [];
  for (const [key, shut] of approaches) {
    const [node, inEdge] = key.split('|');
    const conns = M.edges[inEdge] ? plainConns(M.nodes[node], M.edges[inEdge]) : [];
    const open = conns.filter((c) => !shut.has(c.out.id));
    if (!open.length) continue;
    for (const c of conns) if (shut.has(c.out.id)) closeConn(c, null);
    const sign = turnSign(open);
    const banned = conns.filter((c) => shut.has(c.out.id) && !open.some((q) => q.turn === c.turn));
    if (!sign) continue;
    for (const c of banned) c.closure = { kind: 'turnban', node, inEdge, edge: c.out.id, side: c.turn, sign };
    if (banned.length) M.turnBans.push({ id: 'ban' + M.turnBans.length, ...banned[0].closure });
  }
}

export function closeTraps(M) {
  const open = (c) => !c.bike && !c.closed;
  const stuck = (c) => {
    const n = c.outIdx === 0 ? c.out.nb : c.out.na;
    return !['portal', 'deadend', 'rampend'].includes(n.type) && !n.connMap[c.out.id]?.some(open);
  };
  const conns = M.nodeList.flatMap((n) => n.conns.filter((c) => !c.bike));
  for (let found = conns; found.length;) {
    found = conns.filter((c) => !c.closed && stuck(c));
    for (const c of found) closeConn(c, null);
  }
}

function trainedNodes(M) {
  const places = M.trained || [];
  return M.nodeList.filter((n) => places.some(([x, z]) => hyp(n.x - x, n.z - z) < TRAINED_NEAR)).map((n) => n.id);
}

function usedByRoute(M) {
  const edges = new Set(M.route.map((s) => s.out));
  const nodes = new Set(M.route.map((s) => s.node));
  const R = M.role;
  for (const id of [R.start, R.park, R.gb, R.siren, R.oneway, R.exitIn && R.exitIn.id]) if (id) edges.add(id);
  for (const q of R.sites || []) for (const id of [q.A, q.B, q.S]) edges.add(id);
  const s = M.edges[R.start];
  const keepOpen = [...(s ? [s.a, s.b] : []), ...trainedNodes(M)];
  const turns = new Set();
  for (let k = 1; k < M.route.length; k++) turns.add(M.route[k].node + '|' + M.route[k - 1].out + '|' + M.route[k].out);
  return { edges, nodes, keepOpen, turns };
}

function acuteFork(n, e) {
  const a = n.armOf[e.id];
  return n.arms.some((q) => q !== a && q.d.x * a.d.x + q.d.z * a.d.z > 0.75);
}

function closable(e, used) {
  return (
    (e.kind === 'town' || e.kind === 'zone') &&
    !e.oneway &&
    !e.noAI &&
    !e.dead &&
    !e.vb &&
    !e.narrow &&
    !e.school &&
    !e.bus &&
    !e.bikeStreet &&
    !e.bay &&
    !e.cond &&
    !e.temp &&
    !e.closure &&
    e.zebra == null &&
    !e.zebraNear &&
    e.rail == null &&
    e.core.len >= 45 &&
    e.core.len <= 260 &&
    !used.edges.has(e.id) &&
    [e.na, e.nb].every((n) => junction(n) && !used.keepOpen.includes(n.id) && !acuteFork(n, e))
  );
}

function routeSlots(M, used) {
  const R = M.route;
  const slots = [];
  let metres = 0;
  const near = (k) => {
    for (let j = Math.max(0, k - 2); j <= Math.min(R.length - 1, k + 2); j++) {
      const s = R[j];
      if (s.task || s.back || s.ab || s.uturn || s.out === 'r1' || s.out === 'r2') return true;
    }
    return false;
  };
  for (let k = 0; k < R.length; k++) {
    if (k > 0) metres += M.edges[R[k - 1].out].len;
    if (k < 2 || near(k)) continue;
    const st = R[k];
    const n = M.nodes[st.node];
    if (!n || !junction(n) || used.keepOpen.includes(n.id)) continue;
    const inE = M.edges[R[k - 1].out];
    const outE = M.edges[st.out];
    const ai = n.armOf[inE.id];
    if (!ai || !ai.canIn || inE.tl[ai.inIdx] || inE.core.len < 60 || outE.core.len < 80) continue;
    const pc = plainConns(n, inE).find((c) => c.out === outE);
    if (!pc) continue;
    for (const a of n.arms) {
      if (a === ai || a.e === outE) continue;
      const side = armSide(ai, a);
      if (!side) continue;
      const base = { k, metres, node: n.id, inEdge: inE.id, edge: a.e.id, side, out: outE.id, planTurn: pc.turn };
      if (side === 'straight') {
        if (pc.turn !== 'straight' && a.canOut && closable(a.e, used)) slots.push({ ...base, kind: 'works' });
        continue;
      }
      if (!a.canOut) {
        if (a.canIn && a.e.kind !== 'ramp' && !a.e.dead && !used.edges.has(a.e.id) && pc.turn !== side)
          slots.push({ ...base, kind: pc.turn === 'straight' ? 'noentry' : 'oneway' });
        continue;
      }
      if (pc.turn === 'straight' && closable(a.e, used)) slots.push({ ...base, kind: 'anlieger' });
      const tc = plainConns(n, inE).find((c) => c.out === a.e);
      if (tc && tc.turn !== 'straight' && pc.turn !== tc.turn && !used.turns.has(n.id + '|' + inE.id + '|' + a.e.id))
        slots.push({ ...base, side: tc.turn, kind: 'turnban' });
    }
  }
  return slots;
}

function neededStates(M, routes) {
  const { there, back } = stateGraph(M);
  return routes.flatMap(routeStates).filter((k) => there.has(k) && back.has(k));
}
function allReachable(M, need) {
  const { there, back } = stateGraph(M);
  return need.every((k) => there.has(k) && back.has(k));
}

function closeFor(M, spec, cl) {
  if (spec.kind === 'anlieger' || spec.kind === 'works') {
    const edge = M.edges[spec.edge];
    return edge.closure ? null : { edge, conns: closeEdge(edge, cl) };
  }
  if (spec.kind !== 'turnban') return { edge: null, conns: [] };
  const all = plainConns(M.nodes[spec.node], M.edges[spec.inEdge]);
  const c = all.find((q) => q.out.id === spec.edge);
  const mapped = (M.turnBans || []).some((q) => q.node === spec.node && q.inEdge === spec.inEdge);
  if (!c || c.closed || mapped) return null;
  closeConn(c, cl);
  cl.sign = turnSign(all.filter((q) => !q.closed));
  if (cl.sign) return { edge: null, conns: [c] };
  undo([c], null);
  return null;
}

export function offersTrap(M) {
  const need = neededStates(M, [M]);
  return routeSlots(M, usedByRoute(M)).some((slot) => {
    const shut = closeFor(M, slot, { ...slot });
    if (!shut) return false;
    const fits = !shut.conns.length || allReachable(M, need);
    undo(shut.conns, shut.edge);
    return fits;
  });
}

function shuffled(R, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

function buildClosures(M, tests) {
  const R = mulberry32((M.seed * 4567 + 88) | 0);
  const routes = tests.map(({ role, route }) => ({ ...M, role, route }));
  const used = usedByRoute(M);
  for (const route of routes) {
    const more = usedByRoute(route);
    for (const key of ['edges', 'nodes', 'turns']) for (const id of more[key]) used[key].add(id);
    addAll(used.keepOpen, more.keepOpen);
    for (const step of route.route) if (step.site) used.keepOpen.push(step.site.node);
  }
  const mapped = M.turnBans || [];
  const list = [...mapped];
  const traps = {};
  const need = neededStates(M, [M, ...routes]);
  const apply = (spec) => {
    const cl = { id: 'cl' + list.length, ...spec };
    const shut = closeFor(M, spec, cl);
    if (!shut) return null;
    if (shut.conns.length && !allReachable(M, need)) {
      undo(shut.conns, shut.edge);
      return null;
    }
    if (!cl.sign) cl.sign = CLOSURE_SIGN[spec.kind] || 'noentry';
    list.push(cl);
    return cl;
  };

  const draw = (name) => (M.info?.worldBake ? featureRng(M.seed, 'closure:' + M.role.start + ':' + name)() : R());
  const order = (list) =>
    M.info?.worldBake
      ? featureOrder(M.seed, 'closure', list, (q) => q.id || [q.kind, q.node, q.inEdge, q.edge].join(':'))
      : shuffled(R, list);
  const byKind = (pool) => {
    const kinds = [...new Set(pool.map((s) => s.kind))].sort();
    const w = TRAPS.weights;
    const ranked = kinds
      .map((k) => [k, draw('kind:' + k) * (w[k] || 0.3)])
      .sort((a, b) => b[1] - a[1])
      .map((x) => x[0]);
    return ranked.flatMap((k) => order(pool.filter((s) => s.kind === k)));
  };
  const T = mulberry32((M.seed * 2711 + 188) | 0);
  const trapDraw = (name) => (M.info?.worldBake ? draw('trap:' + name) : T());
  function pickTraps(route, test) {
    const slots = routeSlots(route, used);
    const setTrap = (order) => {
      for (const s of order) {
        if (tests.length && traps[s.node + '|' + s.inEdge]) continue;
        const cl = apply({ ...s, trap: true });
        if (cl) {
          traps[s.node + '|' + s.inEdge] = cl;
          if (test) {
            test.traps.push({ ...cl });
            for (const key of ['trap', 'k', 'metres', 'planTurn', 'out']) delete cl[key];
            return test.traps.at(-1);
          }
          return cl;
        }
      }
      return null;
    };
    const anl = slots.filter((s) => s.kind === 'anlieger');
    const rest = slots.filter((s) => s.kind !== 'anlieger');
    const first = setTrap(
      trapDraw('anlieger') < TRAPS.anliegerFirst ? order(anl).concat(byKind(rest)) : byKind(rest).concat(order(anl)),
    );
    if (first && trapDraw('second') < TRAPS.second)
      setTrap(
        byKind(
          slots.filter(
            (s) =>
              s.kind !== first.kind &&
              Math.abs(s.k - first.k) >= TRAPS.gapSteps &&
              Math.abs(s.metres - first.metres) >= TRAPS.gapMetres &&
              s.edge !== first.edge &&
              !traps[s.node + '|' + s.inEdge],
          ),
        ),
      );
  }
  if (tests.length) routes.forEach((route, i) => pickTraps(route, tests[i]));
  else pickTraps(M, null);
  const free = M.edgeList.filter((e) => closable(e, used) && !used.nodes.has(e.a) && !used.nodes.has(e.b));
  const loose = M.edgeList.filter((e) => closable(e, used));
  let left = M.info && M.info.town ? TRAPS.anliegerReal : TRAPS.anlieger;
  for (const e of order(free.length >= left ? free : loose)) {
    if (left <= 0) break;
    if (apply({ kind: 'anlieger', edge: e.id, node: e.a, trap: false })) left--;
  }
  if (draw('works') < TRAPS.works)
    for (const e of order(loose)) if (apply({ kind: 'works', edge: e.id, node: e.a, trap: false })) break;
  if (draw('turn') < TRAPS.turnban) {
    const opts = [];
    for (const n of M.nodeList) {
      if (!junction(n) || used.keepOpen.includes(n.id)) continue;
      for (const ai of n.arms) {
        if (!ai.canIn || ai.e.tl[ai.inIdx] || ai.e.core.len < 60 || ai.e.kind === 'ramp') continue;
        for (const c of plainConns(n, ai.e))
          if (
            c.turn === 'left' &&
            !c.closed &&
            !used.keepOpen.includes(endOf(c.out, c.outIdx).id) &&
            !used.turns.has(n.id + '|' + ai.e.id + '|' + c.out.id)
          )
            opts.push({ kind: 'turnban', node: n.id, inEdge: ai.e.id, edge: c.out.id, side: 'left', trap: false });
      }
    }
    for (const s of order(opts)) if (apply(s)) break;
  }
  return { list, traps };
}

export function closedConn(n, inE, outE) {
  const c = (n.connMap[inE.id] || []).find((q) => !q.bike && q.out === outE);
  return c && c.closed ? c.closure : null;
}

function spot(e, idx, fromMouth, left, extra) {
  const L = e.core.len;
  const sl = Math.max(0.5, L - fromMouth);
  const s = e.trimA + (idx === 0 ? sl : L - sl);
  const p = e.poly.at(s);
  const sg = idx === 0 ? 1 : -1;
  const tx = p.dx * sg;
  const tz = p.dz * sg;
  const off = (e.hw + (e.sw ? 0.8 : 1.3) + (extra || 0)) * (left ? -1 : 1);
  return { x: p.x - tz * off, z: p.z + tx * off, h: Math.atan2(tz, tx) };
}

function kerbCorner(n, a, o, sd, off) {
  const ra = { x: -a.d.z * sd, z: a.d.x * sd };
  const flip = -o.d.z * a.d.x + o.d.x * a.d.z < 0 ? -1 : 1;
  const ro = { x: -o.d.z * flip, z: o.d.x * flip };
  const wo = o.e.hw + (o.e.sw ? 0.8 : 1.3);
  const R = { x: n.x + a.d.x * a.trim + ra.x * off, z: n.z + a.d.z * a.trim + ra.z * off };
  const L = { x: n.x + o.d.x * o.trim + ro.x * wo, z: n.z + o.d.z * o.trim + ro.z * wo };
  const X = lineX({ x: n.x + ra.x * off, z: n.z + ra.z * off }, a.d, { x: n.x + ro.x * wo, z: n.z + ro.z * wo }, o.d);
  const ok = X && Math.abs(a.d.x * o.d.z - a.d.z * o.d.x) > 0.2 && Math.abs(X.t) < 40 && Math.abs(X.u) < 40;
  const M = ok ? X : { x: (R.x + L.x) / 2, z: (R.z + L.z) / 2 };
  const t = CORNER_AT;
  const k = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  return { x: k[0] * R.x + k[1] * M.x + k[2] * L.x, z: k[0] * R.z + k[1] * M.z + k[2] * L.z };
}

function cornerSigns(M, n, e, type, out) {
  const a = n.armOf[e.id];
  const px = -a.d.z;
  const pz = a.d.x;
  const off = e.hw + (e.sw ? 0.8 : 1.3);
  const y0 = e.sw ? 2.0 : 1.5;
  for (const sd of [1, -1]) {
    let best = null;
    let bd = 0.3;
    for (const o of n.arms) {
      if (o === a) continue;
      const d = (o.d.x * px + o.d.z * pz) * sd;
      if (d > bd) {
        bd = d;
        best = o;
      }
    }
    const fx = best ? -best.d.x : -px * sd;
    const fz = best ? -best.d.z : -pz * sd;
    const hx = fx + a.d.x;
    const hz = fz + a.d.z;
    const { x, z } = best
      ? kerbCorner(n, a, best, sd, off)
      : { x: n.x + a.d.x * a.trim + px * sd * off, z: n.z + a.d.z * a.trim + pz * sd * off };
    const h = Math.atan2(hz, hx);
    const plate = type === 'nokfz';
    out.push({
      type,
      x,
      z,
      h,
      size: CORNER_SIGN,
      height: y0 + (plate ? CORNER_SIGN * 0.48 + 0.03 : 0) + CORNER_SIGN / 2,
      noPole: false,
      node: n.id,
      edge: e.id,
    });
    if (plate)
      out.push({
        type: 'zz:Anlieger frei',
        x,
        z,
        h,
        size: CORNER_SIGN,
        height: y0 + CORNER_SIGN * 0.24,
        noPole: true,
        node: n.id,
        edge: e.id,
      });
  }
}

export function closureSigns(M) {
  const out = [];
  for (const cl of closuresOf(M).list) {
    if (cl.kind === 'anlieger' || cl.kind === 'works') {
      const e = M.edges[cl.edge];
      for (const n of [e.na, e.nb]) {
        cornerSigns(M, n, e, cl.sign, out);
        if (cl.kind === 'works')
          for (const o of n.arms)
            if (o.e !== e && o.canIn && o.e.core.len >= 70 && o.e.kind !== 'ramp') {
              const q = spot(o.e, o.inIdx, 40, false, 0);
              out.push({ type: 'works', ...q, size: 0.8, height: 2.3, noPole: false, node: n.id, edge: o.e.id });
            }
      }
    } else if (cl.kind === 'turnban' && cl.sign) {
      const n = M.nodes[cl.node];
      const e = M.edges[cl.inEdge];
      const a = n.armOf[e.id];
      for (const left of e.hw > 4 ? [false, true] : [false]) {
        const q = spot(e, a.inIdx, 9, left, 0);
        out.push({ type: cl.sign, ...q, size: 0.8, height: 2.3, noPole: false, node: n.id, edge: e.id });
      }
    }
  }
  return out;
}

export function closureProps(M) {
  const out = [];
  for (const cl of closuresOf(M).list) {
    if (cl.kind !== 'works') continue;
    const e = M.edges[cl.edge];
    for (const s of [e.trimA + 4, e.len - e.trimB - 4]) {
      const p = e.poly.at(s);
      for (let d = -e.hw + 0.55; d <= e.hw - 0.5; d += 1.1)
        out.push({
          type: 'barrier',
          cross: true,
          parked: true,
          closure: cl.id,
          x: p.x - p.dz * d,
          z: p.z + p.dx * d,
          h: Math.atan2(p.dz, p.dx),
          v: 0,
          len: 0.3,
          wid: 1.0,
          ind: 0,
          brake: false,
          color: 0,
        });
    }
  }
  return out;
}
