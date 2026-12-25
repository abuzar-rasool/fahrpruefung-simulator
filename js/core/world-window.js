import { decodeCell, prepareView, retainCells, runSlice } from './world-cells.js';
import { WORLD_SIZE, WORLD_VERSION, testNumber } from './world-format.js';

export const WINDOW = { step: 96, load: 1216, ahead: 480, drop: 1728, parallel: 6 };
const SHARE = { least: 1.5, most: 40, ofPicture: 0.1 };
export const workTime = (sincePicture, standing) =>
  standing ? SHARE.most : Math.min(SHARE.most, Math.max(SHARE.least, sincePicture * SHARE.ofPicture));
const distance = (x, z, i, j) =>
  Math.hypot(
    Math.max(i * WORLD_SIZE - x, 0, x - (i + 1) * WORLD_SIZE),
    Math.max(j * WORLD_SIZE - z, 0, z - (j + 1) * WORLD_SIZE),
  );
const moved = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

export function worldWindow(world, read, { pins = null, change = null } = {}) {
  if (world.version !== WORLD_VERSION || world.size !== WORLD_SIZE || !world.revision)
    throw new Error('Unsupported world format');
  const available = new Set(world.keys);
  let current = null;
  let next = null;
  let anchor = null;
  let exam = null;
  let seed = world.seed;
  function choose(p, jump) {
    const keys = new Map();
    const h = p.h ?? 0;
    const dx = Math.cos(h) * WINDOW.ahead;
    const dz = Math.sin(h) * WINDOW.ahead;
    const reach = WINDOW.load + WINDOW.ahead;
    for (let i = Math.floor((p.x - reach) / WORLD_SIZE); i <= Math.floor((p.x + reach) / WORLD_SIZE); i++)
      for (let j = Math.floor((p.z - reach) / WORLD_SIZE); j <= Math.floor((p.z + reach) / WORLD_SIZE); j++) {
        const key = i + ',' + j;
        if (!available.has(key)) continue;
        const d = distance(p.x, p.z, i, j);
        const ahead = distance(p.x + dx, p.z + dz, i, j);
        if (Math.min(d, ahead) <= WINDOW.load) keys.set(key, Math.min(d, ahead + 120));
      }
    if (!jump && current) {
      for (const key of current.world.cells.keys()) {
        const [i, j] = key.split(',').map(Number);
        if (distance(p.x, p.z, i, j) <= WINDOW.drop && !keys.has(key)) keys.set(key, Infinity);
      }
    }
    if (exam) for (const key of exam.exam) if (!keys.has(key)) keys.set(key, Infinity);
    return keys;
  }

  function start(p, jump, retry = false) {
    next?.abort.abort();
    const keys = choose(p, jump);
    if (!jump) for (const key of retainCells(current, pins?.() || [])) if (!keys.has(key)) keys.set(key, Infinity);
    const cells = new Map();
    const queue = [];
    for (const [key] of [...keys].sort((a, b) => a[1] - b[1])) {
      const known = current?.world.cells.get(key);
      if (known) cells.set(key, known);
      else queue.push(key);
    }
    if (!keys.size) throw new Error('Start outside world');
    anchor = { x: p.x, z: p.z, h: p.h };
    const plan = {
      keys,
      cells,
      queue,
      jump,
      retry,
      shared: { previous: current, edges: new Map(), nodes: new Map() },
      abort: new AbortController(),
      reading: 0,
      waiting: [],
      job: null,
      publish: null,
      error: null,
    };
    if (current && !queue.length && cells.size === current.world.cells.size) plan.publish = () => current;
    next = plan;
    request(plan);
  }

  function request(plan) {
    while (plan.queue.length && plan.reading < WINDOW.parallel) {
      const key = plan.queue.shift();
      plan.reading++;
      const signal = plan.abort.signal;
      Promise.resolve()
        .then(() => read(key, signal, plan.retry))
        .then((text) => {
          if (!signal.aborted)
            plan.waiting.push({ key, job: decodeCell(key, text, plan.shared, false, world.revision) });
        })
        .catch((err) => {
          plan.error = err;
        })
        .finally(() => {
          plan.reading--;
          if (!signal.aborted && !plan.error) request(plan);
        });
    }
  }

  function work(more) {
    const plan = next;
    if (!plan || plan.publish || plan.error) return;
    try {
      while (plan.waiting.length) {
        const { key, job } = plan.waiting[0];
        const part = runSlice(job, more);
        if (!part.done) return;
        plan.cells.set(key, part.value);
        plan.waiting.shift();
        if (!more()) return;
      }
      if (plan.cells.size !== plan.keys.size) return;
      plan.job ??= prepareView(world, current, new Map([...plan.cells].sort(([a], [b]) => (a < b ? -1 : 1))));
      const part = runSlice(plan.job, more);
      if (part.done) plan.publish = part.value;
    } catch (err) {
      plan.error = err;
    }
  }

  function ready(p) {
    if (!next) start(p, false);
    if (!next.jump && moved(p, anchor) < WINDOW.step) return true;
    if (!next.publish) return false;
    if (!next.jump) {
      const missing = [...retainCells(current, pins?.() || [])].filter((k) => !next.keys.has(k));
      if (missing.length) {
        for (const k of missing) {
          next.keys.set(k, Infinity);
          next.cells.set(k, current.world.cells.get(k));
        }
        next.job = next.publish = null;
        return false;
      }
    }
    const last = current;
    current = next.publish();
    const jump = next.jump;
    next = null;
    if (jump || current !== last) change?.(current, { jump, exam, seed });
    return true;
  }

  return {
    get centre() {
      return world.centre;
    },
    jump(p = world.centre, test = null, driveSeed = test?.number ?? world.seed) {
      if (
        test &&
        (test.version !== WORLD_VERSION ||
          test.revision !== world.revision ||
          !test.route?.length ||
          !test.exam?.length ||
          !test.exam.every((key) => available.has(key)) ||
          test.start?.edge !== test.role?.start ||
          test.number !== testNumber(world, test.id, driveSeed))
      )
        throw new Error('Unsupported world test');
      seed = driveSeed;
      exam = test;
      start(p, true);
    },
    work,
    ready,
    retry() {
      if (next?.error) start(anchor, next.jump, true);
    },
    get error() {
      return next?.error;
    },
    get view() {
      return current;
    },
    get pending() {
      return !!next && !next.publish;
    },
  };
}
