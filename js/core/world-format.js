import { mulberry32 } from './util.js';

export const WORLD_VERSION = 6;
export const WORLD_BASE = 'worlds/';
export const worldMapUrl = (id) => WORLD_BASE + id + '/map.json';
export const WORLD_SIZE = 512;
export const worldKey = (x, z) => Math.floor(x / WORLD_SIZE) + ',' + Math.floor(z / WORLD_SIZE);
export const cellFile = (key) => 'cell_' + key.replace(',', '_') + '.txt';

export function testFile(id, number) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || !Number.isSafeInteger(number) || number < 1) throw new Error('Invalid test name');
  return 'test_' + id + '_' + number + '.json';
}

export function testNumber(world, id, seed) {
  const count = world.tests[id];
  if (!Number.isSafeInteger(count) || count < 1) return null;
  if (!Number.isSafeInteger(seed)) throw new Error('Invalid drive seed');
  return ((((seed - 1) % count) + count) % count) + 1;
}

export function otherSeed(world, id, last, seed) {
  return world.tests[id] > 1 && testNumber(world, id, seed) === testNumber(world, id, last) ? seed + 1 : seed;
}

export const worldCellUrl = ({ base, revision }, key) => base + cellFile(key) + '?v=' + encodeURIComponent(revision);

export function featureRng(seed, name) {
  let h = seed ^ 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return mulberry32(h);
}

export function featureOrder(seed, name, list, key = (item) => item.id) {
  return list
    .map((item) => ({ item, score: featureRng(seed, name + ':' + key(item))() }))
    .sort((a, b) => a.score - b.score)
    .map(({ item }) => item);
}

export const namePlate = (type) => /^(sn|hs):/.test(type);
