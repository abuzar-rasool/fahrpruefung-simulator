import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GAME, serve } from '../test/helpers/browser.js';

const isFile = (file) => !!file && fs.existsSync(file) && fs.statSync(file).isFile();

export function worldFiles(pairs) {
  const mounts = pairs.flatMap(({ cells, pack }) => {
    const { id } = JSON.parse(fs.readFileSync(path.join(cells, 'world.json'), 'utf8')).graph;
    return [
      ['/worlds/' + id + '/', cells],
      ['/towns/' + id + '/v1/', pack],
    ];
  });
  const fileOf = (rel) => {
    const mount = mounts.find(([at]) => rel.startsWith(at));
    return mount && path.join(mount[1], path.normalize('/' + rel.slice(mount[0].length)));
  };
  return { has: (rel) => isFile(fileOf(rel)), get: (rel) => fs.readFileSync(fileOf(rel)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string', default: '0' }, dist: { type: 'string' } },
  });
  if (!positionals.length || positionals.length % 2)
    throw new Error('npm run build, then: node tools/world_server.js [--port N] [--dist DIR] WORLD PACK …');
  const pairs = positionals.flatMap((cells, i) => (i % 2 ? [] : { cells, pack: positionals[i + 1] }));
  const { url } = await serve(
    values.dist && path.resolve(values.dist),
    'no-cache',
    worldFiles(pairs),
    Number(values.port),
  );
  console.log(`${url}${GAME}?worlds`);
}
