import { decodeCell, runSlice } from '../core/world-cells.js';
import { mappedRoad } from './stream-mesh.js';

export function workerDetail(key, text, revision = null) {
  const { local, edges } = runSlice(decodeCell(key, text, null, true, revision), () => true).value;
  const byId = new Map(edges.map((e) => [e.id, e]));
  const roads = local.detail.roads.map(([id, i, a, b, na, nb, sections]) => {
    const e = byId.get(id);
    e.na = { arms: { length: na } };
    e.nb = { arms: { length: nb } };
    const road = mappedRoad(e, i, a, b, e.profile);
    if (sections)
      sections.forEach(([flags, wl, wr, wings, open], k) => {
        const s = road.sections[k];
        Object.assign(s, { wl, wr, startA: !!(flags & 1), endB: !!(flags & 2) });
        if (wings) s.wings = wings;
        if (open) s.open = open;
      });
    return road;
  });
  const nodes = local.detail.nodes.map((row) => {
    const arms = row.map((k) => ({ r: k >> 1, end: k & 1 }));
    const { r, end } = arms[0];
    const { x, z, type } = byId.get(local.detail.roads[r][0]).ends[end];
    return { x, z, sig: type === 'light', arms };
  });
  const lamps = local.poles.filter(([, p]) => p.lamp != null).map(([, p]) => ({ x: p.x, z: p.z, y: p.y, h: p.lamp }));
  return { roads, nodes, lamps, frontages: local.detail.frontages, trees: local.cover?.trees || [] };
}
