import { wrapPi } from '../core/util.js';

const LONGEST_PAUSE = 250;
const LONGEST_COUNTED = 100;
const SMOOTHING = 0.1;
const FLUID = 38;
const RELAXED = 4;
const TURNS = { 1: [0, 0, 0], 2: [0, 1, 1], [RELAXED]: [1, 3, 3] };
const JUMP = { metres: 3, turn: 0.8 };

const middle = (three) => three.toSorted((a, b) => a - b)[1];

function jumped(from, car, ms) {
  const reach = JUMP.metres + (2 * Math.max(Math.abs(from.v), Math.abs(car.v)) * ms) / 1000;
  return Math.hypot(car.x - from.x, car.z - from.z) > reach || Math.abs(wrapPi(car.h - from.h)) > JUMP.turn;
}

export function mirrorPace() {
  const drawn = [0, 1, 2].map(() => ({ at: -Infinity, picture: -Infinity }));
  const usual = 1000 / 60;
  const steps = [usual, usual, usual];
  let picture = 0;
  let now = -Infinity;
  let gap = usual;
  let place = null;
  return {
    next(time, car = null) {
      const step = time - now;
      const kept = step >= 0 && step <= LONGEST_PAUSE;
      if (!kept || (car && place && jumped(place, car, step))) for (const d of drawn) d.at = d.picture = -Infinity;
      if (step > 0 && step <= LONGEST_COUNTED) {
        steps[picture % 3] = step;
        gap += (middle(steps) - gap) * SMOOTHING;
      }
      if (car) place = { x: car.x, z: car.z, h: car.h, v: car.v };
      now = time;
      picture++;
    },
    due(mirror, frame, relaxed) {
      const { at, picture: last } = drawn[mirror];
      if (relaxed ? picture - last >= RELAXED : now - at + gap > FLUID) return true;
      const every = relaxed ? RELAXED : gap * 2 > FLUID ? 1 : 2;
      return (frame - TURNS[every][mirror]) % every === 0;
    },
    drew(mirror) {
      drawn[mirror].at = now;
      drawn[mirror].picture = picture;
    },
  };
}

export function mirrorRound(mirrors, { renderer, glow, pace, visible, due, draw }) {
  glow(true);
  try {
    for (const [i, mirror] of mirrors.entries()) {
      const shown = visible(mirror, i);
      if (shown && (!mirror.inView || due(mirror, i))) {
        renderer.setRenderTarget(mirror.rt);
        draw(mirror);
        pace.drew(i);
      }
      mirror.inView = shown;
    }
  } finally {
    glow(false);
    renderer.setRenderTarget(null);
  }
}
