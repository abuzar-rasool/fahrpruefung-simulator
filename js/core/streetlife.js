import { gridNear, mapGrids } from './grid.js';
import { clamp } from './util.js';

const QUIET = { zone: 1.3, town: 2, main: 2.6 };
const BUSIEST = 15;
const REACH = 34;
const SHOP_PULL = { 0: 1.5, 1: 0.9, 3: 1.3, 5: 1.2, 6: 2.2, 11: 1.8, 13: 2.2 };
const STATION_PULL = 5;
const HOURS = { tag: 1, abend: 0.85, daemmerung: 0.7, nacht: 0.32 };
const SKIES = { klar: 1, bewoelkt: 0.92, nebel: 0.7, regen: 0.5 };

export function shopList(storefronts) {
  return (Array.isArray(storefronts) ? storefronts : Object.values(storefronts || {}).flat()).map(([x, z, kind]) => ({
    x,
    z,
    pull: SHOP_PULL[kind] ?? 1,
  }));
}

export function stationList(places) {
  return (places || [])
    .filter((p) => p.kind === 'entrance' || p.kind === 'platform')
    .map(({ x, z }) => ({ x, z, pull: STATION_PULL }));
}

export function streetPull(map, attractions) {
  const pull = new Map();
  const { boxes } = mapGrids(map);
  for (const { x, z, pull: weight } of attractions) {
    const near = [];
    for (const i of gridNear(boxes, x, z, REACH)) {
      const e = boxes.items[i];
      if (!(e.sw >= 1.6)) continue;
      const { d, dist } = e.poly.project(x, z);
      if (dist < REACH) near.push({ e, d, gap: dist - e.hw });
    }
    if (!near.length) continue;
    near.sort((a, b) => a.gap - b.gap);
    for (const [k, { e, d }] of near.slice(0, 3).entries()) {
      const sides = pull.get(e) || [0, 0];
      const share = ((k ? 0.3 : 1) * weight * 100) / Math.max(60, e.len);
      sides[d > 0 ? 1 : 0] += share;
      sides[d > 0 ? 0 : 1] += share * 0.35;
      pull.set(e, sides);
    }
  }
  return pull;
}

export function crowdMood(cond) {
  const { time = 'tag', weather = 'klar', dens = '1' } = cond || {};
  return (HOURS[time] ?? 1) * (SKIES[weather] ?? 1) * clamp(Number(dens) || 1, 0.5, 1.5);
}

export function peoplePer100m(e, side, pull, mood = 1) {
  const drawn = pull?.get(e)?.[side > 0 ? 1 : 0] || 0;
  return Math.min(BUSIEST, (QUIET[e.kind] ?? 1.6) + drawn * 0.95) * mood;
}
