import { CITY, MAP, START, buildPieceMap, setCityGraph } from './map.js';
import { hyp, addAll } from './util.js';

export const PIECES = {
  tuv: { at: 'start', r: 450, de: 'TÜV-Hof mit Rowentastraße und Waldstraße' },
  pair: { at: [826, 523], r: 300, de: 'Ampelpaar über den Mittelstreifen der Waldstraße' },
  ring: { at: [773, 11], r: 350, de: 'Friedrichsring mit getrennten Fahrbahnen und Ampelpaar' },
};
export function cityPiece(T, x, z, r, id = T.id + '@' + Math.round(x) + ',' + Math.round(z) + ',' + r) {
  const inside = T.nodes.map(([nx, nz]) => hyp(nx - x, nz - z) <= r);
  const edges = T.edges.map((e) => (inside[e[0]] || inside[e[1]] ? e : null));
  const start = T.start && hyp(T.start[0] - x, T.start[1] - z) < r ? T.start : [x, z];
  return { ...T, id, edges, start, piece: { at: [x, z], r, of: T.id } };
}

export function namedPiece(T, name) {
  const p = PIECES[name];
  const [x, z] = p.at === 'start' ? T.start : p.at;
  return cityPiece(T, x, z, p.r, T.id + ':' + name);
}

export function usePiece(piece, seed = 1) {
  setCityGraph(piece);
  MAP.town = piece.id;
  MAP.city = true;
  MAP.cityOnly = true;
  const keep = CITY.picks;
  CITY.picks = piece.piece.r;
  try {
    return buildPieceMap(seed);
  } finally {
    CITY.picks = keep;
  }
}

export function pieceRoute(M, goals, from = { e: M.edges[START.edge], i: 0 }) {
  const steps = [];
  let at = from;
  for (const goal of goals) {
    const test = typeof goal === 'function' ? goal : (e) => e.id === goal;
    const leg = pathTo(M, at, test);
    if (!leg) return null;
    addAll(steps, leg.steps);
    at = leg.end;
  }
  let len = 0;
  for (const st of steps) len += M.edges[st.out].len;
  M.route = steps;
  M.info.route = { min: +(len / 8 / 60).toFixed(1), km: +(len / 1000).toFixed(1), tags: [] };
  return steps;
}

function pathTo(M, from, goal) {
  const key = (e, i) => e.id + ':' + i;
  const dist = new Map([[key(from.e, from.i), 0]]);
  const prev = new Map();
  const open = [{ e: from.e, i: from.i, d: 0 }];
  while (open.length) {
    open.sort((a, b) => b.d - a.d);
    const s = open.pop();
    const k = key(s.e, s.i);
    if (s.d > dist.get(k)) continue;
    if (s.d > 0 && goal(s.e, s.i)) {
      const steps = [];
      for (let q = k; prev.has(q); q = prev.get(q).from) steps.unshift(prev.get(q).step);
      return { steps, end: { e: s.e, i: s.i } };
    }
    const n = s.i === 0 ? s.e.nb : s.e.na;
    for (const c of n.connMap[s.e.id] || []) {
      if (c.bike) continue;
      const on = c.outIdx === 0 ? c.out.nb : c.out.na;
      if (c.out.dead || c.out.cut || on.type === 'deadend' || on.type === 'portal') continue;
      if (c.turn !== 'straight' && n.type !== 'pass' && s.e.core.len < 36 && !s.e.apart) continue;
      const d = s.d + c.out.len + (c.turn === 'straight' ? 2 : 6);
      const q = key(c.out, c.outIdx);
      if (d >= (dist.has(q) ? dist.get(q) : Infinity)) continue;
      dist.set(q, d);
      prev.set(q, { from: k, step: { node: n.id, out: c.out.id } });
      open.push({ e: c.out, i: c.outIdx, d });
    }
  }
  return null;
}
