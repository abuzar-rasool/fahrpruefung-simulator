import { gridAddBox, gridBox, makeGrid } from './grid.js';
import { realTown } from './map.js';
import { Poly } from './util.js';

const WALL = { step: 1, gap: 3, room: 0.8, touch: 0.05, straight: 0.1 };
const FREE = [];
const GRIDS = new WeakMap();
const BLOCKS = new WeakMap();

export const housesUrl = (graphUrl) => graphUrl.replace(/graph\.json$/, 'houses.json');

export async function loadHouses(url) {
  const response = await fetch(url).catch(() => null);
  return response?.ok ? response.json().catch(() => null) : null;
}

const offLine = (p, a, b) =>
  Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);

function corners(foot) {
  const kept = foot.filter((p, k) => offLine(p, foot.at(k - 1), foot[(k + 1) % foot.length]) > WALL.straight);
  return (kept.length > 2 ? kept : foot).map((p) => [Math.round(p.x * 10), Math.round(p.z * 10)]);
}

export function packOutlines(feet) {
  const out = { starts: [], counts: [], x: [], z: [] };
  let last = [0, 0];
  for (const [first, ...rest] of feet.map(corners)) {
    out.starts.push(first[0] - last[0], first[1] - last[1]);
    out.counts.push(rest.length);
    last = first;
    let at = first;
    for (const p of rest) {
      out.x.push(p[0] - at[0]);
      out.z.push(p[1] - at[1]);
      at = p;
    }
  }
  return out;
}

function openOutlines({ starts, counts, x, z }) {
  const grid = makeGrid(64);
  let [px, pz, k] = [0, 0, 0];
  for (const [i, count] of counts.entries()) {
    px += starts[2 * i];
    pz += starts[2 * i + 1];
    const foot = [{ x: px / 10, z: pz / 10 }];
    let [atX, atZ, x0, x1, z0, z1] = [px, pz, px, px, pz, pz];
    for (const end = k + count; k < end; k++) {
      atX += x[k];
      atZ += z[k];
      foot.push({ x: atX / 10, z: atZ / 10 });
      x0 = Math.min(x0, atX);
      x1 = Math.max(x1, atX);
      z0 = Math.min(z0, atZ);
      z1 = Math.max(z1, atZ);
    }
    gridAddBox(grid, foot, x0 / 10, x1 / 10, z0 / 10, z1 / 10);
  }
  return grid;
}

function wallPoints(foot) {
  const line = new Poly([...foot, foot[0]]);
  const count = Math.ceil(line.len / WALL.step);
  const inner = Array.from({ length: count }, (_, k) => line.at((line.len * k) / count));
  return [...foot, ...inner].map((p) => ({ x: p.x, z: p.z }));
}

function gridOf(outlines) {
  if (!GRIDS.has(outlines)) GRIDS.set(outlines, openOutlines(outlines));
  return GRIDS.get(outlines);
}

function touching(e, points) {
  const spans = [];
  const sides = { 1: [], '-1': [] };
  for (const { x, z } of points) {
    const { s, d, dist } = e.poly.project(x, z);
    if (dist > Math.abs(d) + WALL.touch) continue;
    if (Math.abs(d) < e.hw - WALL.touch) return spans;
    if (Math.abs(d) < e.hw + e.sw - WALL.touch) sides[d > 0 ? 1 : -1].push(s);
  }
  for (const side of [1, -1]) {
    const list = sides[side].sort((a, b) => a - b);
    let from = list[0];
    list.forEach((s, k) => {
      if (k + 1 < list.length && list[k + 1] - s < WALL.gap) return;
      spans.push([side, from - WALL.room, s + WALL.room]);
      from = list[k + 1];
    });
  }
  return spans;
}

export function outlineBlocks(e, outlines) {
  if (!e.sw) return FREE;
  const grid = gridOf(outlines);
  const reach = e.hw + e.sw;
  const xs = e.poly.p.map((p) => p.x);
  const zs = e.poly.p.map((p) => p.z);
  return gridBox(
    grid,
    Math.min(...xs) - reach,
    Math.max(...xs) + reach,
    Math.min(...zs) - reach,
    Math.max(...zs) + reach,
  ).flatMap((k) => touching(e, wallPoints(grid.items[k])));
}

export function walkBlocksOf(e) {
  const outlines = realTown()?.houses?.outlines;
  if (e.walkBlocks || !outlines) return e.walkBlocks || FREE;
  if (!BLOCKS.has(e)) BLOCKS.set(e, outlineBlocks(e, outlines));
  return BLOCKS.get(e);
}
