import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { TOWNS } from './build_towns.js';
import { startFrom } from '../js/core/starts.js';
import {
  CITY_BASELINE_FILE,
  CITY_FILE,
  CITY_METRICS,
  REF_FILE,
  measureCity,
  readRef,
  worse,
} from '../test/helpers/fidelity.js';
import { measureZones, osmTruth } from '../test/helpers/zones.js';

const UA = 'glowlane-fidelity/1.0 (map accuracy check for a driving simulator)';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const LOD2 = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs';
const CACHE = path.join(os.tmpdir(), 'glowlane-fidelity');
const CITY = 62695;
const CORRIDOR = { s: 50.035, w: 8.71, n: 50.105, e: 8.87 };
const DRIVABLE =
  '^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street)$';
const TILE = 300;

const USAGE = `node tools/fidelity.js <command>
  city     measure the whole-city graph (public/towns/offenbach/v1/graph.json) against test/fidelity/offenbach-ref.json.gz
  zones    street length of the Tempo 30 zones and single 30 signs whose type matches OSM (needs the OSM cache)
  city-write  store the whole-city numbers as the new city baseline
  fetch    download OSM (Overpass) and LoD2 (HVBG WFS) again and rewrite the reference (cache: ${CACHE})`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cached(name, load) {
  const file = path.join(CACHE, name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  fs.mkdirSync(CACHE, { recursive: true });
  const text = await load();
  fs.writeFileSync(file, text);
  return text;
}

function overpass(name, query) {
  return cached(name, async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const url = OVERPASS[attempt % OVERPASS.length];
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
        });
        const text = await res.text();
        if (res.ok && text.includes('"elements"')) return text;
        console.log(`  ${url}: ${res.status}, retrying`);
      } catch (err) {
        console.log(`  ${url}: ${err.message}, retrying`);
      }
      await sleep(15000 * (attempt + 1));
    }
    throw new Error('Overpass did not answer');
  }).then((text) => JSON.parse(text));
}

function lod2(name, bbox) {
  return cached(name, async () => {
    const url =
      `${LOD2}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=bu-core3d:Building&COUNT=5000` +
      `&BBOX=${bbox.join(',')},urn:ogc:def:crs:EPSG::4326`;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA } });
        const text = await res.text();
        if (res.ok && text.includes('FeatureCollection')) return text;
        console.log(`  LoD2: ${res.status}, retrying`);
      } catch (err) {
        console.log(`  LoD2: ${err.message}, retrying`);
      }
      await sleep(5000 * (attempt + 1));
    }
    throw new Error('LoD2 WFS did not answer');
  });
}

function projector(town) {
  const kx = Math.cos((town.lat * Math.PI) / 180) * 111320;
  return (lat, lon) => [Math.round((lon - town.lon) * kx * 10) / 10, Math.round(-(lat - town.lat) * 110540 * 10) / 10];
}

function lanesOf(v) {
  return /^\d+$/.test(String(v || '')) ? +v : null;
}

function readWays(data, proj, city) {
  return data.elements
    .filter((el) => el.type === 'way' && el.geometry)
    .map((w) => {
      const t = w.tags || {};
      const way = {
        id: w.id,
        c: t.highway,
        city,
        ow:
          t.oneway === 'yes' || t.junction === 'roundabout' || (/^motorway/.test(t.highway) && t.oneway !== 'no')
            ? 1
            : 0,
        ms: t.maxspeed || null,
        zt: osmTruth(t) || undefined,
        ln: lanesOf(t.lanes),
        lf: lanesOf(t['lanes:forward']),
        lb: lanesOf(t['lanes:backward']),
        tf: t['turn:lanes:forward'] || t['turn:lanes'] || null,
        tb: t['turn:lanes:backward'] || null,
        ly: t.layer ? +t.layer : 0,
        br: t.bridge && t.bridge !== 'no' ? 1 : 0,
        ref: t.ref || null,
        nodes: w.nodes,
        p: w.geometry.flatMap((g) => proj(g.lat, g.lon)),
      };
      return way;
    });
}

