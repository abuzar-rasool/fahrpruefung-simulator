import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projector } from '../../tools/build_city.js';

export const OSM_CACHE = path.join(os.homedir(), '.cache', 'glowlane', 'osm-city');
const STREET = /^(trunk|primary|secondary|tertiary|unclassified|residential)$/;
const ZONE = /^DE:zone:?30$/;
const MATCH = 8;
const STEP = 5;

export function osmTruth(tags) {
  if (!STREET.test(tags.highway || '') || String(tags.maxspeed) !== '30') return null;
  if (tags.bicycle_road === 'yes' || [tags['source:maxspeed'], tags['maxspeed:type']].includes('DE:bicycle_road'))
    return null;
  if (
    /^(DE:)?(zone:?)?30$/.test(tags['zone:maxspeed'] || '') ||
    [tags['source:maxspeed'], tags['maxspeed:type']].some((v) => ZONE.test(v || ''))
  )
    return 'zone';
  if ([tags['source:maxspeed'], tags['maxspeed:type']].some((v) => /^(sign|DE:30)$/.test(v || ''))) return 'sign';
  return null;
}

export function osmStreets(cache = OSM_CACHE, geo) {
  const to = projector(geo[0], geo[1]).to;
  const at = (n) => {
    const p = to(n.lat, n.lon);
    return { x: p.x + geo[2], z: p.z + geo[3] };
  };
  const nodes = new Map();
  const ways = new Map();
  for (const file of fs.readdirSync(cache).filter((f) => /^tile_.*\.json$/.test(f)))
    for (const el of JSON.parse(fs.readFileSync(path.join(cache, file), 'utf8')).elements) {
      if (el.type === 'node' && el.lat != null) nodes.set(el.id, at(el));
      else if (el.type === 'way' && el.tags) ways.set(el.id, el);
    }
  const out = [];
  for (const w of ways.values()) {
    const truth = osmTruth(w.tags);
    const p = truth ? w.nodes.map((id) => nodes.get(id)).filter(Boolean) : [];
    if (p.length > 1) out.push({ id: w.id, truth, p });
  }
  return out;
}

function edgeLines(C) {
  return C.edges.map(([a, b, , , , , sh], i) => {
    const p = [{ x: C.nodes[a][0], z: C.nodes[a][1] }];
    for (let k = 0; k + 1 < sh.length; k += 2) p.push({ x: sh[k], z: sh[k + 1] });
    p.push({ x: C.nodes[b][0], z: C.nodes[b][1] });
    return { i, p };
  });
}

function nearest(lines, cell = 25) {
  const grid = new Map();
  for (const l of lines)
    for (let i = 0; i + 1 < l.p.length; i++) {
      const a = l.p[i];
      const b = l.p[i + 1];
      for (let gx = Math.floor(Math.min(a.x, b.x) / cell); gx <= Math.floor(Math.max(a.x, b.x) / cell); gx++)
        for (let gz = Math.floor(Math.min(a.z, b.z) / cell); gz <= Math.floor(Math.max(a.z, b.z) / cell); gz++) {
          const k = gx + ',' + gz;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push({ l, a, b });
        }
    }
  return (x, z) => {
    let best = null;
    let bd = MATCH;
    for (let gx = Math.floor((x - MATCH) / cell); gx <= Math.floor((x + MATCH) / cell); gx++)
      for (let gz = Math.floor((z - MATCH) / cell); gz <= Math.floor((z + MATCH) / cell); gz++)
        for (const s of grid.get(gx + ',' + gz) || []) {
          const dx = s.b.x - s.a.x;
          const dz = s.b.z - s.a.z;
          const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (dx * dx + dz * dz || 1e-9)));
          const d = Math.hypot(s.a.x + dx * t - x, s.a.z + dz * t - z);
          if (d < bd) {
            bd = d;
            best = s.l.i;
          }
        }
    return best;
  };
}

const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : 0);

export function matchZones(C, streets) {
  const code = new Map((C.zones || []).map(([i, t]) => [i, t]));
  const near = nearest(edgeLines(C));
  const old = (i) => C.edges[i][2] === 'zone' && !(C.edges[i][3] & 2);
  const now = (i) => code.get(i) === 1 || code.get(i) === 4;
  const tally = { zone: { all: 0, old: 0, now: 0 }, sign: { all: 0, old: 0, now: 0, exact: 0 } };
  for (const w of streets)
    for (let i = 0; i + 1 < w.p.length; i++) {
      const a = w.p[i];
      const b = w.p[i + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.round(L / STEP));
      for (let k = 0; k < n; k++) {
        const e = near(a.x + ((b.x - a.x) * (k + 0.5)) / n, a.z + ((b.z - a.z) * (k + 0.5)) / n);
        if (e == null) continue;
        const t = tally[w.truth];
        t.all += L / n;
        if (old(e) === (w.truth === 'zone')) t.old += L / n;
        if (now(e) === (w.truth === 'zone')) t.now += L / n;
        if (w.truth === 'sign' && code.get(e) === 2) t.exact += L / n;
      }
    }
  const all = tally.zone.all + tally.sign.all;
  return {
    'zones.agreement': pct(tally.zone.now + tally.sign.now, all),
    'zones.agreementOld': pct(tally.zone.old + tally.sign.old, all),
    'zones.zoneRecall': pct(tally.zone.now, tally.zone.all),
    'zones.zoneRecallOld': pct(tally.zone.old, tally.zone.all),
    'zones.signAgreement': pct(tally.sign.now, tally.sign.all),
    'zones.signAgreementOld': pct(tally.sign.old, tally.sign.all),
    'zones.signExact': pct(tally.sign.exact, tally.sign.all),
    'zones.km': Math.round((all / 1000) * 10) / 10,
  };
}

export const measureZones = (C, cache = OSM_CACHE) => matchZones(C, osmStreets(cache, C.geo));

export function refZones(C, ways) {
  const streets = ways.filter((w) => w.zt).map((w) => ({ truth: w.zt, p: w.p }));
  return matchZones(C, streets);
}
