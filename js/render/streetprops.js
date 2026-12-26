import { featureRng } from '../core/world-format.js';
import { clamp, mulberry32 } from '../core/util.js';
import { bayDepth } from '../core/bays.js';
import { heightAt } from '../core/levels.js';
import { RB, cityFacts, groupOf, leftArrow } from '../core/map.js';
import { barrierAt, motorwaysOf } from '../core/motorway.js';
import { TRAM, nearTrack, tramways } from '../core/tramways.js';
import { CW } from '../core/carriageway.js';
import { closureSigns } from '../core/closures.js';
import { isLit } from '../core/town-limits.js';
import { groundHeight, profileLine, roadProfiles } from './road-height.js';
import { roadIndex } from './carriageways.js';
import { POST, canShare, joinPost, sharePosts } from './sign-posts.js';

export const CLEAR = 0.6;
const TRAM_CLEAR = TRAM.wid / 2 + 0.3;
export const GROUP_LAMPS = ['A', 'C', 'D', 'E', 'F'];
export const INFO =
  /^(sn:|hs:|parkhaus|kinder|wild|bumps|slip|park$|rw24|halt|works|railwarn|signals|danger|peds|bikewarn|walk|narrowR|dir|abd|exit|bake|zebra)/;
export const MUST = /^(stop|yield|noentry|must\w*|l\d+|z30|z30end|vb|vbend)$/;
export const PIC_ONLY = /^(parkhaus|wild|bumps|slip|signals|danger|peds|bikewarn|walk|narrowR)$/;

const signBig = (type) => /^(ort|exit|ab|z30|vb|fstr|dir)/.test(type);
const signPlate = (type) => /^(zz|ow_|uml|sn:|hs:)/.test(type);
export function plateRatio(type) {
  return /^zz1002:/.test(type) ? 0.75 : 0.48;
}

export const stopPlate = ({ name, lines = [] }) =>
  'hs:' + name + (lines.length ? '|' + lines.slice(0, 5).join(' · ') : '');