function junctionsOf(ways) {
  const degree = new Map();
  const where = new Map();
  for (const w of ways)
    w.nodes.forEach((id, i) => {
      const ends = i === 0 || i === w.nodes.length - 1 ? 1 : 2;
      degree.set(id, (degree.get(id) || 0) + ends);
      if (!where.has(id)) where.set(id, [w.p[2 * i], w.p[2 * i + 1], w.city ? 1 : 0]);
      else if (w.city) where.get(id)[2] = 1;
    });
  return [...degree]
    .filter(([, d]) => d >= 3)
    .map(([id, d]) => [where.get(id)[0], where.get(id)[1], d, where.get(id)[2]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

function readBuildings(xml, proj) {
  const out = new Map();
  for (const chunk of xml.split(/<bu-core3d:(?:Building|BuildingPart) gml:id="/).slice(1)) {
    const id = chunk.slice(0, chunk.indexOf('"'));
    const geom = chunk.indexOf('<bu-core3d:geometryMultiSurface>');
    if (geom < 0 || out.has(id)) continue;
    const head = chunk.slice(0, geom);
    const height = +((head.match(/<bu-base:value uom="m">([\d.]+)</) || [])[1] || 0);
    const body = chunk.slice(geom, chunk.indexOf('</bu-core3d:geometryMultiSurface>'));
    let best = null;
    let bestArea = 0;
    for (const m of body.matchAll(/<gml:posList>([^<]+)<\/gml:posList>/g)) {
      const v = m[1].trim().split(/\s+/).map(Number);
      const ring = [];
      for (let i = 0; i + 1 < v.length; i += 2) ring.push(proj(v[i], v[i + 1]));
      let a = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        const q = ring[(i + 1) % ring.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      if (Math.abs(a) > bestArea) {
        bestArea = Math.abs(a);
        best = ring;
      }
    }
    if (best && bestArea > 2) out.set(id, [Math.round(height * 10) / 10, ...best.slice(0, -1).flat()]);
  }
  return [...out.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, b]) => b);
}

async function fetchReference() {
  const town = TOWNS.find((t) => t.id === 'offenbach');
  const proj = projector(town);
  const bb = `${CORRIDOR.s},${CORRIDOR.w},${CORRIDOR.n},${CORRIDOR.e}`;
  console.log('OSM streets in the city');
  const city = await overpass(
    'city-ways.json',
    `[out:json][timeout:180];rel(${CITY});map_to_area->.a;way(area.a)["highway"~"${DRIVABLE}"];out body geom;`,
  );
  console.log('OSM main roads in the Autobahn corridor');
  const corridor = await overpass(
    `corridor-ways-${CORRIDOR.w}.json`,
    `[out:json][timeout:180];way(${bb})["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link)$"];out body geom;`,
  );
  console.log('OSM signals, signs and motorway junctions');
  const points = await overpass(
    'points.json',
    `[out:json][timeout:180];rel(${CITY});map_to_area->.a;(node(area.a)["highway"~"^(traffic_signals|stop|give_way)$"];` +
      `node(area.a)["traffic_sign"~"DE:20[56]"];node(${bb})["highway"="motorway_junction"];);out body;`,
  );
  const cityWays = readWays(city, proj, true);
  const seen = new Set(cityWays.map((w) => w.id));
  const ways = [...cityWays, ...readWays(corridor, proj, false).filter((w) => !seen.has(w.id))];
  const junctions = junctionsOf(cityWays);
  const nodes = points.elements.filter((el) => el.type === 'node');
  const signals = nodes.filter((n) => n.tags.highway === 'traffic_signals').map((n) => proj(n.lat, n.lon));
  const signs = nodes
    .filter((n) => /^(stop|give_way)$/.test(n.tags.highway) || /DE:20[56]/.test(n.tags.traffic_sign || ''))
    .map((n) => [
      ...proj(n.lat, n.lon),
      n.tags.highway === 'stop' || /DE:206/.test(n.tags.traffic_sign || '') ? 'stop' : 'give_way',
    ]);
  const exits = {};
  for (const n of nodes)
    if (n.tags.highway === 'motorway_junction' && /^5[23]$/.test(n.tags.ref || '')) {
      const p = proj(n.lat, n.lon);
      if (!exits[n.tags.ref] || p[0] < exits[n.tags.ref][0]) exits[n.tags.ref] = p;
    }
  const b = town.box;
  const lat = (z) => town.lat - z / 110540;
  const lon = (x) => town.lon + x / (Math.cos((town.lat * Math.PI) / 180) * 111320);
  const buildings = [];
  const ids = new Set();
  console.log('LoD2 buildings in the game box');
  for (let x = -b.w0; x < b.e; x += TILE)
    for (let z = -b.n; z < b.s; z += TILE) {
      const bbox = [lat(z + TILE), lon(x), lat(z), lon(x + TILE)].map((v) => v.toFixed(6));
      const xml = await lod2(`lod2_${x}_${z}.xml`, bbox);
      for (const building of readBuildings(xml, proj)) {
        const key = building.join(',');
        if (!ids.has(key)) {
          ids.add(key);
          buildings.push(building);
        }
      }
    }
  const ref = {
    attribution: [
      'Streets, signals, signs: © OpenStreetMap contributors, ODbL 1.0',
      '3D-Gebäudemodelle LoD2: HVBG Hessen, dl-de/zero-2.0, bearbeitet',
    ],
    fetched: new Date().toISOString().slice(0, 10),
    origin: { lat: town.lat, lon: town.lon },
    ways: ways.map(({ nodes, id, ...w }) => w),
    junctions,
    signals,
    signs,
    exits,
    buildings,
  };
  fs.mkdirSync(path.dirname(REF_FILE), { recursive: true });
  fs.writeFileSync(REF_FILE, zlib.gzipSync(JSON.stringify(ref), { level: 9 }));
  console.log(
    `${ways.length} ways, ${junctions.length} junctions, ${signals.length} signals, ${signs.length} signs, ` +
      `${buildings.length} LoD2 buildings, exits ${Object.keys(exits).join(' ')} → ${path.relative(process.cwd(), REF_FILE)}`,
  );
}

function report(write, metrics, measure, file) {
  const now = measure();
  const base = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const show = (v, unit) => (v == null ? 'n/a' : v + (unit ? ' ' + unit : ''));
  let bad = 0;
  for (const [name, m] of Object.entries(metrics)) {
    const flag = worse(name, now[name], base[name], metrics) ? 'WORSE' : '';
    if (flag) bad++;
    console.log(
      `${name.padEnd(26)} ${show(now[name], m.unit).padStart(10)}   baseline ${show(base[name], m.unit).padStart(10)}` +
        `   target ${(m.better === 'lower' ? '≤ ' : '≥ ') + m.target + (m.unit ? ' ' + m.unit : '')}  ${flag}`,
    );
  }
  if (write) {
    fs.writeFileSync(file, JSON.stringify(now, null, 2) + '\n');
    console.log('written', path.relative(process.cwd(), file));
  } else if (bad) process.exitCode = 1;
}

function measureJoined(dir) {
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const { id, outline } = graph.cities.find(({ relation }) => relation === CITY);
  const start = graph.starts.find(({ city, exam }) => city === id && exam);
  return measureCity({ ...startFrom(graph, start.id), outline }, readRef(), dir);
}

const command = process.argv[2];
const joined = process.argv.find((a) => a.startsWith('--dir='))?.slice(6);
if (command === 'fetch') await fetchReference();
else if (command === 'city' && joined) report(false, CITY_METRICS, () => measureJoined(joined), CITY_BASELINE_FILE);
else if (command === 'city' || command === 'city-write')
  report(command === 'city-write', CITY_METRICS, () => measureCity(), CITY_BASELINE_FILE);
else if (command === 'zones') {
  const m = measureZones(JSON.parse(fs.readFileSync(CITY_FILE, 'utf8')));
  for (const [k, v] of Object.entries(m)) console.log(k.padEnd(26), String(v).padStart(8));
} else {
  console.log(USAGE);
  process.exitCode = 2;
}
