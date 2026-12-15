export function applyPaintLayout(e, defaultWidth) {
  if (!e.markings || e.pairLink || e.dual || e.narrow || e.bus) return;
  for (const idx of e.oneway ? [0] : [0, 1]) {
    const marked = e.markings.filter((s) => s.arrows[idx]?.includes('B'));
    if (!marked.length) continue;
    const mask = marked[0].arrows[idx].map((k) => k === 'B');
    if (
      mask.length > 5 ||
      marked.some((s) => s.arrows[idx].length !== mask.length || s.arrows[idx].some((k, i) => (k === 'B') !== mask[i]))
    )
      continue;
    const fraction = marked.reduce((sum, s) => sum + s.end - s.start, 0);
    const slots = mask.flatMap((b, i) => (b ? [] : [i]));
    const count = e.nl?.[idx] || 1;
    if (!slots.length || fraction < 0.6) continue;
    if (count !== mask.length) {
      if (!e.oneway || (count >= 3 && !mask[0]) || count !== slots.length || fraction < 0.8) continue;
      e.nl = [mask.length, 1];
      e.lw = defaultWidth;
    }
    e.carSlots ??= [];
    e.carSlots[idx] = slots;
    const turns = e.turns?.[idx];
    if (turns?.length === mask.length) e.turns[idx] = slots.map((k) => turns[k]);
    if (!turns) {
      const approach = idx ? marked[0] : marked.at(-1);
      const car = slots.map((k) => approach.arrows[idx][k]);
      if ((idx ? approach.start < 0.1 : approach.end > 0.9) && car.every((k) => k !== '-')) {
        e.turns ??= [null, null];
        e.turns[idx] = car.map((k) => k.replace(/l/g, 'L').replace(/r/g, 'R'));
      }
    }
  }
}
