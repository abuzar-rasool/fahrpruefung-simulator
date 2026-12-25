import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../js/data/cities.js';
import { writeFits } from './build_city_fits.js';
import { writeBays } from './city_bays.js';
import { groundCover } from './build_ground_cover.js';
import { houseSources, writeFronts } from './build_house_fronts.js';
import { buildFacts } from './build_street_facts.js';
import { resultOf } from './city_result.js';
import { ROOT, isPackFile, sourcesOf } from './city_sources.js';
import { buildPack } from './generate_city.js';
import { isSame, rawEntries, rawFile, readList, sumOf, watchReads, writeList } from './raw_inputs.js';

const NO_NEED = { startConfirmed: undefined, startSource: undefined, plates: undefined };
const LATER_CHECKS = ['tools/city_check.js', 'tools/city_result.js', 'tools/city_look.js', 'js/data/cities.js'];
const TILES = /^t_-?\d+_-?\d+\.bin$/;
const STREETS = /^graph\.json$/;
const WITH_FACTS = /^(graph|facts[-_\d]*)\.json$/;
const MAP_AND_TILES = new RegExp(`^(graph|index)\\.json$|${TILES.source}`);

export function checkCity({ dir, record }, result = resultOf) {
  const cells = path.join(dir, 'cells');
  const beside = `${dir}-cells`;
  const made = fs.existsSync(cells);
  if (made) fs.renameSync(cells, beside);
  const found = result(record.id, { dir, cells: made ? beside : undefined });
  if (made) fs.renameSync(beside, cells);
  if (record.cities && !made) found.notes.push('the cells of the map are not in this check');
  const problems = found.faults.map(({ what, todo }) => `${what}. ${todo}`);
  writeList(path.join(dir, 'check.json'), { ...found, problems });
}

export function runTool(file, ...args) {
  const { status, stderr } = spawnSync(process.execPath, [file, ...args], {
    stdio: ['ignore', 'inherit', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 1 << 30,
  });
  process.stderr.write(stderr || '');
  if (status === 0) return;
  const why = (stderr || '').split('\n').find((line) => /^\w*Error\b.*: /.test(line)) || `exit code ${status}`;
  throw new Error(`${path.basename(file)}: ${why}`);
}

function makeCells({ dir }) {
  const [graph, cells] = ['graph.json', 'cells'].map((name) => path.join(dir, name));
  for (const tool of ['split_world.js', 'check_world.js']) runTool(path.join(ROOT, 'tools', tool), graph, cells);
}

export const STEPS = [
  {
    name: 'map',
    code: ['tools/build_districts.js'],
    codeOf: ({ id }) => (id === 'offenbach' ? ['tools/generate_city.js'] : []),
    run: ({ record, dir, offline }) => buildPack(record, dir, { offline }),
  },
  {
    name: 'facts',
    needs: ['map'],
    reads: STREETS,
    code: ['tools/build_street_facts.js'],
    also: () => CITIES.map(({ id }) => id),
    run: ({ record, dir, offline }) => buildFacts(record, dir, { offline }),
  },
  {
    name: 'kerbs',
    needs: ['map', 'facts'],
    reads: WITH_FACTS,
    code: ['tools/build_city_fits.js'],
    run: ({ record, dir }) => writeFits(dir, record.id),
  },
  {
    name: 'bays',
    needs: ['map', 'facts'],
    reads: new RegExp(`${WITH_FACTS.source}|${TILES.source}`),
    code: ['tools/city_bays.js'],
    run: ({ record, dir }) => writeBays(dir, record.id),
  },
  {
    name: 'ground',
    needs: ['map'],
    reads: MAP_AND_TILES,
    code: ['tools/build_ground_cover.js'],
    when: (record) => !!sourcesOf(record).aerial,
    run: ({ record, dir, offline }) => groundCover(dir, record, offline),
  },
  {
    name: 'fronts',
    needs: ['map', 'ground'],
    reads: MAP_AND_TILES,
    code: ['tools/build_house_fronts.js'],
    when: (record) => houseSources(record).length > 0,
    also: houseSources,
    run: ({ record, dir }) => writeFronts(dir, record),
  },
];

const PACK_STEPS = STEPS.map(({ name }) => name);
const AFTER_THE_BUILD = [
  {
    name: 'cells',
    needs: PACK_STEPS,
    code: ['tools/split_world.js', 'tools/check_world.js'],
    when: ({ cities }) => !!cities,
    run: makeCells,
  },
  {
    name: 'check',
    needs: [...PACK_STEPS, 'cells'],
    code: ['tools/city_result.js', 'tools/city_steps.js'],
    leaveOut: ['js/data/cities.js'],
    wholeRecord: true,
    run: (ctx) => checkCity(ctx),
  },
];

export const packSteps = (record) => STEPS.filter(({ when }) => !when || when(record));
export const stepsNamed = (names, record) =>
  [...packSteps(record), ...AFTER_THE_BUILD.filter(({ when }) => !when || when(record))].filter(({ name }) =>
    names.includes(name),
  );

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.[^'"]+)['"]/g;
export function modulesOf(entries, leaveOut = LATER_CHECKS, root = ROOT) {
  const found = new Set();
  const open = entries.map((name) => path.join(root, name));
  while (open.length) {
    const file = open.pop();
    if (found.has(file) || leaveOut.includes(path.relative(root, file).split(path.sep).join('/'))) continue;
    found.add(file);
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(IMPORT))
      open.push(path.resolve(path.dirname(file), target));
  }
  return [...found].sort();
}

const shaOf = (...texts) => texts.reduce((sum, text) => sum.update(text), createHash('sha256')).digest('hex');
const folderOf = (work, name) => path.join(work, 'steps', name);
export const doneIn = (work, name) => readList(path.join(folderOf(work, name), 'done.json'));

function filesOf(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(base, entry.name);
    return entry.isDirectory() ? filesOf(dir, name) : [name];
  });
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE);
}

