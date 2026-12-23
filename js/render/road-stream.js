import { STREAM_TILE } from './stream-mesh.js';

const JUMP = 64;
const LOOK_AGAIN = 24;
const HURRY = 4;

export function rectDistance(i, j, x, z) {
  const x0 = i * STREAM_TILE;
  const z0 = j * STREAM_TILE;
  const dx = Math.max(x0 - x, 0, x - x0 - STREAM_TILE);
  const dz = Math.max(z0 - z, 0, z - z0 - STREAM_TILE);
  return Math.hypot(dx, dz);
}

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const spot = ({ x, z }) => ({ x, z });

export function roadStream({ tiles, range, place, drop, clock = () => performance.now() }) {
  const built = new Set();
  let queue = [];
  let job = null;
  let eye = null;
  let looked = null;
  let resting = true;

  function distance(key, p) {
    const [i, j] = key.split(',').map(Number);
    return rectDistance(i, j, p.x, p.z);
  }

  function look(p, toward = p) {
    looked = spot(p);
    for (const key of built)
      if (distance(key, p) > range.roadsDrop) {
        built.delete(key);
        drop(key);
      }
    queue = [];
    const reach = Math.ceil(range.roads / STREAM_TILE);
    const ci = Math.floor(p.x / STREAM_TILE);
    const cj = Math.floor(p.z / STREAM_TILE);
    for (let i = ci - reach; i <= ci + reach; i++)
      for (let j = cj - reach; j <= cj + reach; j++) {
        const key = i + ',' + j;
        const d = rectDistance(i, j, p.x, p.z);
        if (d > range.roads || built.has(key) || job?.key === key || !tiles.has(key)) continue;
        queue.push({ key, d, rank: Math.min(d, rectDistance(i, j, toward.x, toward.z) + 40) });
      }
    queue.sort((a, b) => a.rank - b.rank);
  }

  function work() {
    job ??= { key: queue[0].key, steps: tiles.build(queue.shift().key) };
    resting = false;
    const { done, value } = job.steps.next();
    if (!done) return;
    built.add(job.key);
    place(job.key, value);
    job = null;
  }

  function buildAround(p) {
    job = null;
    look(p);
    const later = queue.filter((q) => q.d >= range.statics + JUMP);
    queue = queue.filter((q) => q.d < range.statics + JUMP);
    while (job || queue.length) work();
    queue = later;
  }

  return {
    built,
    idle: () => !job && !queue.length,
    arrive(p) {
      const jumped = !eye || apart(eye, p) > JUMP;
      eye = spot(p);
      if (jumped) buildAround(p);
      return jumped;
    },
    step(p, toward, budgetMs, busy = false) {
      if (apart(looked, p) > LOOK_AGAIN) look(p, toward);
      if (!job && !queue.length) {
        if (!resting) tiles.forget();
        resting = true;
        return;
      }
      const late = queue.some((q) => q.d < range.statics) || (job && distance(job.key, p) < range.statics);
      if (busy && !late) return;
      const end = clock() + budgetMs * (late ? HURRY : 1);
      do work();
      while ((job || queue.length) && clock() < end);
    },
  };
}
