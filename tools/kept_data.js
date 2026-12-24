import { gridAdd, gridNear, makeGrid } from '../js/core/grid.js';
import { carriedOver } from '../js/core/starts.js';
import { bundledHand, frontsIn, tilesIn } from './joined_city.js';
import { streetIndex } from './street_index.js';

const ROUNDING = 0.15;
const NEARBY = 12;
const NEXT_STREET = 25;
const SAME_END = 0.3;
const SAME_LINE = 0.5;
const SAME_WAY = 0.7;
const SAME_TREE = 2;
const HAND_LAYERS = ['signs', 'fronts', 'trees', 'places'];

export const intoFrameOf = (old, now) => (p) => {
  const [x, z] = carriedOver([p.x, p.z], old.geo, now.geo);
  return { ...p, x, z };
};

export function finder(rows) {
  const grid = makeGrid();
  for (const row of rows) gridAdd(grid, row, row.x, row.z);
  return (p, reach, keep = () => true) => {
    let best = null;
    let bestD = reach;
    for (const k of gridNear(grid, p.x, p.z, reach)) {
      const q = grid.items[k];
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d <= bestD && keep(q)) [best, bestD] = [q, d];
    }
    return best;
  };
}

export function buildingsOf({ dir, index }) {
  const parts = [];
  const trees = [];
  for (const tile of tilesIn(dir, index)) {
    tile.parts.forEach(([use, [x, z]], k) => parts.push({ x, z, use, flag: tile.flags[k] }));
    const list = tile.ground?.trees || [];
    for (let k = 0; k + 1 < list.length; k += 2) trees.push({ x: list[k], z: list[k + 1] });
  }
  return { parts, trees };
}

export function signsOf({ msigns }, streets) {
  const { types = [], list = [] } = msigns || {};
  const placed = list.filter(([, edge]) => streets.edges[edge]);
  return placed.map(([type, edge, permille, , dir]) => {
    const { poly } = streets.edges[edge];
    const { x, z, dx, dz } = poly.at((permille / 1000) * poly.len);
    const ends = [poly.p[0], poly.p.at(-1)];
    return { x, z, name: types[type], way: { x: dx * dir, z: dz * dir }, slack: poly.len / 2000, ends, poly };
  });
}

const frontName = ({ shops = [], normal, ...look }) =>
  JSON.stringify([look, normal || null, shops.map(([, , name]) => name)]);
const frontsOf = (fronts) =>
  Object.entries(fronts).map(([key, front]) => {
    const [x, z] = key.split(',').map(Number);
    return { x, z, name: frontName(front) };
  });
const placesOf = ({ graph }) => (graph.places || []).map(({ kind, name, x, z }) => ({ x, z, name: `${kind} ${name}` }));

export function handLayers(pack) {
  const streets = streetIndex(pack.graph);
  const { parts, trees } = buildingsOf(pack);
  const fronts = frontsIn(pack);
  const hand = bundledHand(pack.graph.id);
  return {
    signs: signsOf(pack.graph, streets),
    fronts: fronts
      ? frontsOf(fronts)
      : (hand?.frontages || []).map(({ x, z, front }) => ({ x, z, name: frontName(front) })),
    trees: [...trees, ...(hand?.trees || []).map(([x, z]) => ({ x, z }))],
    places: hand && !pack.graph.places ? placesOf({ graph: hand }) : placesOf(pack),
    walls: parts,
  };
}

const sameThing = (p, q) => q.name === p.name && (!p.way || p.way.x * q.way.x + p.way.z * q.way.z > SAME_WAY);

export function keptExactly(before, after, moved) {
  const taken = new Set();
  const find = finder(after);
  const lost = [];
  const shifted = [];
  const free = (p) => (q) => !taken.has(q) && sameThing(p, q);
  const other = before.map(moved).filter((p) => {
    const fits = (q) => free(p)(q) && Math.hypot(q.x - p.x, q.z - p.z) <= ROUNDING + (p.slack || 0) + (q.slack || 0);
    const hit = find(p, NEARBY, fits);
    if (hit) taken.add(hit);
    return !hit;
  });
  for (const p of other) {
    const now = find(p, NEARBY, free(p));
    if (now) {
      taken.add(now);
      shifted.push({ ...p, now, by: Math.hypot(now.x - p.x, now.z - p.z) });
    } else lost.push(p);
  }
  return { before: before.length, kept: before.length - other.length, lost, shifted, taken };
}

const lineMoved = ({ now, x, z }) => !!now.poly && now.poly.project(x, z).dist > SAME_LINE;
const otherPiece = (row, moved) =>
  row.ends.map(moved).some((p) => row.now.ends.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > SAME_END));

function reasonOf(layer, row, moved) {
  if (layer === 'signs' && otherPiece(row, moved)) return 'their piece of street has other ends now';
  if (layer === 'signs' && lineMoved(row)) return 'the line of their street lies elsewhere now';
  if (layer === 'trees' && row.by < SAME_TREE) return 'closer than two trees may stand';
  return null;
}

function explainSigns({ lost, shifted, taken, ...found }, after, moved) {
  const find = finder(after);
  const rest = lost.flatMap((row) => {
    const now = find(row, NEXT_STREET, (q) => !taken.has(q) && sameThing(row, q));
    const by = now && Math.hypot(now.x - row.x, now.z - row.z);
    const reason = now && reasonOf('signs', { ...row, now, by }, moved);
    if (reason) {
      taken.add(now);
      shifted.push({ ...row, now, by, reason });
      return [];
    }
    const twin = find(row, NEARBY, (q) => sameThing(row, q));
    return [{ ...row, reason: twin ? 'an equal sign stands beside them' : null }];
  });
  return { ...found, lost: rest, shifted, taken };
}

export function compareLayers(before, after, moved) {
  return Object.fromEntries(
    HAND_LAYERS.map((name) => {
      const found = keptExactly(before[name], after[name], moved);
      for (const row of found.shifted) row.reason = reasonOf(name, row, moved);
      return [name, name === 'signs' ? explainSigns(found, after[name], moved) : found];
    }),
  );
}

export const compareHand = (old, now, layersNow = handLayers(now)) =>
  compareLayers(handLayers(old), layersNow, intoFrameOf(old.graph, now.graph));

export const frontsWithoutWall = ({ fronts, walls }) => {
  const find = finder(walls);
  return fronts.filter((front) => !find(front, 0.01));
};
