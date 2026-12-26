import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Session } from 'node:inspector';
import module, { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import workerThreads from 'node:worker_threads';

const ROOT = path.join(import.meta.dirname, '..');
const { readFileSync, readdirSync, statSync, writeFileSync } = fs;

export const MISSING = 'missing';
export const digest = (data) => crypto.createHash('sha256').update(data).digest('hex').slice(0, 24);
export const shortPath = (file) => {
  const inside = path.relative(ROOT, file);
  return inside.startsWith('..') || path.isAbsolute(inside) ? file : inside || '.';
};

export const rangesOf = (list) => [...list].map((text) => text.split('-').map(Number));
export const isCode = (file) => /^js\/(?!data\/).*\.js$/.test(file);

const orMissing = (read) => {
  try {
    return read();
  } catch {
    return MISSING;
  }
};
const kindOf = (s) => (s.isDirectory() ? 'folder' : `${s.isFile() ? 'file' : 'other'} ${s.size}`);
const READERS = {
  code: (file) => READERS.content(file),
  content: (file) => orMissing(() => digest(readFileSync(file))),
  names: (file) =>
    orMissing(() =>
      digest(
        readdirSync(file, { withFileTypes: true })
          .map((e) => `${e.name}|${e.isDirectory()}`)
          .sort()
          .join('\n'),
      ),
    ),
  kind: (file) => orMissing(() => kindOf(statSync(file))),
};
export const readInput = (kind, file) => READERS[kind](path.resolve(ROOT, file));
export const envInput = (name, env = process.env) => (env[name] === undefined ? MISSING : digest(env[name]));

function packageOf(file) {
  const at = file.lastIndexOf(`${path.sep}node_modules${path.sep}`);
  if (at < 0) return null;
  const parts = file.slice(at + 14).split(path.sep);
  return path.join(file.slice(0, at + 14), ...parts.slice(0, parts[0].startsWith('@') ? 2 : 1), 'package.json');
}

export function track(folder) {
  const inputs = new Map();
  const env = new Map();
  const uncertain = new Set();
  const own = new Set();
  let children = 0;
  let looking = false;
  let starting = false;

  const isOwn = (file) => {
    for (let f = file; ; f = path.dirname(f)) {
      if (own.has(f)) return true;
      if (f === path.dirname(f)) return false;
    }
  };
  const note = (kind, file, value) => {
    if (isOwn(file)) return;
    const key = `${kind} ${shortPath(file)}`;
    const now = value ?? READERS[kind](file);
    if (inputs.has(key) && inputs.get(key) !== now) uncertain.add(`${key} changed during the test`);
    inputs.set(key, now);
  };
  const pathOf = (target) => {
    if (typeof target === 'number' || (target && typeof target.fd === 'number')) return null;
    if (target instanceof URL) return fileURLToPath(target);
    return path.resolve(String(target));
  };
  const seen = (kind) => (target) => {
    const file = pathOf(target);
    if (file && !inputs.has(`${kind} ${shortPath(file)}`)) note(kind, file);
  };
  const seenTree = (target, inside = false) => {
    const file = pathOf(target);
    if (READERS.kind(file) !== 'folder') {
      if (inside) seen('content')(file);
      return;
    }
    seen('names')(file);
    for (const entry of readdirSync(file, { withFileTypes: true }))
      if (inside || entry.isDirectory()) seenTree(path.join(file, entry.name), inside);
  };
  const made = (target) => {
    const file = pathOf(target);
    if (file && READERS.kind(file) === MISSING) own.add(file);
    else if (file) seen('content')(file);
  };
  const writes = (flags) =>
    typeof flags === 'string' ? /[wa+]/.test(flags) : typeof flags === 'number' && flags !== 0;
  const opened = (target, flags) => (writes(flags) ? made(target) : seen('content')(target));
  const doubt = (what) => () => {
    if (!/node_modules.playwright/.test(new Error().stack)) uncertain.add(what);
  };

  const wrap = (object, name, before, after) => {
    const real = object[name];
    if (typeof real !== 'function') return;
    function wrapped(...args) {
      if (!looking) {
        looking = true;
        try {
          before?.(...args);
        } finally {
          looking = false;
        }
      }
      const result = real.apply(this, args);
      after?.(result);
      return result;
    }
    for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(real)))
      if (!['length', 'name', 'prototype'].includes(key)) Object.defineProperty(wrapped, key, d);
    object[name] = wrapped;
  };
  const wrapAll = (names, before, after) => {
    for (const name of names) {
      wrap(fs, name, before, after);
      wrap(fs, name + 'Sync', before, after);
      wrap(fs.promises, name, before, after);
    }
  };

  wrapAll(['readFile', 'createReadStream', 'openAsBlob', 'copyFile'], seen('content'));
  wrapAll(['stat', 'lstat', 'access', 'exists', 'realpath'], seen('kind'));
  wrapAll(['readdir', 'opendir'], (dir, options) => {
    if (options?.recursive) seenTree(dir);
    else seen('names')(dir);
  });
  wrapAll(['open'], opened);
  wrapAll(['writeFile', 'appendFile', 'createWriteStream', 'mkdir'], made);
  wrapAll(['copyFile', 'rename', 'symlink', 'link'], (from, to) => made(to));
  wrapAll(['mkdtemp'], null, (result) => {
    if (typeof result === 'string') own.add(path.resolve(result));
    else result?.then?.((dir) => own.add(path.resolve(dir)));
  });
  wrapAll(['cp'], (from, to) => {
    seenTree(from, true);
    made(to);
  });
  wrapAll(['glob', 'watch', 'watchFile', 'readlink', 'statfs'], doubt('reads files in a way that is not followed'));
  wrap(process, 'dlopen', (_, file) => seen('content')(file));

  const quietly = (name) => {
    const real = childProcess[name];
    childProcess[name] = (...args) => {
      starting = true;
      try {
        return real(...args);
      } finally {
        starting = false;
      }
    };
    const asPromise = promisify(real);
    childProcess[name][promisify.custom] = (...args) => {
      uncertain.add('starts another program');
      return asPromise(...args);
    };
  };
  const followed = (command, options) =>
    command === process.execPath && (!options?.env || options.env.NODE_OPTIONS === process.env.NODE_OPTIONS);
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync'])
    wrap(childProcess, name, (command, args, options) => {
      if (followed(command, Array.isArray(args) ? options : args)) children++;
      else doubt(`starts ${path.basename(String(command))}`)();
    });
  for (const name of ['exec', 'execSync', 'fork']) wrap(childProcess, name, doubt('starts another program'));
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) quietly(name);
  wrap(net.Socket.prototype, 'connect', doubt('uses the network'));
  workerThreads.Worker = class extends workerThreads.Worker {
    constructor(...args) {
      uncertain.add('starts a worker');
      super(...args);
    }
  };
  syncBuiltinESMExports();

  process.env = new Proxy(process.env, {
    get(target, name) {
      if (!starting && typeof name === 'string' && !name.startsWith('NODE_')) env.set(name, envInput(name, target));
      return target[name];
    },
  });

  const unseen = (run) => {
    const before = looking;
    looking = true;
    try {
      return run();
    } finally {
      looking = before;
    }
  };
  module.registerHooks({
    resolve: (name, context, next) => unseen(() => next(name, context)),
    load(url, context, next) {
      const result = unseen(() => next(url, context));
      if (url.startsWith('file:')) {
        const file = fileURLToPath(url);
        note(isCode(shortPath(file)) ? 'code' : 'content', file, result.source == null ? null : digest(result.source));
        const owner = packageOf(file);
        if (owner) seen('content')(owner);
      } else if (!url.startsWith('node:') && !module.isBuiltin(url)) uncertain.add('loads ' + url.slice(0, 40));
      return result;
    },
  });

  const session = new Session();
  session.connect();
  session.post('Profiler.enable');
  session.post('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
  const neverCalled = () => {
    const idle = {};
    session.post('Profiler.takePreciseCoverage', (error, { result }) => {
      for (const { url, functions } of result) {
        const file = url.startsWith('file:') ? shortPath(fileURLToPath(url)) : '';
        if (!isCode(file)) continue;
        const ranges = functions.map((fn) => fn.ranges[0]).filter((range) => !range.count);
        (idle[file] ??= []).push(ranges.map((range) => `${range.startOffset}-${range.endOffset}`));
      }
    });
    return idle;
  };

  process.on('exit', () => {
    const cpu = process.cpuUsage();
    const record = {
      inputs: Object.fromEntries(inputs),
      env: Object.fromEntries(env),
      idle: neverCalled(),
      uncertain: [...uncertain],
      children,
      cpu: (cpu.user + cpu.system) / 1e6,
      memory: Math.round(process.resourceUsage().maxRSS / 1024),
    };
    writeFileSync(path.join(folder, `${process.pid}.json`), JSON.stringify(record));
  });
}

if (process.env.GLOWLANE_TEST_INPUTS) track(process.env.GLOWLANE_TEST_INPUTS);
