import { makeGrid, gridAdd, gridNear, mapGrids } from './grid.js';
import { hyp } from './util.js';

const LAY_BY_DEPTH = 2.5;
export const BOX = {
  wide: 2.7,
  depth: 5.4,
  boxes: 5,
  free: 2,
  end: 0.4,
  before: 55,
  after: 28,
  cell: 120,
  behind: 1.2,
};
const SPACE = { half: 14, step: 2, toEnd: 36, straight: 0.05, most: 0.07 };
export function straightestPlace(e) {
  const middle = e.len / 2;
  const bendAt = (s) => {
    let most = 0;
    for (let d = -SPACE.half; d <= SPACE.half; d += 2)
      most = Math.max(most, Math.abs(e.poly.turn(s - SPACE.half, s + d)));
    return most;
  };
  let best = { s: middle, bend: bendAt(middle) };
  for (let off = SPACE.step; best.bend > SPACE.straight && off <= middle - SPACE.toEnd; off += SPACE.step)
    for (const s of [middle - off, middle + off]) {
      const bend = bendAt(s);
      if (bend < best.bend) best = { s, bend };
    }
  return best;
}
export const roomToPark = (e) => straightestPlace(e).bend <= SPACE.most;
export const BOX_ANGLES = [90, 45];
const ONE_WAY_ANGLE = 45;
export const boxAngle = (e, k) => (e.oneway ? ONE_WAY_ANGLE : BOX_ANGLES[k % BOX_ANGLES.length]);
const PRACTICE = { places: 6, apart: 250 };
const STRAIGHT = 0.05;
const TABLES = {};

export const bayDepth = (bay) => bay?.depth ?? LAY_BY_DEPTH;

export function useBayTable(table) {
  if (table?.id && Array.isArray(table.rows)) TABLES[table.id] = table.rows;
}

export async function loadBays(graphUrl) {
  const url = graphUrl.replace(/graph\.json$/, 'bays.json');
  const response = await fetch(url).catch(() => null);
  if (response?.ok) useBayTable(await response.json().catch(() => null));
}

const pitchOf = (angle) => BOX.wide / Math.sin(angle);
const lean = (angle) => BOX.depth / 2 / Math.tan(angle);
export const rowHalf = (degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return (BOX.boxes / 2) * pitchOf(angle) + lean(angle) + BOX.end;
};

export function boxBay(s, side, degrees) {
  const half = rowHalf(degrees);
  return { s0: s - half, s1: s + half, side, depth: BOX.depth, angle: (degrees * Math.PI) / 180, boxes: BOX.boxes };
}

export function rowFrame(e) {
  const { side, s0, s1 } = e.bay;
  const p = e.poly.at((s0 + s1) / 2);
  const tx = p.dx * side;
  const tz = p.dz * side;
  return { x: p.x - tz * e.hw, z: p.z + tx * e.hw, tx, tz, h: Math.atan2(tz, tx) };
}

export function rowPoint(F, along, right) {
  return { x: F.x + F.tx * along - F.tz * right, z: F.z + F.tz * along + F.tx * right };
}

export const squareBay = (bay) => Math.sin(bay.angle) > 0.95;
export const boxAlong = (bay, k, right = 0) =>
  (k - BOX.free) * pitchOf(bay.angle) - lean(bay.angle) + right / Math.tan(bay.angle);

export function boxPose(e, x, z, h) {
  const F = rowFrame(e);
  const { angle } = e.bay;
  const dx = x - F.x;
  const dz = z - F.z;
  const along = dx * F.tx + dz * F.tz;
  const right = dz * F.tx - dx * F.tz;
  const a = along - boxAlong(e.bay, BOX.free);
  const turned = h - F.h - angle;
  return {
    along,
    right,
    deep: a * Math.cos(angle) + right * Math.sin(angle),
    across: right * Math.cos(angle) - a * Math.sin(angle),
    turned: Math.atan2(Math.sin(turned), Math.cos(turned)),
  };
}

export function boxStreet(e) {
  return (
    (e.kind === 'zone' || e.kind === 'town') &&
    !!e.sw &&
    !(e.dbl || e.narrow || e.vb || e.dead || e.private || e.cut || e.noAI || e.lot || e.levels) &&
    !(e.bus || e.school || e.bikeStreet || e.bike || e.cs || e.median || e.zebraNear || e.res) &&
    !(e.tl?.[0] || e.tl?.[1] || e.nl?.some((n) => n > 1)) &&
    e.zebra == null &&
    e.rail == null
  );
}

const straightRow = (e, s, half) => Math.abs(e.poly.turn(s - half, s)) + Math.abs(e.poly.turn(s, s + half)) < STRAIGHT;

