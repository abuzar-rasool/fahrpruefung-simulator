import { driveDice } from '../core/map.js';

const KINDS = ['child', 'door', 'braking', 'hurry'];
const EXAM = { share: 1 / 3, most: 1, from: [240, 900], next: 150, pause: 0 };
const FREE = { share: 1, most: Infinity, from: [120, 300], next: 60, pause: 600 };

export const SURPRISE = { order: [], left: 0, from: 0, next: 0, pause: 0, cameT: -Infinity };

export function surpriseInit(mode) {
  const { share, most, from, next, pause } = mode === 'free' ? FREE : EXAM;
  const dice = driveDice(41, mode);
  Object.assign(SURPRISE, {
    order: KINDS.map((kind) => ({ kind, at: dice() }))
      .sort((a, b) => a.at - b.at)
      .map(({ kind }) => kind),
    left: dice() < share ? most : 0,
    from: from[0] + dice() * (from[1] - from[0]),
    next,
    pause,
    cameT: -Infinity,
  });
}

export function surpriseDue(kind, t) {
  const turn = SURPRISE.order.indexOf(kind);
  return SURPRISE.left > 0 && turn >= 0 && t >= SURPRISE.from + turn * SURPRISE.next;
}

export function surpriseCame(kind, t) {
  SURPRISE.left--;
  SURPRISE.cameT = t;
  SURPRISE.from = t + SURPRISE.pause;
  SURPRISE.order = [...SURPRISE.order.filter((k) => k !== kind), kind];
}
