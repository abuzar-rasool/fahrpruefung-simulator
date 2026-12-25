import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { speciesTable } from '../../js/core/cover.js';
import { WORLD_SIZE, cellFile } from '../../js/core/world-format.js';
import { WORLDS } from '../../js/data/cities.js';
import { roadIndex } from '../../js/render/stream-mesh.js';
import { workerDetail } from '../../js/render/world-detail.js';
import { buildingFiles, checkTiles, raisedLines } from '../helpers/tree-shapes.js';

const EDGE = 20;

const cellsAround = ({ box: [x0, x1, z0, z1] }) => {
  const cells = [];
  const at = (v) => Math.floor(v / WORLD_SIZE);
  for (let i = at(x0 - EDGE); i <= at(x1 + EDGE); i++)
    for (let j = at(z0 - EDGE); j <= at(z1 + EDGE); j++) cells.push(`${i},${j}`);
  return cells;
};

for (const { id } of WORLDS) {
  const dir = path.join(import.meta.dirname, '..', '..', 'public', 'worlds', id);
  const skip = !fs.existsSync(dir) && 'npm run maps does not fetch this map';
  test(`${id}: no tree of a map that loads in parts hangs over the lane of a raised road`, { skip }, () => {
    const { detail } = JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8'));
    const textOf = (cell) => fs.readFileSync(path.join(dir, cellFile(cell)), 'utf8');
    const roads = new Map();
    for (const cell of detail) {
      const text = textOf(cell);
      if (text.includes('"profile"')) for (const r of workerDetail(cell, text).roads) roads.set(r.i, r);
    }
    const lines = raisedLines([...roads.values()]);
    const near = new Set(lines.flatMap(cellsAround));
    const jobs = [];
    for (const cell of detail.filter((key) => near.has(key))) {
      const { roads, nodes, trees } = workerDetail(cell, textOf(cell));
      const [i, j] = cell.split(',').map((v) => v * 2);
      const index = roadIndex(roads, nodes);
      const species = speciesTable(trees);
      for (const key of [`${i},${j}`, `${i + 1},${j}`, `${i},${j + 1}`, `${i + 1},${j + 1}`])
        jobs.push({ key, keys: index.get(key), roads, nodes, species });
    }
    checkTiles(jobs, lines, buildingFiles(id));
  });
}
