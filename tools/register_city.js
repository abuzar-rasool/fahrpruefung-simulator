import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import prettier from 'prettier';
import { latLonAt, pointAt } from '../js/core/geo.js';
import { MAP, buildPieceMap, setCityGraph } from '../js/core/map.js';
import { hyp } from '../js/core/util.js';
import { CITY_BY_ID } from '../js/data/cities.js';
import { JUNCTIONS } from '../js/data/hotspots.js';
import { roamSpot } from '../js/sim/roam.js';
import { isTrainedJunction } from '../js/sim/spots.js';
import { useTown } from '../test/helpers/district.js';
import { openPack } from './city_check.js';
import { keepJunction, pickJunctions } from './city_junctions.js';
import { RECORDS, ROOT, cityRecord, packDir, sourcesOf } from './city_sources.js';
import { shortName, stateNumber } from './new_city.js';

const listOf = (parts, and) => [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(` ${and} `);

export function linesOf({ whole, land, tram, autobahn }) {
  const de = [whole ? 'Ganze Stadt' : 'Rund um die Prüfstelle'];
  const en = [whole ? 'Whole city' : 'Around the test centre'];
  if (land) {
    de.push('Landstraßen');
    en.push('country roads');
  }
  if (tram) {
    de.push('Straßenbahnen');
    en.push('trams');
  }
  if (autobahn) {
    de.push(`die ${autobahn}`);
    en.push(`the ${autobahn}`);
  }
  return { lineDe: listOf(de, 'und'), lineEn: listOf(en, 'and') };
}

export function buildMapOf({ id, seed = 7 }, dir) {
  const { graph, facts } = openPack(dir);
  setCityGraph(graph, facts);
  Object.assign(MAP, { town: id, city: true, cityOnly: !graph.areas, built: false, route: [] });
  buildPieceMap(seed);
  return graph;
}

export function describeCity(record, graph) {
  const { id, name, nameEn = name } = record;
  return {
    id,
    city: id,
    pick: id + '-city',
    version: 1,
    profile: graph.areas ? 'exam' : 'district',
    de: name,
    en: nameEn,
    fits: true,
    ...(graph.houses ? { houses: true } : {}),
    mockTest: true,
    autobahn: !!MAP.role.abEntry,
    plates: record.plates || [],
  };
}

const rounded = (at) => at.map((degree) => Number(degree.toFixed(5)));

export function calmStart(M, { x, z }) {
  const streets = M.edgeList
    .filter((e) => e.kind === 'zone')
    .map((e) => ({ id: e.id, ...e.poly.at(e.poly.len / 2) }))
    .sort((a, b) => hyp(a.x - x, a.z - z) - hyp(b.x - x, b.z - z));
  for (const street of streets) {
    const spot = roamSpot(M, street.x, street.z);
    if (spot?.turnable && M.edges[spot.edgeId].kind === 'zone') return { x: street.x, z: street.z };
  }
  throw new Error('No calm street in a 30 zone was found for free roam');
}

export function describePlaces({ id, name, nameEn = name, relation, state, lat, lon, start }, graph) {
  const whole = !!relation;
  const calm = calmStart(MAP, pointAt(graph.geo, [lat, lon]));
  const names = { shortDe: shortName(name), shortEn: shortName(nameEn) };
  return {
    city: { id, area: id, state: stateNumber(state), ...names, de: name, en: nameEn },
    places: [
      {
        id: 'test-' + id,
        city: id,
        pack: id,
        at: rounded([start.lat, start.lon]),
        testCentre: true,
        de: 'Prüfstelle ' + names.shortDe,
        en: names.shortEn + ' test centre',
        ...linesOf({
          whole,
          land: MAP.edgeList.some((e) => e.kind === 'land'),
          tram: !!graph.tram?.length,
          autobahn: MAP.role.abEntry && MAP.ab.ref !== 'Autobahn' ? MAP.ab.ref : null,
        }),
      },
      {
        id: id + '-start',
        city: id,
        pack: id,
        at: rounded(latLonAt(graph.geo, calm)),
        testCentre: false,
        start: true,
        de: names.shortDe,
        en: names.shortEn,
      },
    ],
  };
}

export function addBefore(text, marker, addition, file) {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`${file} has changed: "${marker.trim()}" is missing`);
  return text.slice(0, at) + addition + text.slice(at);
}

const entry = (id, value) => `  ${JSON.stringify(id)}: ${JSON.stringify(value)},\n`;

const row = (value) => `  ${JSON.stringify(value)},\n`;

export const addToCities = (text, city) => addBefore(text, '];\n\nexport const WORLDS', row(city), 'js/data/cities.js');

export function addToPlaces(text, { city, places }) {
  const file = 'js/data/places.js';
  const area = { id: city.area, connected: false };
  const withArea = text.replace(/,?\s*\];(?=\n\nexport const PLACE_CITIES)/, `,\n${row(area)}];`);
  const withCity = addBefore(withArea, '];\n\nexport const PLACES', row(city), file);
  return addBefore(withCity, '];\n\nexport const AREA_BY_ID', places.map(row).join(''), file);
}

export const addToJunctions = (text, id, junctions) =>
  addBefore(text, '};\n\nexport const PATTERN_HINTS', entry(id, junctions), 'js/data/hotspots.js');