function clearOfRoads(M, e, s, side, half) {
  const { segs, hwMax } = mapGrids(M);
  for (let u = -half; u <= half; u += half / 4) {
    const q = e.poly.at(s + u);
    const o = side * (e.hw + BOX.depth);
    const x = q.x - q.dz * o;
    const z = q.z + q.dx * o;
    for (const i of gridNear(segs, x, z, hwMax + BOX.depth)) {
      const other = segs.items[i].e;
      if (other !== e && other.poly.project(x, z).dist < other.hw + BOX.depth / 2) return false;
    }
  }
  return true;
}

export function roomForBoxes(M, e, s, side, degrees) {
  if (e.oneway && (side < 0 || degrees !== ONE_WAY_ANGLE)) return false;
  const half = rowHalf(degrees);
  const from = side > 0 ? s - e.trimA : e.len - e.trimB - s;
  const left = e.len - e.trimA - e.trimB - from;
  return from >= BOX.before && left >= BOX.after && straightRow(e, s, half + 2) && clearOfRoads(M, e, s, side, half);
}

export function boxSpots(e) {
  const spots = [];
  for (const side of e.oneway ? [1] : [1, -1]) {
    const [first, last] =
      side > 0
        ? [e.trimA + BOX.before, e.len - e.trimB - BOX.after]
        : [e.trimA + BOX.after, e.len - e.trimB - BOX.before];
    for (let s = first; s <= last; s += 6) spots.push({ s, side });
  }
  return spots;
}

export function onePerCell(places) {
  const seen = new Set();
  return places.filter(({ x, z }) => {
    const key = Math.floor(x / BOX.cell) + ',' + Math.floor(z / BOX.cell);
    return !seen.has(key) && !!seen.add(key);
  });
}

export function rowMiddle(e, s, side) {
  const q = e.poly.at(s);
  const o = side * (e.hw + BOX.depth / 2);
  return { x: q.x - q.dz * o, z: q.z + q.dx * o };
}

function mappedPlaces(M, rows) {
  const grid = makeGrid();
  for (const [x, z, angle] of rows) gridAdd(grid, { x, z, angle, best: null }, x, z);
  for (const e of M.edgeList) {
    if (!boxStreet(e)) continue;
    const middle = e.poly.at(e.len / 2);
    for (const i of gridNear(grid, middle.x, middle.z, e.len / 2 + 12)) {
      const row = grid.items[i];
      const at = e.poly.project(row.x, row.z);
      if (at.dist > e.hw + BOX.depth || at.dist >= (row.best?.dist ?? Infinity)) continue;
      row.best = { e, s: at.s, side: at.d >= 0 ? 1 : -1, dist: at.dist };
    }
  }
  return grid.items
    .filter(({ best }) => best)
    .map(({ x, z, angle, best: { e, s, side } }) => ({ e, s, side, angle, x, z }));
}

function rulePlaces(M) {
  const found = [];
  for (const e of M.edgeList) {
    if (!boxStreet(e)) continue;
    const spots = boxSpots(e);
    const spot = spots[Math.floor(spots.length / 4)];
    if (spot) found.push({ e, ...spot, ...rowMiddle(e, spot.s, spot.side) });
  }
  return onePerCell(found).map((place, k) => ({ ...place, angle: boxAngle(place.e, k) }));
}

const sameRow = (bay, other) =>
  !!bay.boxes && bay.side === other.side && bay.angle === other.angle && Math.abs(bay.s0 - other.s0) < 0.01;

export function boxPlaces(M) {
  const rows = TABLES[M.info.town];
  const mapped = rows ? mappedPlaces(M, rows) : [];
  return (mapped.length ? mapped : rulePlaces(M)).filter(
    ({ e, s, side, angle }) => (!e.bay || sameRow(e.bay, boxBay(s, side, angle))) && roomForBoxes(M, e, s, side, angle),
  );
}

export function placeBoxes({ e, s, side, angle }) {
  e.bay = boxBay(s, side, angle);
}

export function placePracticeBoxes(M, places, { tasks, route, home }) {
  const kept = [];
  const near = places
    .filter(({ e }) => !tasks.has(e.id))
    .sort((a, b) => hyp(a.x - home.x, a.z - home.z) - hyp(b.x - home.x, b.z - home.z));
  const besideRoute = near.filter(({ e }) => !route.has(e.id));
  const onRoute = near.filter(({ e }) => route.has(e.id));
  for (const degrees of BOX_ANGLES) {
    const same = () => kept.filter((q) => q.angle === degrees).length;
    const add = (candidates, most) => {
      for (const place of candidates) {
        if (same() >= most) break;
        if (place.angle !== degrees || kept.some((q) => hyp(q.x - place.x, q.z - place.z) < PRACTICE.apart)) continue;
        kept.push(place);
        placeBoxes(place);
      }
    };
    add(besideRoute, PRACTICE.places / BOX_ANGLES.length);
    if (!same()) add(onRoute, 1);
  }
  return kept;
}
