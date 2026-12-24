import path from 'node:path';
import { parseArgs } from 'node:util';
import { facadeColour, facadeLevels } from '../js/core/tiles.js';
import { oldPacks, openPack } from './city_check.js';
import { storefrontsOf } from './city_shops.js';
import { packDir } from './city_sources.js';
import { buildingsOf, compareHand, finder, intoFrameOf, signsOf } from './kept_data.js';
import { streetIndex } from './street_index.js';

const groupOf = (flag) => Math.floor(flag / 2 ** 32);
const STEP = 10;
const EDGE_TABLES = ['zones', 'noThrough', 'conds', 'medians', 'lanes', 'lefts', 'bikes', 'markings', 'turns'];
const ONEWAY = 1;

const shopsOf = ({ dir, index }) =>
  Object.values(storefrontsOf(dir, index)).flatMap((rows) => rows.map(([x, z, , name]) => ({ x, z, name })));

const pointsOf = (rows = []) => rows.map(([x, z]) => ({ x, z }));

function layers(pack) {
  const streets = streetIndex(pack.graph);
  const { graph, facts } = pack;
  const { parts, trees } = buildingsOf(pack);
  const named = (rows = []) => rows.map(([name, x, z]) => ({ name, x, z }));
  return {
    streets,
    points: {
      'traffic lights': { rows: pointsOf(graph.lights), reach: 12 },
      signs: { rows: signsOf(graph, streets), reach: 8 },
      'crossings and bus stops': { rows: named(graph.streetPoints), reach: 3 },
      schools: { rows: pointsOf(graph.schools), reach: 5 },
      'station entrances': { rows: (graph.places || []).filter((p) => p.x != null), reach: 5 },
      'building parts': { rows: parts, reach: 1.5 },
      trees: { rows: trees, reach: 1.5 },
      storefronts: { rows: shopsOf(pack), reach: 8 },
      'danger spots': { rows: facts?.hazards || [], reach: 40 },
      'stops with a timetable': { rows: facts?.stops || [], reach: 40 },
    },
  };
}

const rounded = ({ x, z, name }) => `${name ? name + ' ' : ''}${Math.round(x)}/${Math.round(z)}`;

function comparePoints(old, now, moved) {
  const find = finder(now.rows);
  const pairs = old.rows.map((row) => {
    const p = moved(row);
    return [p, find(p, old.reach, (q) => q.name === row.name), row];
  });
  const lost = pairs.filter(([, q]) => !q).map(([p]) => p);
  return { pairs, before: old.rows.length, kept: pairs.length - lost.length, lost };
}

function compareStreets(old, now, moved) {
  const sum = { metres: 0, kept: 0, limit: 0, oneway: 0, kind: 0 };
  const lost = new Map();
  const partner = new Map();
  const [from, into] = [old.graph.edges, now.graph.edges];
  for (const edge of old.edges) {
    const { len } = edge.poly;
    const votes = new Map();
    const n = Math.max(1, Math.round(len / STEP));
    for (let k = 0; k < n; k++) {
      const at = edge.poly.at(((k + 0.5) * len) / n);
      const p = moved(at);
      const hits = now.near(p.x, p.z, 6, (e) => e.name === edge.name);
      const same = hits.find((h) => {
        const d = h.edge.poly.at(h.s);
        const along = d.dx * at.dx + d.dz * at.dz;
        return edge.oneway && h.edge.oneway ? along > 0.7 : Math.abs(along) > 0.7;
      });
      sum.metres += len / n;
      if (!same) {
        const name = edge.name || edge.kind;
        lost.set(name, (lost.get(name) || 0) + len / n);
        continue;
      }
      sum.kept += len / n;
      const [a, b] = [from[edge.i], into[same.edge.i]];
      if (a[4] === b[4]) sum.limit += len / n;
      if ((a[3] & ONEWAY) === (b[3] & ONEWAY)) sum.oneway += len / n;
      if (a[2] === b[2]) sum.kind += len / n;
      votes.set(same.edge.i, (votes.get(same.edge.i) || 0) + 1);
    }
    const [best] = [...votes].sort((a, b) => b[1] - a[1]);
    if (best) partner.set(edge.i, best[0]);
  }
  return { ...sum, lost: [...lost].sort((a, b) => b[1] - a[1]), partner };
}