const STREETS = [
  'Lindenstraße',
  'Bahnhofstraße',
  'Schulstraße',
  'Gartenstraße',
  'Kirchweg',
  'Bergstraße',
  'Ahornweg',
  'Mühlenweg',
  'Rosenstraße',
  'Feldstraße',
  'Am Markt',
  'Goethestraße',
  'Schillerstraße',
  'Birkenweg',
  'Wiesenweg',
  'Talstraße',
  'Waldstraße',
  'Ringstraße',
  'Kastanienallee',
  'Eichendorffstraße',
  'Mozartstraße',
  'Am Sportplatz',
  'Lessingstraße',
  'Uhlandstraße',
  'Brunnenstraße',
  'Sonnenweg',
  'Blumenstraße',
  'Friedhofstraße',
  'Hirtenweg',
  'Am Anger',
];
const streetName = (e, seed) => {
  if (e.street) return e.street;
  if (e.kind === 'main') return 'Hauptstraße';
  let h = seed | 0;
  for (const ch of e.id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return STREETS[Math.abs(h) % STREETS.length];
};

const TOWN_SIGN_ROOM = 20;
const TOWN_SIGN = { size: 0.95, height: 1.9, extra: 0.4 };
const townSignFits = (e) => !e.town && e.kind !== 'ramp' && e.len >= TOWN_SIGN_ROOM;

const AT_LIGHT = 3.4;
const LOOKS = [12, 20, 30, 40];
const LIGHT_LOOKS = [2, 12, 20, 30, 40];
const SIGN_VIEW = LOOKS.at(-1) + 0.2;
const HEAD = { width: 0.36, half: 0.48 };
const GROUP_GAP = 2.5;
const REAL_GAP = 0.6;
const SEARCH_STEP = 1.3;
const SEARCH_REACH = 26;
const PAIR_REACH = 6;
const CONFLICT_COST = 16;
const CROWD_COST = 4;
const RANKS = [
  /^(yield|stop)$/,
  /^(prio|vorfahrt)$/,
  /^(noentry|must|no(veh|kfz))/,
  /^(l\d|z30|vb|fstr|ort|gv|andreas)/,
  /^zebra/,
  /^(no|park|sn:|halt)/,
];
const rankOf = (type, real) => (real ? -10 : 0) + (RANKS.findIndex((r) => r.test(type)) + 1 || 5.5);

export function streetProps(M, { has = (type) => !PIC_ONLY.test(type), lampProps = false } = {}) {
  const profiles = roadProfiles(M);
  let signs = [];
  let poles = [];
  const posts = [];
  const lights = [];
  let plates = [];
  const stats = { moved: 0, blocked: 0, slid: 0, dropped: 0, forced: 0, stuck: 0, lampsOff: 0 };
  const lost = new Map();
  const roads = roadIndex(M);
  const tracks = tramways(M, cityFacts());
  const motorways = motorwaysOf(M.edgeList).map((e) => ({ e, boxes: e.poly.boxes(), profile: profiles?.get(e) }));
  const nearBarrier = (at) => {
    for (const { e, boxes, profile } of motorways) {
      if (at.x < e.bb[0] - 4 || at.x > e.bb[1] + 4 || at.z < e.bb[2] - 4 || at.z > e.bb[3] + 4) continue;
      const pr = e.poly.project(at.x, at.z, boxes, e.hw + 4);
      if (pr.s <= 0 || pr.s >= e.len || pr.d > -e.hw) continue;
      const y = profile ? heightAt(profile, pr.s) : 0;
      if (Math.abs((at.y || 0) - y) > 1.8) continue;
      const b = barrierAt(e, pr.s);
      if (b.stands && Math.abs(pr.d + e.hw + b.room) < 0.5) return true;
    }
    return false;
  };
  const clear = (at) =>
    roads.gap(at.x, at.z, at.y || 0).gap >= CLEAR && !nearTrack(tracks, at.x, at.z, TRAM_CLEAR) && !nearBarrier(at);
  const real = { drawn: 0, hidden: 0 };
  const plateGrid = new Map();
  let tag = {};
  const PLATE_CELL = 40;
  const plateCell = (x, z) => Math.floor(x / PLATE_CELL) + ',' + Math.floor(z / PLATE_CELL);
  const cellsNear = (x, z) => {
    const out = [];
    const i = Math.floor(x / PLATE_CELL);
    const j = Math.floor(z / PLATE_CELL);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const cell = plateGrid.get(i + di + ',' + (j + dj));
        if (cell) out.push(cell);
      }
    return out;
  };
  function addSign(type, x, z, h, size, height, noPole, base, eyes, left = false) {
    if (!has(type)) return 0;
    const baseY = base ?? groundHeight(M, profiles, x, z);
    const w = size * (signBig(type) ? 1.5 : 1);
    const hh = signPlate(type) ? (w * plateRatio(type)) / 2 : w / 2;
    const tx = Math.cos(h);
    const tz = Math.sin(h);
    const sign = { type, x, z, h, w, hh, height, baseY, pole: !noPole };
    signs.push(sign);
    if (!noPole) {
      const pole = { x: x + tx * 0.05, z: z + tz * 0.05, y: baseY, h: height, kind: 'sign', type, ...tag };
      poles.push(pole);
      posts.push({ pole, signs: [] });
    }
    posts.at(-1)?.signs.push(sign);
    const plate = { type, x, z, h, lo: height - hh, hi: height + hh, w, baseY, left, eyes, post: posts.at(-1) };
    plates.push(plate);
    keepInView(plate);
    return hh * 2;
  }
  function sightBox(plate) {
    plate.eyes = eyesOf(plate);
    let [x0, x1, z0, z1] = [plate.x, plate.x, plate.z, plate.z];
    for (const [ex, ez] of plate.eyes) {
      x0 = Math.min(x0, ex);
      x1 = Math.max(x1, ex);
      z0 = Math.min(z0, ez);
      z1 = Math.max(z1, ez);
    }
    plate.box = [x0 - 1, x1 + 1, z0 - 1, z1 + 1];
    return plate;
  }
  function keepInView(plate) {
    sightBox(plate);
    const key = plateCell(plate.x, plate.z);
    const cell = plateGrid.get(key);
    if (cell) cell.push(plate);
    else plateGrid.set(key, [plate]);
  }
  function laneEyes(lane, s, dists = LOOKS) {
    if (!lane) return null;
    const out = [];
    for (const d of dists) {
      if (s - d < 0) continue;
      const p = lane.at(s - d);
      out.push([p.x, p.z]);
    }
    return out;
  }
  function eyesOf(A) {
    if (A.eyes) return A.eyes;
    const dx = Math.cos(A.h);
    const dz = Math.sin(A.h);
    const sd = A.left ? 1 : -1;
    return LOOKS.map((d) => [A.x - dx * d - dz * 2.6 * sd, A.z - dz * d + dx * 2.6 * sd]);
  }
  function signView(A, B) {
    const box = A.box;
    if (box && (B.x < box[0] || B.x > box[1] || B.z < box[2] || B.z > box[3])) return true;
    if (Math.abs((A.baseY || 0) - (B.baseY || 0)) > 1.5) return true;
    const apart = Math.hypot(A.x - B.x, A.z - B.z);
    if (apart < POST.apart) return canShare(A, B);
    if (apart > SIGN_VIEW + B.w / 2) return true;
    const ay = (A.lo + A.hi) / 2;
    const bx = (-Math.sin(B.h) * (B.w + 0.1)) / 2;
    const bz = (Math.cos(B.h) * (B.w + 0.1)) / 2;
    const wx = 2 * bx;
    const wz = 2 * bz;
    for (const [ex, ez] of eyesOf(A)) {
      const vx = A.x - ex;
      const vz = A.z - ez;
      const den = vx * wz - vz * wx;
      if (Math.abs(den) < 1e-9) continue;
      const qx = B.x - bx - ex;
      const qz = B.z - bz - ez;
      const t = (qx * wz - qz * wx) / den;
      const u = (qx * vz - qz * vx) / den;
      if (t > 0.02 && t < 0.985 && u >= 0 && u <= 1) {
        const y = 1.25 + t * (ay - 1.25);
        if (y > B.lo - 0.05 && y < B.hi + 0.05) return false;
      }
    }
    return true;
  }
  function lampPosters(e) {
    const out = poles
      .filter((p) => p.lamp != null)
      .map((p) => ({ type: 'poster', x: p.x, z: p.z, h: p.lamp - Math.PI / 2, lo: 1.7, hi: 2.7, w: 0.8 }));
    if (e.town && e.kind !== 'main' && e.kind !== 'zone')
      for (let s = e.trimA + 16, k = 0; s < e.len - e.trimB - 10; s += 34, k++) {
        const p = e.poly.at(s);
        const o = (e.hw + 0.7) * (k % 2 ? 1 : -1);
        out.push({
          type: 'poster',
          x: p.x - p.dz * o,
          z: p.z + p.dx * o,
          h: Math.atan2(-p.dz, -p.dx),
          lo: 1.7,
          hi: 2.7,
          w: 0.8,
        });
      }
    return out;
  }
  const queue = [];
  function buildParts(e, type, size, height) {
    const list = Array.isArray(type) ? type : [type];
    const sz = Array.isArray(type) ? size || 0.72 : size || 0.8;
    const y0 = Array.isArray(type) ? height || (e.sw ? 2.0 : 1.5) : height || 2.3;
    const parts = [];
    let y = y0;
    for (let k = list.length - 1; k >= 0; k--) {
      const t = list[k];
      const w = sz * (signBig(t) ? 1.5 : 1);
      const hgt = signPlate(t) ? w * plateRatio(t) : w;
      parts.unshift({ type: t, sz, height: Array.isArray(type) ? y + hgt / 2 : y0, w, hh: hgt / 2 });
      y += hgt + 0.03;
    }
    return parts;
  }
  function edgeSign(e, idx, dist, fromEnd, type, { size = 0, height = 0, extra = 0, left = false, back = '' } = {}) {
    const list = Array.isArray(type) ? type : [type];
    if (!list.every(has)) return;
    const parts = buildParts(e, type, size, height);
    const L = e.core.len;
    const dd = clamp(dist, Math.min(0.5, L / 2), Math.max(L / 2, L - 1.5));
    const sl = fromEnd ? L - dd : dd;
    const s = e.trimA + (idx === 0 ? sl : L - sl);
    const kerb = (idx === 0 ? 1 : -1) * (left ? -1 : 1);
    const face = idx === 0 ? 0 : Math.PI;
    const items = parts.map((q) => ({ ...q, h: face, idx, left }));
    if (back && has(back)) items.push({ ...parts[0], type: back, h: face + Math.PI, idx: 1 - idx, left: !left });
    queue.push({
      e,
      idx,
      dist,
      fromEnd,
      s,
      kerb,
      extra,
      left,
      list,
      items,
      tag: { ...tag, edge: e.id },
      real: !!tag.real,
      rank: rankOf(list[0], tag.real),
    });
  }
  function groupStretch() {
    const waits = new Map();
    for (const q of queue)
      if (/^(yield|stop)$/.test(q.list[0])) {
        const k = `${q.e.id}|${q.idx}`;
        (waits.get(k) || waits.set(k, []).get(k)).push(q.s);
      }
    const active = queue.filter((q) => {
      if (q.real || q.fromEnd || q.list[0] !== 'prio') return true;
      return !(waits.get(`${q.e.id}|${q.idx}`) || []).some((s) => Math.abs(s - q.s) < 15);
    });
    const byKerb = new Map();
    const groups = [];
    for (const spec of [...active].sort((a, b) => a.rank - b.rank)) {
      const key = `${spec.e.id}|${spec.kerb}|${spec.extra}`;
      const bucket = byKerb.get(key) || [];
      let merged = false;
      for (const g of bucket) {
        if (Math.abs(spec.s - g.anchor.s) > (spec.real ? REAL_GAP : GROUP_GAP)) continue;
        const joined = joinPost(g.parts, spec.items);
        if (!joined) continue;
        g.specs.push(spec);
        g.parts = joined.groups;
        g.stacked = joined.signs;
        merged = true;
        break;
      }
      if (!merged) {
        const g = { anchor: spec, specs: [spec], parts: [spec.items], stacked: spec.items };
        groups.push(g);
        bucket.push(g);
        byKerb.set(key, bucket);
      }
    }
    return groups;
  }
  function placeGroup(group) {
    const { anchor, specs } = group;
    const { e, idx, dist, fromEnd, extra, left } = anchor;
    const allTypes = specs.flatMap((q) => q.list);
    const posters = allTypes.some((t) => /^zz1002:/.test(t)) ? lampPosters(e) : [];
    const edge = M.edges[e.id];
    const profile = profiles?.get(edge);
    const L = e.core.len;
    const minD = Math.min(0.5, L / 2);
    const maxD = Math.max(L / 2, L - 1.5);
    const spot = (d, more, flip = false) => {
      const dd = clamp(d, minD, maxD);
      const sl = fromEnd ? L - dd : dd;
      const s = e.trimA + (idx === 0 ? sl : L - sl);
      const p = e.poly.at(s);
      const sg = idx === 0 ? 1 : -1;
      const tx = p.dx * sg;
      const tz = p.dz * sg;
      const off = (e.hw + (e.sw ? 0.8 : 1.3) + extra + more) * (left !== flip ? -1 : 1);
      const x = p.x - tz * off;
      const z = p.z + tx * off;
      return { x, z, h: Math.atan2(tz, tx), flip, y: profile ? heightAt(profile, s) : 0, s0: idx === 0 ? sl : L - sl };
    };
    const buildMine = (at) => {
      const px = at.x + Math.cos(at.h) * POST.behind;
      const pz = at.z + Math.sin(at.h) * POST.behind;
      const f0 = idx === 0 ? 0 : Math.PI;
      const eyeCache = [undefined, undefined];
      const getEyes = (sIdx) => {
        if (eyeCache[sIdx] === undefined) {
          const lane = edge.lane?.[sIdx];
          const along = sIdx === 0 ? at.s0 : L - at.s0;
          eyeCache[sIdx] = lane && L > 0 ? laneEyes(lane, (along / L) * lane.len) : null;
        }
        return eyeCache[sIdx];
      };
      return group.stacked.map((item) => {
        const s = item.sign || item;
        const hh = at.h + (s.h - f0);
        return sightBox({
          type: s.type,
          sz: s.sz,
          x: px - Math.cos(hh) * POST.behind,
          z: pz - Math.sin(hh) * POST.behind,
          h: hh,
          height: item.height,
          lo: item.height - s.hh,
          hi: item.height + s.hh,
          w: s.w,
          hh: s.hh,
          baseY: at.y,
          left: at.flip ? !s.left : s.left,
          eyes: getEyes(s.idx),
        });
      });
    };
    const crowdOf = (q, cells) => {
      let n = 0;
      for (const cell of cells)
        for (const B of cell) {
          if (B.type === 'signal' || Math.abs((B.baseY || 0) - q.y) > 1.5) continue;
          if (Math.abs(B.x - q.x) >= GROUP_GAP || Math.abs(B.z - q.z) >= GROUP_GAP) continue;
          const g = Math.hypot(B.x - q.x, B.z - q.z);
          if (g > POST.apart && g < GROUP_GAP) n++;
        }
      return CROWD_COST * n;
    };
    const conflicts = (at, mine, cells, limit = Infinity) => {
      let hidden = 0;
      for (const B of posters)
        if ((Math.hypot(B.x - at.x, B.z - at.z) < 1.5 || mine.some((A) => !signView(A, B))) && ++hidden >= limit)
          return hidden;
      const fitCache = new Map();
      const canMerge = (post) => {
        if (!post) return false;
        if (!fitCache.has(post)) fitCache.set(post, !!joinPost([post.signs], mine));
        return fitCache.get(post);
      };
      for (const cell of cells)
        for (const B of cell) {
          if (
            Math.abs((B.baseY || 0) - at.y) <= POST.level &&
            Math.abs(B.x - at.x) < POST.apart &&
            Math.abs(B.z - at.z) < POST.apart &&
            Math.hypot(B.x - at.x, B.z - at.z) < POST.apart
          ) {
            if (!canMerge(B.post) && ++hidden >= limit) return hidden;
            continue;
          }
          if (mine.some((A) => !signView(A, B) || !signView(B, A)) && ++hidden >= limit) return hidden;
        }
      return hidden;
    };
    const first = spot(dist, 0);
    let best = Infinity;
    let bestHidden = 0;
    let bestShift = 0;
    let at = null;
    let bestMine = null;
    if (clear(first)) {
      const cells = cellsNear(first.x, first.z);
      const crowd = crowdOf(first, cells);
      bestMine = buildMine(first);
      bestHidden = conflicts(first, bestMine, cells);
      best = CONFLICT_COST * bestHidden + crowd;
      at = first;
    }
    if (best > 0) {
      const reach = !e.oneway && left ? PAIR_REACH : SEARCH_REACH;
      const distWeight = anchor.real ? 4 : 1;
      const spots = [];
      const tried = new Set([clamp(dist, minD, maxD)]);
      for (let k = 0; k * SEARCH_STEP <= reach && k * SEARCH_STEP * distWeight < best; k++)
        for (const way of k ? [1, -1] : [1]) {
          const raw = dist + way * k * SEARCH_STEP;
          if (raw < 0 && k) continue;
          const d = clamp(raw, minD, maxD);
          if (k && tried.has(d)) continue;
          tried.add(d);
          const dCost = k * SEARCH_STEP * distWeight;
          for (const more of [0, 0.5, 1, 1.5, 2, 2.5])
            if ((k || more) && dCost + more * 6 < best) spots.push([dCost + more * 6, d, more, false]);
          if (e.oneway && dCost + 30 < best) spots.push([dCost + 30, d, 0, true]);
        }
      spots.sort((a, b) => a[0] - b[0]);
      for (const [cost, d, more, flip] of spots) {
        if (cost >= best) break;
        const q = spot(d, more, flip);
        if (!clear(q)) continue;
        const cells = cellsNear(q.x, q.z);
        const crowd = crowdOf(q, cells);
        if (cost + crowd >= best) continue;
        const limit = best === Infinity ? Infinity : Math.ceil((best - cost - crowd) / CONFLICT_COST);
        const mine = buildMine(q);
        const hidden = conflicts(q, mine, cells, limit);
        const total = cost + CONFLICT_COST * hidden + crowd;
        if (total < best) {
          best = total;
          bestHidden = hidden;
          bestShift = cost;
          at = q;
          bestMine = mine;
        }
      }
    }
    if (at) {
      if (bestHidden) stats.blocked++;
      else if (bestShift) stats.moved++;
    } else if (allTypes.some((t) => MUST.test(t))) {
      at = nearestClear(
        spot(dist, 0),
        e,
        0,
        12,
        allTypes.some((t) => /^(stop|yield|must|noentry)/.test(t)),
      );
      if (at) {
        at.s0 = clamp(e.poly.project(at.x, at.z).s - e.trimA, 0, L);
        stats.forced++;
      }
    }
    if (!at) {
      stats.dropped += specs.length;
      for (const q of specs) if (!INFO.test(q.list[0])) lost.set(`${e.id}|${q.idx}|${q.list[0]}`, q.list[0]);
      return;
    }
    for (const q of specs) lost.delete(`${e.id}|${q.idx}|${q.list[0]}`);
    const was = tag;
    const mine = bestMine || buildMine(at);
    tag = anchor.tag;
    mine.forEach((s, k) => {
      addSign(s.type, s.x, s.z, s.h, s.sz, s.height, k > 0, at.y, s.eyes, s.left);
    });
    const pole = posts.at(-1)?.pole;
    if (pole) {
      pole.h = Math.max(pole.h, ...mine.map((s) => s.height));
      if (specs.length > 1) pole.shared = specs.slice(1).map((q) => ({ ...q.tag, type: q.list[0] }));
    }
    tag = was;
  }
  function flush() {
    for (const g of groupStretch()) placeGroup(g);
  }
  function nearestClear(at, e, side, reach = 6, pastEnds = false) {
    const profile = profiles?.get(e);
    for (let r = 0.5; r <= reach; r += 0.5)
      for (let k = 0; k < 24; k++) {
        const q = { ...at, x: at.x + r * Math.cos((k * Math.PI) / 12), z: at.z + r * Math.sin((k * Math.PI) / 12) };
        const pr = e.poly.project(q.x, q.z);
        if ((side && pr.d * side <= e.hw) || (!pastEnds && (pr.s < e.trimA || pr.s > e.len - e.trimB))) continue;
        q.y = profile ? heightAt(profile, pr.s) : 0;
        if (clear(q)) return q;
      }
    return null;
  }
  function owSpot(e, a, f) {
    const profile = profiles?.get(e);
    const sg = a.end === 0 ? 1 : -1;
    let first = null;
    for (let k = 0; k < 9; k++) {
      const s = a.end === 0 ? e.trimA + 1.2 + k * 1.5 : e.len - e.trimB - 1.2 - k * 1.5;
      if (s < e.trimA || s > e.len - e.trimB) break;
      const p = e.poly.at(s);
      const rx = -p.dz * sg;
      const rz = p.dx * sg;
      const side = rx * f.x + rz * f.z > 0 ? 1 : -1;
      const q = { x: p.x + rx * side * (e.hw + 0.9), z: p.z + rz * side * (e.hw + 0.9) };
      q.y = profile ? heightAt(profile, s) : 0;
      first = first || { q, side: sg * side };
      if (clear(q)) {
        if (k) stats.slid++;
        return q;
      }
    }
    const q = first && nearestClear(first.q, e, first.side);
    if (q) stats.forced++;
    else stats.dropped++;
    return q;
  }
  function besideRoad({ x, z, h }) {
    const y = groundHeight(M, profiles, x, z);
    const free = (p) => clear({ x: p.x + Math.cos(h) * 0.05, z: p.z + Math.sin(h) * 0.05, y });
    if (free({ x, z })) return { x, z };
    for (let away = 0.1; away <= 1.5; away += 0.1)
      for (let k = 0; k < 16; k++) {
        const turn = (k * Math.PI) / 8;
        const p = { x: x + Math.cos(turn) * away, z: z + Math.sin(turn) * away };
        if (free(p)) return p;
      }
    return null;
  }
  function besideOwnRoad(q) {
    const e = M.edges[q.edge];
    const side = Math.sign(e.poly.project(q.x, q.z).d);
    return nearestClear(q, e, side) || nearestClear(q, e, 0, 12) || q;
  }
  function placeSigns() {
    for (const q of closureSigns(M)) {
      tag = { node: q.node, edge: q.edge };
      if (/^(must|works$)/.test(q.type) && M.nodes[q.node]?.armOf?.[q.edge]) {
        const e = M.edges[q.edge];
        const { inIdx } = M.nodes[q.node].armOf[q.edge];
        const { d } = e.poly.project(q.x, q.z);
        edgeSign(e, inIdx, q.type === 'works' ? 40 : 9, true, q.type, {
          size: q.size,
          height: q.height,
          left: d * (inIdx ? -1 : 1) < 0,
        });
        continue;
      }
      const at = besideRoad(q) || besideOwnRoad(q);
      addSign(q.type, at.x, at.z, q.h, q.size, q.height, q.noPole);
    }
    const random = mulberry32(M.seed * 13 + 5);
    const slots = {};
    const slot = (e, idx, fromEnd) => {
      const k = e.id + idx + fromEnd;
      const v = slots[k] == null ? (fromEnd ? 10 : 5) : slots[k];
      slots[k] = v + 7;
      return Math.min(v, e.core.len * 0.45);
    };
    const city = M.info.city;
    const zl = (e) => (e.zone30 !== undefined ? e.zone30 : e.zone) || e.vb;
    const live = (o) => !o.e.lot && !o.e.dead;
    const realOn = (e) =>
      (e.msigns || []).map((m) => {
        const flip = m.fa !== e.a;
        return { ...m, s: (flip ? 1 - m.at : m.at) * e.len, dir: flip ? -m.dir : m.dir, src: m };
      });
    const realOw = new Set();
    const bothWays = new Set();
    for (const e of M.edgeList)
      for (const m of realOn(e)) {
        if (!m.draw || !/^ow_/.test(m.code)) continue;
        const n = m.node && M.nodes[m.node];
        const o = n && n.armOf && n.armOf[m.arm];
        const into =
          o &&
          o.canIn &&
          n.arms.find((a) => {
            if (a === o || !a.e.oneway || !a.canOut) return false;
            const cr = -o.d.x * a.d.z + o.d.z * a.d.x;
            return Math.abs(cr) >= 0.5 && cr > 0 === (m.code === 'ow_r');
          });
        m.src.draw = !!into;
        if (into) realOw.add(n.id + '|' + o.e.id);
        if (into?.e.cf) bothWays.add(m.src);
      }
    const bikePlate = (e, m) => {
      if (bothWays.has(m.src)) return ['zz:@bike2'];
      return m.code === 'noentry' && m.dir < 0 && e.oneway && e.cf ? ['zz:@bike'] : [];
    };
    for (const e of M.edgeList)
      for (const m of realOn(e)) {
        if (!m.draw) {
          real.hidden++;
          continue;
        }
        const idx = m.dir > 0 ? 0 : 1;
        tag = { real: m.code };
        edgeSign(e, idx, idx === 0 ? m.s - e.trimA : e.trimA + e.core.len - m.s, false, [m.code, ...bikePlate(e, m)], {
          left: m.side < 0 && !!e.oneway,
        });
        tag = {};
        real.drawn++;
      }
    for (const n of M.nodeList) {
      if (n.type === 'rampend') continue;
      for (const a of n.arms) {
        const e = a.e;
        const NR = M.info.worldBake ? featureRng(M.seed, 'sign:' + n.id + ':' + e.id) : random;
        tag = { node: n.id, edge: e.id };
        const others = n.arms.filter((o) => o !== a);
        const oz = city ? others.some((o) => !zl(o.e) && live(o) && o.canIn) : others.some((o) => !zl(o.e));
        const zx = city ? others.some((o) => !zl(o.e) && live(o) && o.canOut) : oz;
        const bs = e.fstr ? others.some((o) => !o.e.fstr && live(o)) : false;
        const E = (t, d, more) => edgeSign(e, a.outIdx, d ?? slot(e, a.outIdx, false), false, t, more);
        const A = (t, d) => edgeSign(e, a.inIdx, d ?? slot(e, a.inIdx, true), true, t);
        const away = a.canOut && n.type !== 'portal' && n.type !== 'deadend';
        const townStarts = townSignFits(e) && others.some((o) => o.e.town);
        if (e.lot) {
          if (e.oneway && a.end === 1) edgeSign(e, 1, 1.5, false, ['noentry']);
          continue;
        }
        if (away) {
          if (e.vb) E(['vb'], 3, { back: a.canIn ? 'vbend' : '' });
          else if (zl(e) && oz) {
            E(['z30'], null, { back: a.canIn && zx ? 'z30end' : '' });
            if (e.oneway) edgeSign(e, a.outIdx, 5, false, ['z30'], { left: true });
          }
          if (!zl(e) && !e.fstr) {
            const diff = others.some((o) => o.e.limit !== e.limit || zl(o.e));
            if (e.school) {
              E(['kinder', 'zz:Schule']);
              E(['l30', 'zz:Mo-Fr|7-17 h']);
            } else if (e.temp) {
              const d = slot(e, a.outIdx, false);
              E(['l30'], d);
              edgeSign(e, a.outIdx, d, false, ['l30'], { left: true });
            } else if (e.town && e.limit === 50) {
              if (others.some((o) => !zl(o.e) && o.e.town && o.e.limit < 50)) E(['l50']);
            } else if (diff && !(e.limit === 100 && !others.some((o) => o.e.limit === 70))) {
              E('l' + e.limit, 7);
              if (e.cs) edgeSign(e, a.outIdx, 7, false, 'l' + e.limit, { left: true });
            }
          }
          if (e.cond) {
            const t = ['l' + e.cond.v, e.cond.when === 'wet' ? 'zz:@wet' : 'zz:' + (e.cond.plate || '22-6 h')];
            const d = slot(e, a.outIdx, false);
            E(t, d);
            if (!e.town) edgeSign(e, a.outIdx, d, false, t, { left: true });
            if (e.cond.when === 'wet') E(['slip', 'zz:@wet']);
          } else if (e.town && !zl(e) && others.some((o) => o.e.cond && o.e.cond.v < e.limit)) E(['l' + e.limit]);
          if ((e.town || e.zone) && n.type !== 'portal')
            edgeSign(e, a.outIdx, 0.8, false, 'sn:' + streetName(e, M.seed), { size: 0.95, height: 2.7 });
          if (e.kind === 'main' && NR() < 0.35) E(['parkhaus', 'zz:→ 300 m']);
          if (e.kind === 'zone' && !e.vb && NR() < 0.12) E(['kinder']);
          if (e.kind === 'land' && !e.cond && NR() < 0.5) E(NR() < 0.5 ? ['wild'] : ['bumps', 'zz:Straßenschäden'], 40);
          if (e.bikeStreet || bs) E(['fstr', 'zz:Kfz frei'], null, { back: a.canIn ? 'fstrend' : '' });
          if (e.dead) E(['sack'], 3);
          if (n.type === 'prio' && n.prio.includes(e.id) && !e.town && !e.ring) E('prio', 12);
          if (e.bike) E('bike', 18);
          if (townStarts && !a.canIn) edgeSign(e, a.outIdx, 4, false, 'ortE', TOWN_SIGN);
          if (e.id === 'r1') edgeSign(e, 0, 14, false, 'ab', { size: 0.8, height: 2.4 });
          if (e.oneway && e.kind !== 'ramp')
            for (const o of others)
              if (o.canIn && !realOw.has(n.id + '|' + o.e.id)) {
                const f = { x: -o.d.x, z: -o.d.z };
                const cr = f.x * a.d.z - f.z * a.d.x;
                if (Math.abs(cr) < 0.5) continue;
                const q = owSpot(e, a, f);
                if (!q) continue;
                const hh = Math.atan2(f.z, f.x);
                addSign(cr > 0 ? 'ow_r' : 'ow_l', q.x, q.z, hh, 0.95, 2.45, false, q.y);
                if (e.cf) addSign('zz:@bike2', q.x, q.z, hh, 0.7, 2.02, true, q.y);
              }
          if (e.kind === 'zone' && !e.vb && !e.dead && e.core.len > 60) {
            const r = NR();
            if (oz && r < 0.5) {
              if (!e.closure) E(['nolkw', 'zz:Anlieger frei']);
            } else if (r < 0.3) E(['park', 'zz:Bewohner frei']);
            else if (r < 0.55) E(['park', 'zz:2 Std.']);
            else if (r < 0.7) E(['nopark', 'zz:Mo-Fr|7-18 h']);
            else if (r < 0.8) E(['nostop']);
          }
          if (e.kind === 'main' && NR() < 0.6) E(['nostop'], 26);
          if (e.kind === 'town' && e.sw && !e.school && !e.temp && e.core.len > 60) {
            const r = NR();
            if (r < 0.3) E(['rw240']);
            else if (r < 0.5) E(['rw241']);
            else if (r < 0.6) E(['nopark', 'zz:Lieferverkehr|frei']);
          }
          if (e.id === 'l4' && a.outIdx === 1) E(['l60', 'zz:@lkw'], 60);
        }
        if (a.canIn && n.type !== 'portal') {
          const zz = () => {
            const f = { x: -a.d.x, z: -a.d.z };
            let code = 'B' + (n.prio.includes(e.id) ? 1 : 0);
            for (const o of others) {
              const th = Math.atan2(f.x * o.d.z - f.z * o.d.x, f.x * o.d.x + f.z * o.d.z);
              code += (th < -0.6 ? 'L' : th > 0.6 ? 'R' : 'S') + (n.prio.includes(o.e.id) ? 1 : 0);
            }
            return 'zz1002:' + code;
          };
          const real = !!(n.signed && e.realAt && e.realAt.includes(n.id));
          const side = n.type === 'prio' && !n.quiet && !n.prio.includes(e.id) && !real;
          const intoRing = !e.ring && n.prio.length === 2 && n.prio.every((id) => M.edges[id].ring);
          if (n.stop.includes(e.id) && !real) A(n.bend ? ['stop', zz()] : ['stop'], 1.2);
          else if (side) A(intoRing ? ['yield', 'round'] : n.bend ? ['yield', zz()] : ['yield'], 1.2);
          else if (n.type === 'roundabout') A(['yield', 'round'], 1.2);
          else if (n.type === 'light') A([n.groups[0].includes(e.id) ? 'prio' : 'yield'], AT_LIGHT);
          if (n.type === 'prio' && !n.quiet && n.prio.includes(e.id) && e.town && !real && !e.ring)
            A(n.bend ? ['prio', zz()] : [e.kind === 'main' ? 'prio' : 'vorfahrt'], 16);
          if (n.gp === e.id) edgeSign(e, a.inIdx, 0.4, true, 'gp', { size: 0.45, height: 2.2, extra: 0.35 });
          if (n.type === 'light' && e.kind === 'land') A(['signals'], 140);
          if (e.vb && !away) A(['vbend'], 4);
          if (zl(e) && !e.vb && zx && !(away && oz)) A(['z30end']);
          if ((e.bikeStreet || bs) && !away) A(['fstrend']);
          if (townStarts) edgeSign(e, a.inIdx, 4, true, 'ortA', { ...TOWN_SIGN, back: away ? 'ortE' : '' });
          if (e.id === 'r2') edgeSign(e, 0, 30, true, 'abend', { size: 0.8, height: 2.4 });
        }
        if (
          e.oneway &&
          e.kind !== 'ramp' &&
          a.end === 1 &&
          n.type !== 'portal' &&
          !realOn(e).some((m) => m.draw && m.code === 'noentry' && m.s > e.len - 40)
        ) {
          const t = e.cf ? ['noentry', 'zz:@bike'] : ['noentry'];
          const d = n.type === 'light' ? AT_LIGHT : 1.5;
          edgeSign(e, 1, d, false, t);
          edgeSign(e, 1, d, false, t, { left: true });
        }
      }
    }
    tag = {};
    for (const e of M.edgeList) {
      if (e.id === 'n1') edgeSign(e, 0, 30, true, 'dirS:Altdorf', { size: 1, height: 2.3 });
      {
        const n = M.edges.r1 && M.edges.r1.na;
        const a = n && n.armOf[e.id];
        const c = a && a.canIn && e.id !== 'r1' ? (n.connMap[e.id] || []).find((q) => q.out.id === 'r1') : null;
        if (c) {
          const t = 'abd' + (c.turn === 'left' ? 'L' : c.turn === 'right' ? 'R' : 'S');
          edgeSign(e, a.inIdx, 160, true, t, { size: 1.1, height: 2.4 });
          edgeSign(e, a.inIdx, 30, true, t, { size: 1.1, height: 2.4 });
        }
      }
      if (e.id === 'r2') {
        edgeSign(e, 1, 2, false, ['noentry']);
        edgeSign(e, 1, 2, false, ['noentry'], { left: true });
      }
      if (e.id === 'n1' && e.na.type === 'roundabout') {
        const n = e.na;
        const Q = n.rb || RB;
        const th = n.armOf.n1.ang + 0.6;
        const r = Q.outer + 1.3;
        addSign(
          'dirR:Altdorf',
          n.x + r * Math.cos(th),
          n.z + r * Math.sin(th),
          Math.atan2(-Math.cos(th), Math.sin(th)),
          1.0,
          2.3,
        );
      }
      if (e.zebra != null) {
        const zs = e.zebra - e.trimA;
        edgeSign(e, 0, zs - 2.6, false, 'zebra', { size: 0.75, height: 2.4 });
        edgeSign(e, 1, e.core.len - zs - 2.6, false, 'zebra', { size: 0.75, height: 2.4 });
      }
      if (e.narrow && !e.narrow.van)
        for (const idx of [0, 1]) {
          const nw = e.narrow;
          const blocked = idx === (nw.side < 0 ? 1 : 0);
          const d = (idx === 0 ? nw.s0 - e.trimA : e.core.len - (nw.s1 - e.trimA)) - 16;
          if (d > 6)
            edgeSign(e, idx, d, false, [blocked ? 'gv208' : 'gv308'], { size: 0.7, height: nw.site ? 1.5 : 0 });
        }
    }
    const zo = CW.dOuterE + 1.6;
    addSign('exit500', CW.decel[0] - 500, zo + 0.6, 0, 1.5, 2.6);
    addSign('bake3', CW.decel[0] - 300, zo, 0, 1.3, 1.5);
    addSign('bake2', CW.decel[0] - 200, zo, 0, 1.3, 1.5);
    addSign('bake1', CW.decel[0] - 100, zo, 0, 1.3, 1.5);
    addSign('exit', CW.decel[1] + 22, CW.dEdgeE + 1.2, 0, 1.3, 2.2);
  }
  function edgeProps(e, profile) {
    if (e.kind === 'ramp') return;
    tag = { edge: e.id };
    const core = e.core;
    const hw = e.hw;
    if (e.sw)
      for (const side of [1, -1]) {
        const bay = e.bay && e.bay.side === side ? e.bay : null;
        if (!bay) continue;
        const mid = core.slice(bay.s0 - e.trimA, bay.s1 - e.trimA);
        const q = mid.at(mid.len / 2);
        addSign(
          'park',
          q.x - q.dz * side * (hw + bayDepth(bay) + 0.7),
          q.z + q.dx * side * (hw + bayDepth(bay) + 0.7),
          Math.atan2(q.dz * side, q.dx * side),
          0.6,
          2.1,
        );
      }
    if (e.bus) {
      const sd = e.bus.side;
      edgeSign(
        e,
        sd > 0 ? 0 : 1,
        sd > 0 ? e.bus.s - e.trimA + 9 : core.len - (e.bus.s - e.trimA) + 9,
        false,
        e.bus.name ? ['halt', stopPlate(e.bus)] : 'halt',
        { size: 0.6, height: e.bus.name ? 2.1 : 2.4, extra: 3.6 },
      );
    }
    if (e.rail != null)
      for (const idx of [0, 1]) {
        const sA = idx === 0 ? e.rail - e.trimA : core.len - (e.rail - e.trimA);
        edgeSign(e, idx, sA - 5.5, false, 'andreas', { size: 1, height: 2.5 });
        edgeSign(e, idx, sA - 90, false, 'railwarn', { size: 0.9, height: 2.3 });
      }
    if (e.narrow && e.narrow.site)
      for (const idx of [0, 1])
        edgeSign(
          e,
          idx,
          (idx === 0 ? e.narrow.s0 - e.trimA : core.len - (e.narrow.s1 - e.trimA)) - 32,
          false,
          'works',
          { size: 0.9, height: 2.3 },
        );
    if (e.kind === 'main' && isLit(e))
      for (let q = 14, k = 0; q < core.len - 10; q += 32, k++) {
        const p = core.at(q);
        const sd = e.median ? -e.median.sd : k % 2 ? 1 : -1;
        const o = hw + (lampProps ? Math.max(0.9, Math.min(1.2, (e.sw || 0) - 0.6)) : e.sw - 0.3);
        const at = { x: p.x - p.dz * sd * o, z: p.z + p.dx * sd * o, y: profile ? heightAt(profile, e.trimA + q) : 0 };
        if (!clear(at)) {
          stats.lampsOff++;
          continue;
        }
        poles.push({
          x: at.x,
          z: at.z,
          y: at.y,
          h: 7.5,
          r: 2.2,
          lamp: Math.atan2(-p.dx * sd, p.dz * sd),
          kind: 'lamp',
          edge: e.id,
        });
      }
  }
  function signals() {
    for (const n of M.nodeList)
      if (n.type === 'light') {
        const L = { n, left: null, heads: [] };
        lights.push(L);
        for (const a of n.arms)
          if (a.canIn) {
            const e = a.e;
            const main = n.groups[0].includes(e.id);
            const own = e.id === n.pairIn ? 'I' : GROUP_LAMPS[groupOf(n, e.id)];
            const profile = profiles?.get(e);
            const sg = a.inIdx === 0 ? 1 : -1;
            const end = a.inIdx === 0 ? e.len - e.trimB : e.trimA;
            const left = n.arrows && !n.paired && main && leftArrow(n, e.id);
            if (left) L.left = e.id;
            const at = (lat, fwd) => {
              const s = clamp(end + sg * fwd, e.trimA, e.len - e.trimB);
              const p = e.poly.at(s);
              const tx = p.dx * sg;
              const tz = p.dz * sg;
              const over = (end + sg * fwd - s) * sg;
              const q = { x: p.x - tz * lat + tx * over, z: p.z + tx * lat + tz * over };
              q.y = profile ? heightAt(profile, s) : 0;
              q.h = Math.atan2(tz, tx);
              return q;
            };
            const spot = (side) => {
              const lane = side < 0 ? a.appr || e.lanes?.[a.inIdx]?.at(-1) || e.lane[a.inIdx] : e.lane[a.inIdx];
              const mouth = lane.at(lane.len);
              const inView = (q, bracket) => {
                const dx = q.x - Math.sin(q.h) * bracket - mouth.x;
                const dz = q.z + Math.cos(q.h) * bracket - mouth.z;
                const ahead = dx * mouth.dx + dz * mouth.dz + 2;
                const across = dz * mouth.dx - dx * mouth.dz + 0.37;
                return Math.abs(across) < 0.45 * ahead;
              };
              let near;
              for (let fwd = 4.5; fwd >= 3; fwd -= 0.5)
                for (let extra = 0; extra <= 1.5; extra += 0.5) {
                  const q = at(side * (e.hw + 0.8 + extra), fwd);
                  if (!clear(q)) continue;
                  near = { ...q, fwd, bracket: -side * (0.65 + extra) };
                  if (inView(q, near.bracket) || (side < 0 && !left)) return near;
                  break;
                }
              if (side > 0 || left)
                for (let fwd = 8; fwd <= 24; fwd++)
                  for (const extra of [0.8, 1.8, 2.8]) {
                    const q = at(side * (e.hw + extra), fwd);
                    const { gap } = roads.gap(q.x, q.z, q.y);
                    if (clear(q) && gap <= 2 && inView(q, 0)) return { ...q, fwd };
                  }
              if (near) return near;
              for (let fwd = 2.5; fwd >= -8; fwd -= 0.5) {
                const q = at(side * (e.hw + 0.9), fwd);
                if (clear(q)) {
                  stats.slid++;
                  return { ...q, fwd };
                }
              }
              stats.dropped++;
              return null;
            };
            const head = (q, hgt, m, arrow) => {
              const { x, y, z, h, bracket = 0 } = q;
              if (q.fwd >= 8) hgt += 1.35;
              L.heads.push({ e, x, y, z, h, hgt, m, arrow, bracket });
              const lane = e.lane?.[a.inIdx];
              keepInView({
                type: 'signal',
                x: x - Math.sin(h) * bracket,
                z: z + Math.cos(h) * bracket,
                h,
                lo: hgt - HEAD.half,
                hi: hgt + HEAD.half,
                w: HEAD.width,
                baseY: y || 0,
                left: bracket > 0,
                eyes: lane ? laneEyes(lane, lane.len, LIGHT_LOOKS) : null,
              });
              poles.push({ x, z, y, h: hgt, r: 1.6, kind: 'signal', node: n.id, edge: e.id });
            };
            const fwdOf = (q) => (e.poly.project(q.x, q.z).s - end) * sg;
            const ahead = (q) => !!q && q.fwd >= -1.5;
            let Lq = spot(-1);
            let R = spot(1);
            if (!ahead(R) && !ahead(Lq))
              for (const [lat, side] of [
                [e.hw + 0.9, sg],
                [-e.hw - 0.9, -sg],
              ]) {
                const q = nearestClear(at(lat, 0), e, side, 3);
                if (!q) continue;
                q.fwd = fwdOf(q);
                if (!ahead(q)) continue;
                if (side === sg) R = q;
                else Lq = q;
                break;
              }
            if (!R && !Lq)
              R = nearestClear(at(e.hw + 0.9, -0.5), e, sg) || nearestClear(at(e.hw + 0.9, -0.5), e, 0, 12);
            const pole = R || Lq;
            if (!pole) continue;
            head(pole, 2.65, own);
            if (!main && n.rarr?.includes(e.id)) head(pole, 3.75, 'R', 'right');
            if (left) head(Lq || R, Lq && R ? 2.65 : 3.75, 'B', true);
            else if (R && Lq) head(Lq, 2.65, own);
          }
      }
  }
  signals();
  for (const edge of M.edgeList) {
    if (edge.lot) continue;
    const profile = profiles?.get(edge);
    const e = profile ? { ...edge, core: profileLine(edge, profile).slice(edge.trimA, edge.len - edge.trimB) } : edge;
    edgeProps(e, profile);
  }
  placeSigns();
  flush();
  const gone = sharePosts(posts, clear);
  plates = plates
    .map((plate, i) => ({ plate, sign: signs[i] }))
    .filter(({ sign }) => !gone.has(sign))
    .map(({ plate, sign: { x, z, height, hh } }) => ({ ...plate, x, z, lo: height - hh, hi: height + hh }));
  signs = signs.filter((sign) => !gone.has(sign));
  poles = poles.filter((pole) => !gone.has(pole));
  const missing = {};
  for (const type of lost.values()) missing[type] = (missing[type] || 0) + 1;
  return { signs, poles, lights, plates, stats: { ...stats, lost: missing }, real };
}
