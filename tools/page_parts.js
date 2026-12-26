import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { functionsIn, neverRan } from './code_parts.js';
import { digest, isCode, rangesOf, shortPath } from './test_inputs.js';

const ROOT = path.join(import.meta.dirname, '..');
const BUILD_FILES = [
  'package.json',
  'package-lock.json',
  'vite.config.js',
  'tools/make_dist.sh',
  'tools/pack_maps.js',
  'tools/maps.js',
];
const VERSION_FILE = 'js/app/usage.js';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const inProject = (id) => {
  const file = shortPath(id.replace(/\?.*$/, ''));
  return id.includes('\0') || path.isAbsolute(file) || file.startsWith('node_modules') ? null : file;
};
const styleSheets = () => fs.readdirSync(path.join(ROOT, 'css'), { recursive: true }).map((name) => `css/${name}`);

export function segmentsOf(mappings) {
  const segments = [];
  const state = [0, 0, 0, 0, 0];
  mappings.split(';').forEach((line, row) => {
    state[0] = 0;
    for (const text of line.split(',').filter(Boolean)) {
      let value = 0;
      let shift = 0;
      let field = 0;
      for (const letter of text) {
        const digit = LETTERS.indexOf(letter);
        value += (digit & 31) << shift;
        shift += 5;
        if (digit & 32) continue;
        state[field++] += value & 1 ? -(value >> 1) : value >> 1;
        value = shift = 0;
      }
      if (field > 3) segments.push({ row, column: state[0], source: state[1], from: [state[2], state[3]] });
    }
  });
  return segments;
}

function offsets(text) {
  const rows = [0];
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) rows.push(at + 1);
  return (row, column) => rows[row] + column;
}

export function innermost(functions) {
  const edges = functions.flatMap((fn) => [
    [fn.start, 1, fn],
    [fn.end, 0, fn],
  ]);
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[1] ? b[2].end - a[2].end : b[2].start - a[2].start));
  const places = [];
  const holders = [];
  const open = [];
  for (const [at, starts, fn] of edges) {
    if (starts) open.push(fn);
    else open.splice(open.lastIndexOf(fn), 1);
    places.push(at);
    holders.push(open.at(-1) ?? null);
  }
  return (offset) => {
    let low = 0;
    let high = places.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (places[middle] <= offset) low = middle + 1;
      else high = middle;
    }
    return low ? holders[low - 1] : null;
  };
}

export function sourceMapper({ code, map, folder }) {
  const { functions } = functionsIn(code);
  const holderOf = innermost(functions);
  const place = offsets(code);
  const sources = map.sources.map((name, i) => {
    const file = inProject(path.resolve(folder, name));
    if (!file || !isCode(file)) return null;
    const text = map.sourcesContent[i];
    const own = functionsIn(text).functions;
    return { file, text, functions: own, holderOf: innermost(own), place: offsets(text), pieces: new Map() };
  });
  for (const { row, column, source, from } of segmentsOf(map.mappings)) {
    const origin = sources[source];
    const fn = origin?.holderOf(origin.place(...from));
    if (!fn) continue;
    if (!origin.pieces.has(fn)) origin.pieces.set(fn, new Set());
    origin.pieces.get(fn).add(holderOf(place(row, column)));
  }
  return (runs) => {
    const idle = runs.map((ranges) => neverRan(functions, ranges)).reduce((a, b) => a.intersection(b));
    return new Map(
      sources
        .filter(Boolean)
        .map(({ file, pieces }) => [
          file,
          new Set([...pieces].filter(([, inside]) => [...inside].every((fn) => idle.has(fn))).map(([fn]) => fn.id)),
        ]),
    );
  };
}

