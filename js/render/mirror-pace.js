import { busOn } from '../core/events.js';

const LONGEST_PAUSE = 250;
const LONGEST_COUNTED = 100;
const FLUID = 38;
const SLOWER = 0.1;
const FASTER = 0.3;
const RELAXED = 4;
const TURNS = { 1: [0, 0, 0], 2: [0, 1, 1], [RELAXED]: [1, 3, 3] };

const middle = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));

export function mirrorPace() {
  const drawn = [0, 1, 2].map(() => ({ at: -Infinity, picture: -Infinity }));
  const usual = 1000 / 60;
  const steps = [usual, usual, usual];
  let picture = 0;
  let now = -Infinity;
  let gap = usual;
  const forget = () => {
    for (const d of drawn) d.at = d.picture = -Infinity;
  };
  busOn('carPlaced', forget);
  return {
    next(time) {
      const step = time - now;
      if (!(step >= 0 && step <= LONGEST_PAUSE)) forget();
      if (step > 0 && step <= LONGEST_COUNTED) {
        steps[picture % 3] = Math.min(step, FLUID);
        const likely = middle(steps[0], steps[1], steps[2]);
        gap += (likely - gap) * (likely < gap ? FASTER : SLOWER);
      }
      now = time;
      picture++;
    },
    due(mirror, frame, relaxed) {
      const { at, picture: last } = drawn[mirror];
      if (relaxed ? picture - last >= RELAXED : now - at + gap > FLUID) return true;
      const every = relaxed ? RELAXED : gap * 2 > FLUID ? 1 : 2;
      return (frame - TURNS[every][mirror]) % every === 0;
    },
    missing: (mirror) => drawn[mirror].at === -Infinity,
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
      if (shown && (!mirror.inView || pace.missing(i) || due(mirror, i))) {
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
