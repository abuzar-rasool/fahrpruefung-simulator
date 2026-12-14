import { leftish } from '../core/map.js';

function permits(e, dir, lane, c) {
  if (e.tl?.[dir]) return Number(leftish(c)) === lane;
  const count = e.lanes?.[dir]?.length || 1;
  const spec = e.turns?.[dir];
  if (spec?.length === count && spec[lane]) {
    const letter = leftish(c) ? 'L' : c.turn === 'right' ? 'R' : 'S';
    if (spec.some((letters) => letters.includes(letter))) return spec[lane].includes(letter);
  }
  return leftish(c) ? lane === count - 1 : c.turn !== 'right' || lane === 0;
}

function crossingEnd(e, dir, k, start, metres) {
  const slots = e.carSlots?.[dir];
  const a = slots?.[k] ?? k;
  const b = slots?.[k + 1] ?? k + 1;
  const spans = e.markings || [];
  for (let i = 0; i < spans.length; i++) {
    const s = spans[dir ? spans.length - 1 - i : i];
    const marks = s.dividers?.[dir];
    if (s.lines === 'no' || !marks || marks.length !== e.nl[dir] - 1) continue;
    const divider = marks.slice(a, b);
    if (!divider.includes('|') && !(slots && divider.includes('B'))) continue;
    const near = dir ? e.trimA : e.len - e.trimB;
    const from = dir ? s.end * e.len - near : near - s.start * e.len;
    const to = dir ? s.start * e.len - near : near - s.end * e.len;
    if (start - metres >= from) break;
    start = Math.min(start, to);
  }
  return start - metres;
}

export function laneWindow(P, c) {
  const { e, dir, apDist, v } = P;
  const tl = e.tl?.[dir];
  const count = tl ? 2 : e.lanes?.[dir]?.length || 1;
  if (count < 2) return null;
  const lane = tl ? Number(!!P.inTL) : P.ln || 0;
  if (permits(e, dir, lane, c)) return null;
  const fits = (q) => permits(e, dir, lane, q);
  if (tl) {
    const solid = Math.min(20, tl.len);
    const allowance = Math.max(3, Math.min((tl.len + 2 - solid) / 2, v * 1.5));
    return { fits, late: apDist < solid + allowance };
  }
  for (let target = 0; target < count; target++) {
    if (!permits(e, dir, target, c)) continue;
    const step = Math.sign(target - lane);
    let remaining = apDist;
    for (let i = lane; i !== target; i += step) {
      const signalling = i === lane && P.ind === -step;
      remaining = crossingEnd(e, dir, Math.min(i, i + step), remaining, Math.max(6, v * (signalling ? 1 : 2)));
    }
    if (remaining >= 3) return { fits, late: false };
  }
  return { fits, late: true };
}