export async function builtFiles() {
  const files = new Map();
  const folder = path.join(ROOT, 'dist', 'assets');
  const notes = {
    name: 'files-of-each-part',
    generateBundle(_, bundle) {
      const follow = (ids) => {
        const all = new Set(ids);
        for (const id of all) for (const next of this.getModuleInfo(id)?.importedIds ?? []) all.add(next);
        return [...new Set([...all].map(inProject).filter(Boolean))];
      };
      for (const part of Object.values(bundle)) {
        const name = `dist/${part.fileName}`;
        if (part.type === 'asset')
          files.set(
            name,
            files.get(name) ?? { from: (part.originalFileNames ?? []).map((id) => inProject(path.resolve(ROOT, id))) },
          );
        else
          files.set(name, {
            code: part.code,
            map: part.map,
            folder,
            own: part.moduleIds.map(inProject).filter(Boolean),
            all: follow(part.moduleIds),
          });
      }
    },
  };
  const { output } = await build({
    root: ROOT,
    logLevel: 'error',
    plugins: [{ ...notes, enforce: 'post' }],
    worker: { plugins: () => [notes] },
    build: { write: false, sourcemap: 'hidden' },
  });
  for (const { fileName, type, code, map } of output)
    if (type === 'chunk') Object.assign(files.get(`dist/${fileName}`), { code, map });
  return files;
}

function sourcesOf(file, part) {
  const name = file.slice('dist/'.length);
  if (part?.own) {
    const code = part.own.map((own) => [isCode(own) ? 'code' : 'content', own]);
    return [...code, ...part.all.map((other) => ['content', other])];
  }
  const contents = (list) => list.map((source) => ['content', source]);
  if (name.endsWith('.css')) return contents(styleSheets());
  if (part?.from.length && part.from.every(Boolean)) return contents([...part.from, VERSION_FILE]);
  if (name !== 'sw.js' && fs.existsSync(path.join(ROOT, 'public', name))) return contents([`public/${name}`]);
  return null;
}

export function pageInputs(pass, pages, built) {
  const inputs = Object.fromEntries(BUILD_FILES.map((file) => [`content ${file}`, digestOf(file)]));
  const uncertain = [...pass.uncertain, ...pages.flatMap((page) => page.uncertain)];
  if (!pages.length) uncertain.push('opens no page that is followed');
  const idle = { ...pass.idle };
  const loaded = [];
  for (const [input, value] of Object.entries(pass.inputs)) {
    const [, kind, file] = input.match(/^(\S+) (.*)$/);
    if (file.startsWith('node_modules/') || path.isAbsolute(file)) continue;
    if (!/^dist(\/|$)/.test(file)) inputs[input] = value;
    else if (kind === 'content') loaded.push(file);
    else if (kind === 'names') uncertain.push(`lists the folder ${file}`);
  }
  const inParts = new Set(loaded.flatMap((file) => built.get(file)?.own ?? []));
  for (const file of loaded) {
    const part = built.get(file);
    const sources = sourcesOf(file, part);
    if (part?.code && digest(part.code) !== pass.inputs[`content ${file}`])
      uncertain.push(`reads another build of ${file}`);
    if (!sources) uncertain.push(`reads ${file}, which has no single source`);
    for (const [kind, source] of sources ?? [])
      if (kind === 'code' || !inParts.has(source) || !part?.own || part.own.includes(source))
        inputs[`${kind} ${source}`] ??= digestOf(source);
    const own = part?.own?.filter(isCode) ?? [];
    const runs = pages.flatMap((page) => page.scripts.filter((script) => `dist${script.file}` === file));
    const found =
      own.length && runs.length && (part.mapper ??= sourceMapper(part))(runs.map((run) => rangesOf(run.idle)));
    for (const source of own) {
      const here = (found && found.get(source)) || new Set();
      idle[source] = idle[source] ? idle[source].intersection(here) : here;
    }
  }
  return { ...pass, inputs, idle, uncertain, env: {} };
}

const known = new Map();
function digestOf(file) {
  if (!known.has(file)) known.set(file, digest(fs.readFileSync(path.join(ROOT, file))));
  return known.get(file);
}
