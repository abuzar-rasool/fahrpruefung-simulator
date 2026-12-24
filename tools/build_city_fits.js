import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CITIES } from '../js/data/cities.js';
import { readFacts } from '../js/core/facts.js';
import { MAP, buildMap, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { fitTable, useFitTable } from '../js/core/kerbs.js';
import { mulberry32, setRng } from '../js/core/util.js';
import { packDir } from './city_sources.js';

const SEED = 1;
export const fitsPath = (id) => path.join(packDir(id), 'fits.json');

const USAGE = `node tools/build_city_fits.js [write|check] [cityId ...]
  Lays out every registered city (or the named city IDs) and computes the corner fit of every real junction,
  the same fit the game computes when it builds the kerbs (js/core/kerbs.js cornerFits). write stores them in
  public/towns/<id>/v<version>/fits.json next to graph.json; the game loads the file with the graph and only fits a
  junction itself when the junction's geometry key differs (a seed pick, or a changed graph or layout).
  check counts how many junctions of each stored file still match the layout. Run write after build_city.js or build_districts.js.`;

export function layOut(dir, id) {
  const graph = JSON.parse(fs.readFileSync(path.join(dir, 'graph.json'), 'utf8'));
  const factsFile = path.join(dir, 'facts.json');
  const facts = fs.existsSync(factsFile) ? JSON.parse(fs.readFileSync(factsFile, 'utf8')) : null;
  setCityGraph(graph, facts ? readFacts(facts, graph) : null);
  setRng(mulberry32(SEED * 7919));
  Object.assign(MAP, { town: id, city: true, cityOnly: true, seed: SEED, built: false });
  if (graph.areas) buildMap();
  else if (!buildPieceMap(SEED)) throw new Error('Could not build district map: ' + id);
}

function build(dir, id) {
  useFitTable(null);
  try {
    layOut(dir, id);
    return fitTable(MAP.nodeList);
  } finally {
    Object.assign(MAP, { town: undefined, city: false, built: false });
  }
}

export function writeFits(dir, id) {
  const t0 = process.cpuUsage();
  const table = build(dir, id);
  const text = JSON.stringify(table);
  const out = path.join(dir, 'fits.json');
  fs.writeFileSync(out, text + '\n');
  console.log(
    `${id}: ${Object.keys(table.fits).length} junctions, ${(text.length / 1024).toFixed(0)} KB, ` +
      `${Math.round(process.cpuUsage(t0).user / 1000)} ms CPU -> ${path.relative(process.cwd(), out)}`,
  );
}

function selectedCities(names) {
  if (!names.length) return CITIES;
  return names.map((id) => {
    const city = CITIES.find((c) => c.id === id);
    if (!city) throw new Error('Unknown city: ' + id);
    return city;
  });
}

function main() {
  const command = process.argv[2] || 'write';
  const targets = selectedCities(process.argv.slice(3));
  if (command === 'write') {
    for (const { id } of targets) writeFits(packDir(id), id);
  } else if (command === 'check') {
    let failed = false;
    for (const city of targets) {
      const file = fitsPath(city.id);
      if (!fs.existsSync(file)) {
        console.log(`${city.id}: missing ${path.relative(process.cwd(), file)}`);
        failed = true;
        continue;
      }
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      const table = build(packDir(city.id), city.id);
      let same = 0;
      const off = [];
      for (const [id, row] of Object.entries(table.fits)) {
        const old = stored.fits[id];
        if (old && JSON.stringify(old) === JSON.stringify(row)) same++;
        else off.push(id);
      }
      console.log(
        `${city.id}: ${same} of ${Object.keys(table.fits).length} junctions match; version ${stored.v === table.v}`,
      );
      if (off.length) console.log(`  differ: ${off.slice(0, 20).join(' ')}`);
      if (off.length || stored.v !== table.v) failed = true;
    }
    if (failed) process.exitCode = 1;
  } else console.log(USAGE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
