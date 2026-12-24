import fs from 'node:fs';
import path from 'node:path';
import { addArea, areaFile, readFacts } from '../js/core/facts.js';

export const FACTS_LIMIT = 60000;
const AREA = 2048;
const AREA_FILE = /^facts_-?\d+_-?\d+\.json$/;
const TABLES = ['accidents', 'stops', 'crossings', 'places', 'traffic'];

function placeOf(row, fields, middles) {
  if (fields.includes('x')) return [row[fields.indexOf('x')], row[fields.indexOf('z')]];
  return middles[row[fields.indexOf('edge')]];
}

const middleOf = (graph) =>
  graph.edges.map(([a, b]) => [0, 1].map((axis) => (graph.nodes[a][axis] + graph.nodes[b][axis]) / 2));

export function splitFacts(facts, graph, limit = FACTS_LIMIT) {
  if (Buffer.byteLength(JSON.stringify(facts)) + 1 < limit) return { base: facts, areas: [] };
  const middles = middleOf(graph);
  const parts = new Map();
  const base = { ...facts };
  const trained = new Map(facts.scenes.rows.map((row, k) => [row[0], k]));
  for (const name of TABLES) {
    const { fields, rows } = facts[name];
    const kept = [];
    for (const [at, row] of rows.entries()) {
      if (name === 'accidents' && trained.has(at)) {
        kept[trained.get(at)] = row;
        continue;
      }
      const [i, j] = placeOf(row, fields, middles).map((v) => Math.floor(v / AREA));
      const key = i + ',' + j;
      if (!parts.has(key)) parts.set(key, { i, j, rows: Object.fromEntries(TABLES.map((t) => [t, []])) });
      parts.get(key).rows[name].push(row);
    }
    base[name] = { ...facts[name], rows: kept };
  }
  base.scenes = { ...facts.scenes, rows: facts.scenes.rows.map((row, k) => [k, ...row.slice(1)]) };
  const areas = [...parts.values()].sort((p, q) => p.i - q.i || p.j - q.j);
  base.areas = { size: AREA, files: areas.map(({ i, j }) => [i, j]) };
  return { base, areas };
}

export function writeFacts(dir, facts, graph) {
  for (const name of fs.readdirSync(dir)) if (AREA_FILE.test(name)) fs.rmSync(path.join(dir, name));
  const { base, areas } = splitFacts(facts, graph);
  const files = [['facts.json', base], ...areas.map((area) => [areaFile(area), area.rows])];
  return files.map(([name, content]) => {
    const text = JSON.stringify(content) + '\n';
    if (Buffer.byteLength(text) >= FACTS_LIMIT) throw new Error(`${name} has more than ${FACTS_LIMIT} bytes`);
    fs.writeFileSync(path.join(dir, name), text);
    return text;
  });
}

export function openFacts(dir, graph) {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  const facts = readFacts(fs.existsSync(path.join(dir, 'facts.json')) ? read('facts.json') : null, graph);
  for (const area of facts.areas?.left.splice(0) || [])
    if (!addArea(facts, read(areaFile(area)))) throw new Error('Unreadable street facts: ' + areaFile(area));
  return facts;
}
