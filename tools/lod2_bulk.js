import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const UA = 'glowlane-build (3D buildings for a driving simulator)';
export const GDS = 'https://gds.hessen.de/downloadcenter';
const REST = 'https://gds.hessen.de/INTERSHOP/rest/WFS/HLBG-Geodaten-Site/-/downloadcenter';
const LOD2_PATH = '3D-Daten/3D-Gebäudemodelle/3D-Gebäudemodelle LoD2';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function utmToLatLon(e, n, zone = 32) {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const k0 = 0.9996;
  const nn = f / (2 - f);
  const A = (a / (1 + nn)) * (1 + (nn * nn) / 4 + nn ** 4 / 64);
  const beta = [
    nn / 2 - (2 / 3) * nn * nn + (37 / 96) * nn ** 3,
    (1 / 48) * nn * nn + (1 / 15) * nn ** 3,
    (17 / 480) * nn ** 3,
  ];
  const delta = [2 * nn - (2 / 3) * nn * nn - 2 * nn ** 3, (7 / 3) * nn * nn - (8 / 5) * nn ** 3, (56 / 15) * nn ** 3];
  const xi = n / (k0 * A);
  const eta = (e - 500000) / (k0 * A);
  let xi1 = xi;
  let eta1 = eta;
  for (let j = 1; j <= 3; j++) {
    xi1 -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let lat = chi;
  for (let j = 1; j <= 3; j++) lat += delta[j - 1] * Math.sin(2 * j * chi);
  const lon0 = ((zone * 6 - 183) * Math.PI) / 180;
  const lon = lon0 + Math.atan(Math.sinh(eta1) / Math.cos(xi1));
  return { lat: (lat * 180) / Math.PI, lon: (lon * 180) / Math.PI };
}

const USE_OF = (code) => {
  const k = +String(code || '').split('_')[1] || 0;
  if (k >= 1000 && k < 2000) return 'r';
  if (k >= 2000 && k < 2100) return 'c';
  if (k >= 2100 && k < 2200) return 'i';
  if (k >= 2700 && k < 2800) return 'a';
  if (k >= 3000 && k < 4000) return 'p';
  return 'o';
};

export function useOf(code) {
  return USE_OF(code);
}

const RING = /<gml:LinearRing[^>]*>\s*<gml:posList[^>]*>([^<]*)<\/gml:posList>/g;

function ringsOf(text, keep) {
  const out = [];
  for (const m of text.matchAll(RING)) {
    const v = m[1].trim().split(/\s+/).map(Number);
    const ring = [];
    for (let i = 0; i + 2 < v.length; i += 3) ring.push([v[i], v[i + 1], v[i + 2]]);
    if (ring.length >= 3 && keep(ring)) out.push(ring);
  }
  return out;
}

export function readMember(xml, keep = () => true) {
  const head = xml.match(/<bldg:Building gml:id="([^"]+)"/);
  if (!head) return [];
  const id = head[1];
  const use = useOf((xml.match(/<bldg:function>([^<]+)</) || [])[1]);
  const pieces = xml.split(/<bldg:BuildingPart gml:id="/);
  const parts = [];
  const own = ringsOf(pieces[0], keep);
  if (own.length) parts.push({ id, gid: id, use, rings: own });
  for (const piece of pieces.slice(1)) {
    const gid = piece.slice(0, piece.indexOf('"'));
    const rings = ringsOf(piece, keep);
    if (rings.length) parts.push({ id, gid, use, rings });
  }
  return parts;
}

export async function* zipEntries(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(size, 65557));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error(file + ': not a ZIP file');
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdAt = tail.readUInt32LE(eocd + 16);
    const z64 = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06]));
    if (z64 >= 0 && (cdAt === 0xffffffff || count === 0xffff)) {
      count = Number(tail.readBigUInt64LE(z64 + 32));
      cdSize = Number(tail.readBigUInt64LE(z64 + 40));
      cdAt = Number(tail.readBigUInt64LE(z64 + 48));
    }
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdAt);
    let p = 0;
    for (let k = 0; k < count; k++) {
      const method = cd.readUInt16LE(p + 10);
      let csize = cd.readUInt32LE(p + 20);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let local = cd.readUInt32LE(p + 42);
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8');
      const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
      for (let q = 0; q + 4 <= extra.length;) {
        const tag = extra.readUInt16LE(q);
        const len = extra.readUInt16LE(q + 2);
        if (tag === 1) {
          let r = q + 4;
          if (cd.readUInt32LE(p + 24) === 0xffffffff) r += 8;
          if (csize === 0xffffffff) {
            csize = Number(extra.readBigUInt64LE(r));
            r += 8;
          }
          if (local === 0xffffffff) local = Number(extra.readBigUInt64LE(r));
        }
        q += 4 + len;
      }
      p += 46 + nameLen + extraLen + commentLen;
      const lh = Buffer.alloc(30);
      fs.readSync(fd, lh, 0, 30, local);
      const start = local + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      yield { name, method, start, csize, file };
    }
  } finally {
    fs.closeSync(fd);
  }
}

