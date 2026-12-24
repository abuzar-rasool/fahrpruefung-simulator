import { encodeCover, greenCell } from '../js/core/cover.js';
import { WORLD_SIZE, worldKey } from '../js/core/world-format.js';
import { bridgeInstances } from '../js/render/bridges.js';
import { mapRoads, roadIndex } from '../js/render/stream-mesh.js';
import { SQUARE } from '../js/render/squares.js';
import { tunnelCuts } from '../js/render/tunnel-ground.js';
import { addAll } from '../js/core/util.js';

const finePlace = (box) => box.map((v) => Math.round(v * 1e4) / 1e4);

export function groundBlock(cover, key, species = []) {
  const { cell, x0, z0 } = cover;
  const [i, j] = key.split(',').map(Number);
  const x = (k) => Math.ceil((k * WORLD_SIZE - x0) / cell);
  const z = (k) => Math.ceil((k * WORLD_SIZE - z0) / cell);
  const i0 = x(i);
  const j0 = z(j);
  const w = x(i + 1) - i0;
  const h = z(j + 1) - j0;
  const green = new Uint8Array(w * h);
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const k = row * w + col;
      green[k] = greenCell(cover, i0 + col, j0 + row);
    }
  const trees = [];
  for (let i = 0; i < species.length; i += 5) trees.push(species.slice(i, i + 5));
  return Buffer.from(encodeCover({ cell, x0: i0, z0: j0, w, h, green, trees })).toString('base64');
}

export function detailCells(M, props, cover, cell, fronts = null) {
  const { roads, nodes } = mapRoads(M);
  const details = new Map();
  const part = (key) => {
    if (!details.has(key)) details.set(key, { roads: [], nodes: [], trees: [], lamps: [] });
    return details.get(key);
  };
  for (const [at, front] of Object.entries(fronts || {})) {
    const [x, z] = at.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Unknown building position ' + at);
    const local = part(worldKey(x, z));
    (local.frontages ??= {})[at] = front;
  }
  for (const [key, items] of roadIndex(roads, nodes, WORLD_SIZE)) {
    const local = part(key);
    const indices = new Map();
    const add = (i) => {
      if (!indices.has(i)) {
        indices.set(i, local.roads.length);
        local.roads.push(roads[i]);
      }
      return indices.get(i);
    };
    for (const i of items.roads) add(i);
    for (const i of items.nodes) {
      const n = nodes[i];
      local.nodes.push({ ...n, arms: n.arms.map((a) => ({ ...a, r: add(a.r) })) });
    }
  }
  for (const p of props.poles)
    if (p.lamp != null) part(worldKey(p.x, p.z)).lamps.push({ x: p.x, z: p.z, y: p.y, h: p.lamp });
  if (cover)
    for (let k = 0; k < cover.trees.length; k += 5) {
      const t = cover.trees;
      addAll(part(worldKey(t[k] / 10, t[k + 1] / 10)).trees, t.subarray(k, k + 5));
    }
  const groups = bridgeInstances(roads, roadIndex(roads, [], SQUARE), SQUARE);
  for (const boxes of groups.values())
    for (const box of boxes.map(finePlace)) {
      const local = cell(worldKey(box[0], box[2]));
      (local.supports ??= []).push(box);
    }
  for (const cut of tunnelCuts(roads)) {
    const local = cell(worldKey(...cut.p[0]));
    (local.cuts ??= []).push(cut);
  }
  for (const [key, detailsHere] of details) {
    const owner = cell(key);
    const roads = detailsHere.roads.map(({ i, a, b, sections }) => {
      const e = M.edgeList[i];
      owner.edges.add(e);
      const row = [e.id, i, a, b];
      const bridge = e.levels?.some(([, , level]) => level > 0);
      if (sections || bridge) row.push(e.na.arms.length, e.nb.arms.length);
      if (sections) row.push(sections.map((s) => [+s.startA + 2 * s.endB, s.wl, s.wr, s.wings, s.open]));
      return row;
    });
    const nodes = detailsHere.nodes.map((n) => n.arms.map((a) => 2 * a.r + a.end));
    owner.detail = { roads, nodes, frontages: detailsHere.frontages };
  }
  return details;
}
