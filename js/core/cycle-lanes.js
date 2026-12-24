export const readAdvisory = ([, start, end, sides]) => ({ start: start / 10000, end: end / 10000, sides });

export const isAdvisory = (e, idx, s) =>
  !!e.advisory?.some((part) => part.sides & (1 << idx) && s >= part.start * e.len && s <= part.end * e.len);
