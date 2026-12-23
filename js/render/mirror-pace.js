const LONGEST_PAUSE = 250;
const SMOOTHING = 0.1;
const EVEN = { least: 1, most: 2, ms: 38 };
const RELAXED = { least: 3, most: 4, ms: 115 };
const TURNS = { 1: [0, 0, 0], 2: [0, 1, 1], 3: [0, 1, 2], 4: [0, 1, 3] };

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
      const { least, most, ms } = relaxed ? RELAXED : EVEN;
      const { at, picture: last } = drawn[mirror];
      if (picture - last >= least && now - at + gap > ms) return true;
      const every = Math.max(least, Math.min(most, Math.floor(ms / gap)));
      return (frame - TURNS[every][mirror]) % every === 0;
    },
    drew(mirror) {
      drawn[mirror].at = now;
      drawn[mirror].picture = picture;
    },
  };
}
