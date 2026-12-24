import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { filesIn } from './maps.js';

export const SITE_LIMIT = 900e6;
const MAP_FOLDERS = ['towns', 'worlds'];
const MB = (bytes) => (bytes / 1e6).toFixed(1) + ' MB';
const sizeOf = (files) => files.reduce((sum, file) => sum + fs.statSync(file).size, 0);

export function packFile(file) {
  const plain = fs.readFileSync(file);
  if (plain[0] === 0x1f && plain[1] === 0x8b) return;
  const small = zlib.gzipSync(plain, { level: 9 });
  if (small.length < plain.length) fs.writeFileSync(file, small);
}

export function packMaps(dist, limit = SITE_LIMIT) {
  const cities = new Map();
  for (const folder of MAP_FOLDERS)
    for (const id of fs.existsSync(path.join(dist, folder)) ? fs.readdirSync(path.join(dist, folder)) : []) {
      const files = filesIn(path.join(dist, folder, id));
      const before = sizeOf(files);
      files.filter((file) => /\.(bin|txt)$/.test(file)).forEach(packFile);
      const city = cities.get(id) || { id, before: 0, after: 0 };
      city.before += before;
      city.after += sizeOf(files);
      cities.set(id, city);
    }
  const site = sizeOf(filesIn(dist));
  if (site > limit)
    throw new Error(
      `The website has ${MB(site)}. The limit is ${MB(limit)}, because GitHub Pages takes at most 1 GB. ` +
        `Largest map: ${[...cities.values()].sort((a, b) => b.after - a.after)[0]?.id}.`,
    );
  return { site, cities: [...cities.values()].sort((a, b) => b.after - a.after) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { site, cities } = packMaps(process.argv[2] || 'dist');
  for (const { id, before, after } of cities) console.log(`${id.padEnd(20)} ${MB(before)} packed to ${MB(after)}`);
  console.log(`Website ${MB(site)} of at most ${MB(SITE_LIMIT)}`);
}