export async function* gmlMembers(entry) {
  const raw = fs.createReadStream(entry.file, { start: entry.start, end: entry.start + entry.csize - 1 });
  const text = entry.method === 8 ? raw.pipe(zlib.createInflateRaw()) : raw;
  let buf = '';
  const open = '<core:cityObjectMember>';
  const close = '</core:cityObjectMember>';
  for await (const chunk of text) {
    buf += chunk.toString('utf8');
    let end;
    while ((end = buf.indexOf(close)) >= 0) {
      const begin = buf.lastIndexOf(open, end);
      yield buf.slice(begin < 0 ? 0 : begin, end);
      buf = buf.slice(end + close.length);
    }
  }
}

export async function readBulk(zipFile, keepPart) {
  const parts = [];
  for await (const entry of zipEntries(zipFile)) {
    if (!/\.gml$/i.test(entry.name)) continue;
    for await (const member of gmlMembers(entry))
      for (const part of readMember(member)) if (keepPart(part)) parts.push(part);
  }
  return parts;
}

const bulkCache = new Map();

export async function listBulk(area) {
  if (bulkCache.has(area)) return bulkCache.get(area);
  const items = [];
  let page = 1;
  let total = Infinity;
  while (items.length < total) {
    const url = REST + '?path=' + encodeURIComponent(LOD2_PATH + '/' + area) + (page > 1 ? '&page=' + page : '');
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('download centre: ' + res.status + ' for ' + area);
    const data = await res.json();
    const list = data.searchresult?.downloads || [];
    for (const d of list)
      items.push({
        name: d.name,
        size: d.fileSize,
        date: d.creationDate,
        uri: d.downloadLink.uri,
      });
    const paging = data.searchresult?.paging;
    total = paging?.total ?? items.length;
    if (!list.length || (paging && page * (paging.pageSize || list.length) >= total)) break;
    page++;
  }
  bulkCache.set(area, items);
  return items;
}

export async function fetchBulk(area, name, cache, log = console.log) {
  const file = path.join(cache, name + '.zip');
  if (fs.existsSync(file)) return file;
  const item = (await listBulk(area)).find((d) => d.name === name);
  if (!item) throw new Error(name + ' is not in the download centre under ' + area);
  const url = 'https://gds.hessen.de' + item.uri.split('/').map(encodeURIComponent).join('/');
  log(`  downloading ${name} (${item.size}, ${item.date})`);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error('status ' + res.status);
      const tmp = file + '.part';
      fs.mkdirSync(cache, { recursive: true });
      const out = fs.createWriteStream(tmp);
      for await (const chunk of res.body) if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      await new Promise((r) => out.end(r));
      fs.renameSync(tmp, file);
      return file;
    } catch (err) {
      log(`  ${name}: ${err.message}, retrying`);
      await sleep(20000 * (attempt + 1));
    }
  }
  throw new Error('the download centre did not deliver ' + name);
}
