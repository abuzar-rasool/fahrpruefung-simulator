import { gridAddSegment, gridAt, makeGrid } from './grid.js';

export function placeMappedStops(edges, points) {
  const grid = makeGrid(40);
  for (const e of edges) {
    delete e.zebra;
    delete e.zebraNear;
    delete e.bus;
    if (!e.sw || e.noAI || e.dead || e.lot || e.narrow || e.bay || e.rail != null) continue;
    for (let i = 1; i < e.poly.p.length; i++) gridAddSegment(grid, e, e.poly.p[i - 1], e.poly.p[i], 12);
  }
  const buses = [];
  const crossings = [];
  for (const [kind, x, z] of points) {
    let best;
    for (const i of gridAt(grid, x, z)) {
      const e = grid.items[i];
      const q = e.poly.project(x, z);
      if (best && q.dist >= best.q.dist) continue;
      if (q.dist > (kind === 'crossing' ? 3 : Math.min(12, e.hw + 4))) continue;
      best = { e, q };
    }
    if (!best) continue;
    const { e, q } = best;
    const margin = Math.min(q.s - e.trimA, e.len - e.trimB - q.s);
    const reach = kind === 'crossing' ? 3 : 7;
    if (Math.abs(e.poly.turn(q.s - reach, q.s + reach)) > 0.23) continue;
    if (kind === 'crossing' && margin >= 8) crossings.push({ e, s: q.s, margin });
    if (kind === 'bus' && margin >= 23 && q.d > 1 && e.median?.sd !== 1 && !e.bike) buses.push({ e, s: q.s, margin });
  }
  const bySpace = (a, b) => b.margin - a.margin;
  for (const { e, s } of crossings.sort(bySpace)) e.zebra ??= s;
  const stop = buses.sort(bySpace).find(({ e }) => e.zebra == null);
  if (stop) stop.e.bus = { s: stop.s, side: 1 };
}

export function activitySites(edges) {
  const sites = [];
  for (const e of edges) {
    if (e.dead || e.noAI || e.lot || e.narrow || e.levels?.length || e.vb || !e.sw || e.private || e.cut) continue;
    for (const [idx, lane] of e.lane.entries()) {
      if (!lane || lane.len < 53) continue;
      const end = idx ? e.na : e.nb;
      const tag =
        e.zebra != null
          ? 'crossing'
          : e.bus && !idx
            ? 'bus'
            : e.blane?.[idx]
              ? 'cycle'
              : end.type === 'light'
                ? 'signal'
                : 'street';
      let goal = lane.len - 4;
      if (tag === 'crossing' || tag === 'bus') {
        const point = e.poly.at(tag === 'bus' ? e.bus.s : e.zebra);
        goal = lane.project(point.x, point.z).s;
      }
      if (goal < 33 || (tag === 'crossing' && lane.len - goal < 8)) continue;
      const s = Math.max(6, goal - (tag === 'street' ? 58 : 40));
      const p = lane.at(s);
      const bend = Math.abs(lane.turn(s, goal));
      if (bend > 0.45) continue;
      sites.push({ tag, e, idx, s, goal, p, rank: bend * 400 + Math.hypot(p.x, p.z) + Math.max(0, 39 - goal + s) * 6 });
    }
  }
  return sites.sort((a, b) => a.rank - b.rank);
}