export function setJunctions(text, id, junctions) {
  const old = new RegExp(`^  '?${id}'?: \\[\\n[^]*?^  \\],\\n`, 'm');
  return old.test(text) ? text.replace(old, () => entry(id, junctions)) : addToJunctions(text, id, junctions);
}

export const addToBoot = (text, id, name) => {
  const start = text.indexOf('const REAL = {');
  const end = addBefore(text.slice(start), '  };\n', '  ' + entry(id, name).trim() + '\n', 'public/boot.js');
  return text.slice(0, start) + end;
};

export const addToForm = (text, name) =>
  addBefore(text, '        - Generated or other practice town', `        - ${name} – whole city\n`, 'the issue form');

export const addToReadme = (text, name) =>
  text.replace(/^(You drive in .*?)(,)? and (\*\*[^*]+\*\*(?: \([^)]*\))?\.)/m, `$1, **${name}** (whole city) and $3`);

export const addToCredits = (text, id, name, credits) =>
  addBefore(
    text,
    '\n## Start page',
    `- ${name} (\`public/towns/${id}/v1/\`): street network and land cover © OpenStreetMap contributors (ODbL 1.0). ${credits.map((c) => c.replace(/[. ]*$/, '.')).join(' ')}\n`,
    'docs/CREDITS.md',
  );

const FORMS = ['bug_report.yml', 'false_fault.yml'].map((name) => path.join('.github', 'ISSUE_TEMPLATE', name));

async function change(file, edit) {
  const at = path.join(ROOT, file);
  const old = fs.readFileSync(at, 'utf8');
  const text = edit(old);
  if (text === old) throw new Error(`${file} was not changed. Its form is new: repair tools/register_city.js`);
  const options = { ...(await prettier.resolveConfig(at)), filepath: at };
  fs.writeFileSync(at, file.endsWith('.js') ? await prettier.format(text, options) : text);
  console.log(`  ${file}`);
}

const run = (...args) => execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });

async function junctionsOnMap(id) {
  console.log('practice junctions');
  useTown(id, 7);
  const { hazards } = openPack(packDir(id)).facts;
  const old = JUNCTIONS[id] || [];
  const kept = old.map((junction) => keepJunction(hazards, junction)).filter(Boolean);
  const allKept = old.length > 0 && kept.length === old.length;
  const junctions = allKept ? kept : pickJunctions(hazards, console.log, kept);
  const changed = JSON.stringify(junctions) !== JSON.stringify(old);
  if (changed) await change('js/data/hotspots.js', (text) => setJunctions(text, id, junctions));
  const described = junctions.every((junction) => hazards.find((h) => isTrainedJunction(h, junction))?.scene);
  if (changed || !described) run('tools/build_street_facts.js', id, '--offline');
}

export async function registerCity(id, { manifest = RECORDS, picture = true } = {}) {
  const record = cityRecord(id, manifest);
  const { name } = record;
  if (!CITY_BY_ID[id]) {
    const graph = buildMapOf(record, packDir(id));
    const city = describeCity(record, graph);
    const places = describePlaces(record, graph);
    const { buildings, aerial, trees } = sourcesOf(record);
    const credits = [buildings?.credit, aerial?.credit, trees?.credit].filter(Boolean);
    console.log('register');
    await change('js/data/cities.js', (text) => addToCities(text, city));
    await change('js/data/places.js', (text) => addToPlaces(text, places));
    await change('public/boot.js', (text) => addToBoot(text, id, name));
    for (const form of FORMS) await change(form, (text) => addToForm(text, name));
    await change('README.md', (text) => addToReadme(text, name));
    await change(path.join('docs', 'CREDITS.md'), (text) => addToCredits(text, id, name, credits));
  }
  await junctionsOnMap(id);
  if (manifest === RECORDS && sourcesOf(record).buildings) run('tools/remove_bridges.js', id);
  if (!CITY_BY_ID[id]) run('tools/build_exam_areas.js');
  const proof = path.join(ROOT, 'test', 'integration', `junctions-${id}.test.js`);
  if (!fs.existsSync(proof))
    fs.writeFileSync(
      proof,
      `import { junctionTests } from '../helpers/junctions.js';\n\njunctionTests(${JSON.stringify(id).replaceAll('"', "'")});\n`,
    );
  if (picture && !fs.existsSync(path.join(ROOT, 'public', 'brand', `place-${id}.webp`))) {
    console.log('picture');
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
    run('tools/build_place_pics.js', '--only', id);
  }
  run('--input-type=module', '-e', REPORT, id);
}

const REPORT = `
const { checkRegistration } = await import('./tools/city_check.js');
const id = process.argv[1];
const { problems } = checkRegistration(id);
console.log(problems.length ? 'Still to do before npm test passes:' : id + ' is registered completely. Now run npm test');
for (const problem of problems) console.log('  ' + problem);
`;

if (import.meta.url === 'file://' + process.argv[1]) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { manifest: { type: 'string' }, 'no-picture': { type: 'boolean' } },
  });
  if (positionals.length !== 1) throw new Error('Usage: npm run city:register -- <id> [--no-picture]');
  await registerCity(positionals[0], { manifest: values.manifest, picture: !values['no-picture'] });
}
