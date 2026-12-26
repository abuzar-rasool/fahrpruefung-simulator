import { distanceTo, squaresAround } from './squares.js';
import { addAll } from '../core/util.js';

const JUMP = 64;
const LOOK_AGAIN = 24;
const HURRY = 4;
const NEAR = 100;
const LANDING_MS = 60;

const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const spot = ({ x, z }) => ({ x, z });

export function squareStream({ builders, range, place, drop, clock = () => performance.now() }) {
  const built = new Set();
  let queue = [];
  let job = null;
  let eye = null;
  let looked = null;
  let resting = true;
  let landing = false;
  let grown = false;

  const has = (key) => builders.some((builder) => builder.has(key));

  function* build(key) {
    const made = [];
    for (const builder of builders) if (builder.has(key)) addAll(made, yield* builder.build(key));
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

  function holeNear(p, toward) {
    look(p, toward);
    return waiting(p, NEAR);
  }

  const waiting = (p, reach) => (job && distanceTo(job.key, p) < reach) || queue.some((q) => q.d < reach);

  function leaveJob() {
    job?.steps.return();
    job = null;
  }

  function buildAround(p) {
    look(p);
    const later = queue.filter((q) => q.d >= range.statics + JUMP);
    queue = queue.filter((q) => q.d < range.statics + JUMP);
    while (job || queue.length) work();
    queue = later;
  }

  function land(p, toward) {
    const end = clock() + LANDING_MS;
    look(p, toward);
    queue.sort((a, b) => Number(b.d < NEAR) - Number(a.d < NEAR));
    while (waiting(p, NEAR) || (waiting(p, range.statics) && clock() < end)) work();
    landing = waiting(p, range.statics);
  }

  function rest() {
    if (!resting) for (const builder of builders) builder.forget?.();
    resting = true;
  }

  return {
    built,
    has,
    idle: () => !job && !queue.length,
    mapGrew: () => (grown = true),
    arrive(p, toward = p) {
      const first = !eye;
      const jumped = first || apart(eye, p) > JUMP;
      eye = spot(p);
      const hole = grown && !jumped && holeNear(p, toward);
      grown = false;
      if (!jumped && !hole) return false;
      leaveJob();
      if (first) buildAround(p);
      else land(p, toward);
      return true;
    },
    step(p, toward, budgetMs, busy = false) {
      if (apart(looked, p) > LOOK_AGAIN) look(p, toward);
      if (!job && !queue.length) {
        rest();
        return false;
      }
      const late = waiting(p, range.statics);
      if (busy && !late) return false;
      const landed = landing;
      const end = clock() + (landing ? LANDING_MS : budgetMs * (late ? HURRY : 1));
      do work();
      while ((job || queue.length) && clock() < end && (!landing || waiting(p, range.statics)));
      landing &&= waiting(p, range.statics);
      return landed;
    },
  };
}
