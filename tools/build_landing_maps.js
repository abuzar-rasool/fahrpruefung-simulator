import fs from 'node:fs';
import path from 'node:path';
import { cityGraphPath, landingMaps } from './landing_map.js';

const ROOT = path.join(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'landing');

fs.mkdirSync(OUT, { recursive: true });
for (const [name, view] of Object.entries(landingMaps((id) => JSON.parse(fs.readFileSync(cityGraphPath(ROOT, id)))))) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, view);
  console.log(path.relative(ROOT, file), Math.round(view.length / 1024) + ' KB');
}