function compareTables(old, now, partner) {
  const edgeOf = (row) => (Array.isArray(row) ? row[0] : row);
  const rowsPerEdge = (graph, name) => {
    const rows = new Map();
    for (const row of graph[name] || []) rows.set(edgeOf(row), (rows.get(edgeOf(row)) || 0) + 1);
    return rows;
  };
  return EDGE_TABLES.map((name) => {
    const [before, after] = [rowsPerEdge(old, name), rowsPerEdge(now, name)];
    const kept = [...before.keys()].filter((edge) => after.has(partner.get(edge))).length;
    return { name, before: before.size, kept };
  });
}

function compareFacades(pairs) {
  const count = { storeys: [0, 0], colours: [0, 0], groups: [0, 0], use: [0, 0] };
  const add = (key, has, same) => {
    if (has) count[key][0]++;
    if (has && same) count[key][1]++;
  };
  for (const [, now, old] of pairs) {
    if (!now) continue;
    add('storeys', facadeLevels(old.flag), facadeLevels(old.flag) === facadeLevels(now.flag));
    add('colours', facadeColour(old.flag) != null, facadeColour(old.flag) === facadeColour(now.flag));
    add('groups', groupOf(old.flag), groupOf(now.flag));
    add('use', true, old.use === now.use);
  }
  return count;
}

export function comparePacks(old, now) {
  const moved = intoFrameOf(old.graph, now.graph);
  const [before, after] = [layers(old), layers(now)];
  const streets = compareStreets(before.streets, after.streets, moved);
  const points = Object.fromEntries(
    Object.entries(before.points).map(([name, layer]) => [name, comparePoints(layer, after.points[name], moved)]),
  );
  return {
    streets,
    points,
    tables: compareTables(old.graph, now.graph, streets.partner),
    exact: compareHand(old, now),
    facades: compareFacades(points['building parts'].pairs),
  };
}

const share = (kept, all) => (all ? ((100 * kept) / all).toFixed(1) + ' %' : '-');
const line = (name, before, kept, extra = '') =>
  console.log(`| ${name} | ${before} | ${kept} | ${share(kept, before)} | ${extra} |`);

export function printComparison(id, { streets, points, tables, facades, exact }, examples) {
  console.log(`\n### ${id}\n\n| | before | kept | share | not found |\n|---|---:|---:|---:|---|`);
  const km = (m) => Number((m / 1000).toFixed(1));
  const gone = streets.lost.slice(0, examples).map(([name, m]) => `${name} ${Math.round(m)} m`);
  line('streets, km', km(streets.metres), km(streets.kept), gone.join(', '));
  line('same limit, km', km(streets.kept), km(streets.limit));
  line('same direction rule, km', km(streets.kept), km(streets.oneway));
  line('same road class, km', km(streets.kept), km(streets.kind));
  for (const { name, before, kept } of tables) if (before) line(`streets with ${name}`, before, kept);
  for (const [name, { before, kept, lost }] of Object.entries(points))
    if (before) line(name, before, kept, lost.slice(0, examples).map(rounded).join(', '));
  for (const [name, { before, kept, lost, shifted }] of Object.entries(exact))
    if (before) {
      const most = shifted.reduce((far, { by }) => Math.max(far, by), 0).toFixed(1);
      const extra = `${lost.length} missing, ${shifted.length} moved, at most ${most} m`;
      line(`${name}, same thing at the same place`, before, kept, lost.length + shifted.length ? extra : '');
    }
  for (const [name, [before, kept]] of Object.entries(facades)) line(`facades: ${name}`, before, kept);
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { dir: { type: 'string' }, examples: { type: 'string', default: '3' } },
  });
  if (!values.dir) throw new Error('Usage: node tools/compare_packs.js --dir=<joined pack> [pack ...]');
  const now = openPack(path.resolve(values.dir));
  const ids = positionals.length ? positionals : oldPacks(now.graph);
  for (const id of ids) printComparison(id, comparePacks(openPack(packDir(id)), now), Number(values.examples));
}
