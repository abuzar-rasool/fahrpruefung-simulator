import fs from 'node:fs';
import path from 'node:path';
import { overpassCached } from './build_city.js';
import { graphFile } from './build_city_buildings.js';
import { lanePlacements } from './city_placements.js';
import { CACHE, packDir } from './city_sources.js';

async function addPlacements(id) {
  const dir = packDir(id);
  const [graph, index] = ['graph.json', 'index.json'].map((name) => JSON.parse(fs.readFileSync(path.join(dir, name))));
  const known = graph.ways.filter(({ c }) => c === 'motorway');
  const query = `[out:json][timeout:60];way(id:${known.map((way) => way.id).join()});out tags;`;
  const { elements } = await overpassCached(query, path.join(CACHE, `placements-${id}.json`));
  const tagsOf = new Map(elements.map(({ id, tags }) => [id, tags]));
  const ways = known.map(({ id, p, lanes, turn }) => ({
    id,
    tags: { lanes, 'turn:lanes': turn, placement: tagsOf.get(id)?.placement },
    nodes: Array.from({ length: p.length / 2 }, (_, k) => ({ x: p[2 * k], z: p[2 * k + 1] })),
  }));
  const lanes = new Map(graph.lanes.map(([i, forward, back]) => [i, [forward, back]]));
  const edges = graph.edges.map(([, , kind, flags], i) => ({
    kind,
    ow: flags & 1,
    nl: lanes.get(i),
    ways: known.filter(({ on }) => on.includes(i)).map((way) => way.id),
  }));
  graph.placements = lanePlacements(ways, edges);
  fs.writeFileSync(path.join(dir, 'graph.json'), JSON.stringify(graph) + '\n');
  index.graph = graphFile(dir);
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index) + '\n');
  console.log(`${id}: ${graph.placements.length} of ${known.length} motorway ways beside the middle of their lanes`);
}

for (const id of process.argv.slice(2)) await addPlacements(id);