function madeBy(work, names, reads = null) {
  const made = new Map();
  for (const name of [...PACK_STEPS, 'cells'].filter((step) => names.includes(step)))
    for (const [file, sha256] of Object.entries(doneIn(work, name)?.files || {}))
      if (!reads || reads.test(file)) made.set(file, { sha256, from: path.join(folderOf(work, name), 'files', file) });
  return made;
}

function basisOf(step, record, made) {
  const { code = [], codeOf = () => [], leaveOut, also = () => null, wholeRecord } = step;
  const modules = modulesOf([...code, ...codeOf(record)], leaveOut);
  return {
    tool: shaOf(...modules.flatMap((file) => [path.relative(ROOT, file), fs.readFileSync(file)])),
    record: shaOf(JSON.stringify([wholeRecord ? record : { ...record, ...NO_NEED }, also(record)])),
    computer: `${process.arch}, Node.js ${process.versions.node.split('.')[0]}`,
    files: Object.fromEntries([...made].map(([name, { sha256 }]) => [name, sha256]).sort()),
  };
}

const firstOther = (old, now) =>
  [...new Set([...Object.keys(old), ...Object.keys(now)])].find((name) => old[name] !== now[name]);

async function reason(done, basis) {
  if (!done) return 'new';
  for (const [part, text] of [
    ['tool', 'its tool changed'],
    ['record', 'the record of the city changed'],
    ['computer', 'another kind of computer'],
  ])
    if (done.basis[part] !== basis[part]) return text;
  const file = firstOther(done.basis.files, basis.files);
  if (file) return `${file} changed`;
  const own = Object.entries(done.own).find(([name, sha256]) => sumOf(path.join(ROOT, name)) !== sha256);
  if (own) return `${own[0]} changed`;
  for (const entry of done.raw) if (!(await isSame(entry))) return `the raw file ${entry.name} changed`;
  return null;
}

export async function whyAgain(step, { record, work, fresh = false }) {
  if (fresh) return 'everything again';
  return reason(doneIn(work, step.name), basisOf(step, record, madeBy(work, step.needs || [], step.reads)));
}

async function runStep(step, ctx, watch) {
  const { record, work } = ctx;
  const made = madeBy(work, step.needs || [], step.reads);
  const basis = basisOf(step, record, made);
  const dir = path.join(work, 'stage', record.id);
  const folder = folderOf(work, step.name);
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  fs.rmSync(path.join(folder, 'done.json'), { force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, { from }] of made) copy(from, path.join(dir, name));
  const began = Date.now();
  watch.take();
  await step.run({ ...ctx, dir });
  const { raw, own } = watch.take();
  const now = filesOf(dir);
  const lost = [...made.keys()].filter((name) => !now.includes(name));
  if (lost.length) throw new Error(`The step ${step.name} removed ${lost.join(', ')}`);
  const files = Object.fromEntries(
    now.map((name) => [name, sumOf(path.join(dir, name))]).filter(([name, sum]) => made.get(name)?.sha256 !== sum),
  );
  fs.rmSync(path.join(folder, 'files'), { recursive: true, force: true });
  for (const name of Object.keys(files)) copy(path.join(dir, name), path.join(folder, 'files', name));
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  const seconds = Math.round((Date.now() - began) / 1000);
  writeList(path.join(folder, 'done.json'), { basis, files, raw: await rawEntries(raw), own, seconds });
  return seconds;
}

export async function runSteps(steps, { log = console.log, ...ctx }) {
  const ran = [];
  const watch = watchReads(ctx.work);
  try {
    for (const step of steps) {
      const why = await whyAgain(step, ctx);
      if (!why) {
        log(`${step.name}: already done`);
        continue;
      }
      log(`${step.name} (${why})`);
      const known = doneIn(ctx.work, step.name)?.raw || [];
      const seconds = await runStep(step, ctx, watch).catch((error) => {
        throw Object.assign(error, { step: step.name, ran });
      });
      const gb = (process.resourceUsage().maxRSS / 1e6).toFixed(1);
      log(`${step.name}: ${seconds} s, peak memory so far ${gb} GB`);
      ran.push({ name: step.name, why, seconds, known });
    }
  } finally {
    watch.stop();
  }
  return ran;
}

export function assemble(record, work, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const made = madeBy(
    work,
    packSteps(record).map(({ name }) => name),
  );
  for (const [name, { from }] of made) copy(from, path.join(dir, name));
  return [...made.keys()].filter(isPackFile).length;
}

export const rawOf = (work, steps) => steps.flatMap(({ name }) => doneIn(work, name)?.raw || []);
export const rawPaths = (work, steps) => [...new Set(rawOf(work, steps).map(({ name }) => rawFile(name)))];
