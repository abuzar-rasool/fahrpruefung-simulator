import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../js/core/map.js';
import { fitTable, useFitTable } from '../js/core/kerbs.js';
import { CITY_GRAPH, useCity } from '../test/helpers/fingerprint.js';

export const CITY_FITS = path.join(path.dirname(CITY_GRAPH), 'fits.json');

const USAGE = `node tools/build_city_fits.js [write|check]
  Lays out the whole city (seed 1, city route) and computes the corner fit of every real junction, the same fit
  the game computes when it builds the kerbs (js/core/kerbs.js cornerFits). write stores them in
  public/towns/offenbach/v1/fits.json next to graph.json; the game loads the file with the graph and only fits a
  junction itself when the junction's geometry key differs (a seed pick, or a changed graph or layout).
  check counts how many junctions of the stored file still match the layout. Run write after build_city.js.`;

function build() {
  useFitTable(null);
  useCity(1);
  return fitTable(MAP.nodeList);
}

const command = process.argv[2] || 'write';
if (command === 'write') {
  const t0 = process.cpuUsage();
  const table = build();
  const text = JSON.stringify(table);
  fs.writeFileSync(CITY_FITS, text + '\n');
  console.log(
    `${Object.keys(table.fits).length} junctions, ${(text.length / 1024).toFixed(0)} KB, ` +
      `${Math.round(process.cpuUsage(t0).user / 1000)} ms CPU -> ${path.relative(process.cwd(), CITY_FITS)}`,
  );
} else if (command === 'check') {
  const stored = JSON.parse(fs.readFileSync(CITY_FITS, 'utf8'));
  const table = build();
  let same = 0;
  const off = [];
  for (const [id, row] of Object.entries(table.fits)) {
    const old = stored.fits[id];
    if (old && JSON.stringify(old) === JSON.stringify(row)) same++;
    else off.push(id);
  }
  console.log(`${same} of ${Object.keys(table.fits).length} junctions match; version ${stored.v === table.v}`);
  if (off.length) console.log('differ:', off.slice(0, 20).join(' '));
  process.exitCode = off.length || stored.v !== table.v ? 1 : 0;
} else console.log(USAGE);
