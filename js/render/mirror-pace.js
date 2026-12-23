const LONGEST_PAUSE = 250;
const SMOOTHING = 0.1;
const FLUID = 38;
const RELAXED = 4;
const TURNS = { 1: [0, 0, 0], 2: [0, 1, 1], [RELAXED]: [1, 3, 3] };

export function mirrorPace() {
  const drawn = [0, 1, 2].map(() => ({ at: -Infinity, picture: -Infinity }));
  let picture = 0;
  let now = -Infinity;
  let gap = 1000 / 60;
  return {
    next(time) {
      const step = time - now;
      if (!(step >= 0 && step <= LONGEST_PAUSE)) for (const d of drawn) d.at = d.picture = -Infinity;
      else if (step) gap += (step - gap) * SMOOTHING;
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
