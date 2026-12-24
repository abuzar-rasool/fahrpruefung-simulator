import { corners, facing } from './lod2mesh.js';
import { KIND, houseCode, isChurch, isPalace } from './house-age.js';

const HOMES = new Set(['r', 'o', 'c', 'a']);
const SMALL = 46;
const LARGE = 440;
const LOW = 3.6;
const REACH = 30;
const SEARCH = 60;
const PLACE = 60;

export const topOf = (walls) => {
  let top = 0;
  for (const wall of walls) {
    let low = Infinity;
    for (let i = 1; i < wall.length; i += 3) if (wall[i] > 0) low = Math.min(low, wall[i]);
    if (low < Infinity) top = Math.max(top, low / 10);
  }
  return top;
};

export const isHome = ([use, [, , hl, hw], walls]) =>
  HOMES.has(use) &&
  4 * hl * hw >= SMALL &&
  (use === 'r' || 4 * hl * hw <= LARGE) &&
  Math.min(hl, hw) >= 1.7 &&
  topOf(walls) >= LOW;

export function segmentsOf(lines) {
  const grid = new Map();
  for (const line of lines) {
    for (let i = 2; i + 1 < line.length; i += 2) {
      const seg = line.slice(i - 2, i + 2);
      const [x0, x1] = [Math.min(seg[0], seg[2]), Math.max(seg[0], seg[2])];
      const [z0, z1] = [Math.min(seg[1], seg[3]), Math.max(seg[1], seg[3])];
      for (let p = Math.floor((x0 - REACH) / SEARCH); p <= (x1 + REACH) / SEARCH; p++)
        for (let q = Math.floor((z0 - REACH) / SEARCH); q <= (z1 + REACH) / SEARCH; q++) {
          const key = p + ',' + q;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(seg);
        }
    }
  }
  return (x, z) => grid.get(Math.floor(x / SEARCH) + ',' + Math.floor(z / SEARCH)) || [];
}

export function streetWall([, [x, z], walls], near) {
  let best = null;
  walls.forEach((ring, i) => {
    const p = corners(ring);
    const n = facing(p);
    if (Math.hypot(n.x, n.z) < 0.9) return;
    const foot = p.filter((q) => q[1] < 0);
    if (foot.length !== 2) return;
    const [mx, mz] = [x + (foot[0][0] + foot[1][0]) / 20, z + (foot[0][2] + foot[1][2]) / 20];
    const length = Math.hypot(foot[0][0] - foot[1][0], foot[0][2] - foot[1][2]) / 10;
    if (length < 4) return;
    for (const [ax, az, bx, bz] of near(mx, mz)) {
      const t = ((mx - ax) * (bx - ax) + (mz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1);
      const k = Math.max(0, Math.min(1, t));
      const [qx, qz] = [ax + (bx - ax) * k - mx, az + (bz - az) * k - mz];
      const gap = Math.hypot(qx, qz);
      if (gap > REACH || qx * n.x + qz * n.z < 0.8 * gap) continue;
      const score = gap - length * 0.3;
      if (!best || score < best.score) best = { score, wall: i + 1 };
    }
  });
  return best?.wall || 0;
}

function inRing(x, z, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

export function placesIn(places) {
  const cells = new Map();
  for (const place of places) {
    const [xs, zs] = [0, 1].map((k) => place.ring.map((p) => Math.floor(p[k] / PLACE)));
    for (let i = Math.min(...xs); i <= Math.max(...xs); i++)
      for (let j = Math.min(...zs); j <= Math.max(...zs); j++) {
        const key = i + ',' + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(place);
      }
  }
  return (x, z) =>
    cells.get(Math.floor(x / PLACE) + ',' + Math.floor(z / PLACE))?.find(({ ring }) => inRing(x, z, ring));
}

const roofMiddles = ([, [x, z], , roofs]) =>
  roofs.map((ring) => {
    const n = ring.length / 3;
    let [sx, sz] = [0, 0];
    for (let i = 0; i < ring.length; i += 3) {
      sx += ring[i];
      sz += ring[i + 2];
    }
    return [x + sx / n / 10, z + sz / n / 10];
  });

export function placeOf(rec, near) {
  const count = new Map();
  const spots = [rec[1], ...roofMiddles(rec)];
  for (const [x, z] of spots) {
    const place = near(x, z);
    if (place) count.set(place, (count.get(place) || 0) + 1);
  }
  const [best] = [...count].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= spots.length / 2 ? best[0] : null;
}

export const isLarge = ([use, [, , hl, hw], walls]) =>
  use !== 's' && 4 * hl * hw >= SMALL && Math.min(hl, hw) >= 1.7 && topOf(walls) >= LOW;

const suits = (rec, kind) =>
  isChurch(kind) ||
  (isPalace(kind) && isLarge(rec)) ||
  (kind === KIND.old && (isHome(rec) || (rec[0] !== 'i' && isLarge(rec))));

export function joinPlaces(parts, placeAt, near) {
  for (const rec of parts) {
    const mapped = placeOf(rec, placeAt)?.kind;
    const kind = mapped && suits(rec, mapped) ? mapped : rec[4];
    if (kind) rec[4] = houseCode(kind, isChurch(kind) ? 0 : streetWall(rec, near));
  }
}

export const packPlace = ({ kind, ring }) => [kind, ...ring.flat().map((v) => Math.round(v * 10) / 10)];

export const openPlaces = (rows) =>
  placesIn(
    rows.map(([kind, ...line]) => ({
      kind,
      ring: Array.from({ length: line.length / 2 }, (_, i) => line.slice(2 * i, 2 * i + 2)),
    })),
  );
