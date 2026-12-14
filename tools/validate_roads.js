import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { projector, readCity } from './build_city.js';
import { mergeData } from './osm_extract.js';

function clip(a, b, bounds) {
  let lo = 0;
  let hi = 1;
  for (const axis of ['x', 'z']) {
    const [min, max] = bounds[axis];
    const d = b[axis] - a[axis];
    if (!d) {
      if (a[axis] < min || a[axis] > max) return null;
      continue;
    }
    const s = (min - a[axis]) / d;
    const t = (max - a[axis]) / d;
    lo = Math.max(lo, Math.min(s, t));
    hi = Math.min(hi, Math.max(s, t));
    if (hi <= lo) return null;
  }
  const at = (t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  return [at(lo), at(hi)];
}

function lines(out, id, street, points, bounds) {
  for (let k = 1; k < points.length; k++) {
    const pair = bounds ? clip(points[k - 1], points[k], bounds) : [points[k - 1], points[k]];
    if (!pair) continue;
    const [a, b] = pair;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (!Number.isFinite(len)) throw new Error('Invalid road geometry');
    if (len > 0) out.push({ id, street, x: a.x, z: a.z, dx, dz, len });
  }
}

function nearest(segments) {
  const size = 25;
  const bins = new Map();
  for (const s of segments) {
    const i = Math.floor(s.x / size);
    const j = Math.floor(s.z / size);
    const u = Math.floor((s.x + s.dx) / size);
    const v = Math.floor((s.z + s.dz) / size);
    for (let a = Math.min(i, u) - 1; a <= Math.max(i, u) + 1; a++)
      for (let b = Math.min(j, v) - 1; b <= Math.max(j, v) + 1; b++) {
        const key = a + ',' + b;
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(s);
      }
  }
  return (x, z) => {
    let min = Infinity;
    let match;
    const check = (list) => {
      for (const s of list) {
        const a = x - s.x;
        const b = z - s.z;
        const t = Math.max(0, Math.min(1, (a * s.dx + b * s.dz) / (s.len * s.len)));
        const d = (a - t * s.dx) ** 2 + (b - t * s.dz) ** 2;
        if (d < min) {
          min = d;
          match = s;
        }
      }
    };
    check(bins.get(Math.floor(x / size) + ',' + Math.floor(z / size)) || []);
    if (min > size ** 2) check(segments);
    return { match, distance: Math.sqrt(min) };
  };
}

const round = (v) => Math.round(v * 100) / 100;
function compare(from, to) {
  const query = nearest(to);
  const samples = [];
  const flags = new Map();
  let length = 0;
  let over3 = 0;
  let over5 = 0;
  for (const s of from) {
    const n = Math.ceil(s.len);
    const weight = s.len / n;
    length += s.len;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = s.x + t * s.dx;
      const z = s.z + t * s.dz;
      const { match, distance } = query(x, z);
      samples.push({ distance, weight });
      if (distance <= 3) continue;
      over3 += weight;
      if (distance > 5) over5 += weight;
      const flag = flags.get(s.id) || { id: s.id, street: s.street, over3m: 0, peak: 0 };
      flag.over3m += weight;
      if (distance > flag.peak)
        Object.assign(flag, {
          peak: distance,
          x: round(x),
          z: round(z),
          nearest: match.id,
          nearestStreet: match.street,
        });
      flags.set(s.id, flag);
    }
  }
  samples.sort((a, b) => a.distance - b.distance);
  function percentile(p) {
    let cum = 0;
    for (const s of samples) {
      cum += s.weight;
      if (cum >= p * length) return round(s.distance);
    }
    return round(samples.at(-1).distance);
  }
  return {
    lengthM: round(length),
    samples: samples.length,
    medianM: percentile(0.5),
    p95M: percentile(0.95),
    p99M: percentile(0.99),
    maxM: round(samples.at(-1).distance),
    within3Percent: round(100 * (1 - over3 / length)),
    over3m: round(over3),
    over5m: round(over5),
    review: [...flags.values()]
      .sort((a, b) => b.over3m - a.over3m)
      .map((f) => ({ ...f, over3m: round(f.over3m), peak: round(f.peak) })),
  };
}

export function validateRoads(graph, pages) {
  const [lat, lon, dx, dz] = graph.geo;
  const proj = projector(lat, lon);
  const { ways } = readCity(mergeData(pages), (lat, lon) => {
    const p = proj.to(lat, lon);
    return { x: p.x + dx, z: p.z + dz };
  });
  const unflatten = (flat) =>
    Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[i * 2], z: flat[i * 2 + 1] }));
  const ring = unflatten(graph.outline[0]);
  const bounds = {};
  for (const axis of ['x', 'z']) {
    const values = [...new Set(ring.map((p) => p[axis]))];
    if (values.length !== 2 || graph.outline.length !== 1) throw new Error('Expected a rectangular district');
    bounds[axis] = values.sort((a, b) => a - b);
  }
  const source = [];
  for (const w of ways) lines(source, w.id, w.attr.name, w.nodes, bounds);
  const generated = [];
  for (const [i, [a, b, , , , name, shape]] of graph.edges.entries()) {
    lines(
      generated,
      i,
      graph.names[name],
      unflatten([...graph.nodes[a].slice(0, 2), ...shape, ...graph.nodes[b].slice(0, 2)]),
    );
  }
  if (!generated.length || !source.length) throw new Error('Need both generated roads and local OSM road segments');
  const names = (segments) => new Set(segments.map((s) => s.street).filter(Boolean));
  const osmNames = names(source);
  const graphNames = names(generated);
  return {
    district: graph.id,
    sourceDates: [...new Set(pages.map((p) => p.osm3s?.timestamp_osm_base).filter(Boolean))].sort(),
    streetNames: {
      osm: osmNames.size,
      graph: graphNames.size,
      onlyInOsm: [...osmNames].filter((name) => !graphNames.has(name)).sort(),
      onlyInGraph: [...graphNames].filter((name) => !osmNames.has(name)).sort(),
    },
    method:
      'Length-weighted midpoint samples at intervals up to one metre. Distance to the nearest centreline in plan, irrespective of street name, road level, access or direction.',
    graphToOsm: compare(generated, source),
    osmToGraph: compare(source, generated),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [graph = 'dev/generated/offenbach-zentrum/graph.json', ...files] = process.argv.slice(2);
  if (!files.length) {
    const cache = '.district-cache';
    const cached = fs.readdirSync(cache).filter((s) => s.endsWith('.json'));
    if (cached.length !== 1) throw new Error('Specify the graph.json followed by the matching OSM JSON extracts');
    files.push(path.join(cache, cached[0]));
  }
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify(validateRoads(read(graph), files.map(read)), null, 2));
}
