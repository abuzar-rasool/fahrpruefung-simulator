export const STONES = ['cobbles', 'paving'];

export const stonesOf = (e) => (STONES.includes(e.surface) ? e.surface : null);
export const stonesAt = (n) =>
  STONES.find((name) => 2 * n.arms.filter(({ e }) => e.surface === name).length > n.arms.length) ?? null;
