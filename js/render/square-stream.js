import { distanceTo, squaresAround } from './squares.js';

const JUMP = 64;
const LOOK_AGAIN = 24;
const HURRY = 4;

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const spot = ({ x, z }) => ({ x, z });

export function squareStream({ builders, range, place, drop, clock = () => performance.now() }) {
  const built = new Set();
  let queue = [];
  let job = null;
  let eye = null;
  let looked = null;
  let resting = true;

  const has = (key) => builders.some((builder) => builder.has(key));

  function* build(key) {
    const made = [];
    for (const builder of builders) if (builder.has(key)) made.push(...(yield* builder.build(key)));
    return made;
  }

  function remove(key) {
    built.delete(key);
    for (const builder of builders) builder.drop?.(key);
    drop(key);
  }

  function look(p, toward = p) {
    looked = spot(p);
    for (const key of built) if (distanceTo(key, p) > range.roadsDrop) remove(key);
    queue = squaresAround(p, range.roads)
      .filter(({ key }) => !built.has(key) && job?.key !== key && has(key))
      .map(({ key, d }) => ({ key, d, rank: Math.min(d, distanceTo(key, toward) + 40) }))
      .sort((a, b) => a.rank - b.rank);
  }

  function work() {
    if (!job) {
      const { key } = queue.shift();
      job = { key, steps: build(key) };
    }
    resting = false;
    const { done, value } = job.steps.next();
    if (!done) return;
    built.add(job.key);
    place(job.key, value);
    job = null;
  }

  function buildAround(p) {
    job?.steps.return();
    job = null;
    look(p);
    const later = queue.filter((q) => q.d >= range.statics + JUMP);
    queue = queue.filter((q) => q.d < range.statics + JUMP);
    while (job || queue.length) work();
    queue = later;
  }

  function rest() {
    if (!resting) for (const builder of builders) builder.forget?.();
    resting = true;
  }

  return {
    built,
    has,
    idle: () => !job && !queue.length,
    arrive(p) {
      const jumped = !eye || apart(eye, p) > JUMP;
      eye = spot(p);
      if (jumped) buildAround(p);
      return jumped;
    },
    step(p, toward, budgetMs, busy = false) {
      if (apart(looked, p) > LOOK_AGAIN) look(p, toward);
      if (!job && !queue.length) return rest();
      const late = queue.some((q) => q.d < range.statics) || (job && distanceTo(job.key, p) < range.statics);
      if (busy && !late) return;
      const end = clock() + budgetMs * (late ? HURRY : 1);
      do work();
      while ((job || queue.length) && clock() < end);
    },
  };
}
