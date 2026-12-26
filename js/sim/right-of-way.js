import { TR } from './traffic.js';

const HARD = { ahead: 4, atLine: 5, tram: 1.3 };
const MOVES = 1;
const LASTS = { ahead: 0, atLine: 0.1 };
const REMEMBERED = 2;
const NEVER = -99;

const isTram = (W) => !!W.mods;

function hardFor(W) {
  if (isTram(W)) return HARD.tram;
  return W.waitsForLearner && !W.cutOff ? HARD.atLine : HARD.ahead;
}

export function brakesHardFor(W, P) {
  if (W.brakesFor !== P || W.siren || W.pull || W.tookPrio) return false;
  return W.v > MOVES && W.acc < -hardFor(W);
}

export function noteForced(P, isExcused, nodeOf = null) {
  for (const W of TR.veh) {
    if (P.v < 1) Object.assign(W, { forced: null, hardFrom: null });
    const brakes = brakesHardFor(W, P) && !isExcused(W);
    if (brakes) W.hardFrom ??= TR.time;
    else if (W.brakesFor !== P) W.hardFrom = null;
    const hard = W.hardFrom != null && TR.time - W.hardFrom >= (W.waitsForLearner ? LASTS.atLine : LASTS.ahead);
    if (hard && (brakes || !hadToBrake(W))) {
      const node = nodeOf ? nodeOf(W) : P.jx ? P.jx.node : P.apNode;
      const same = hadToBrake(W) && W.forced.node === node;
      W.forced = { t: TR.time, atLine: W.waitsForLearner, inside: !!P.jx || (same && W.forced.inside), node };
    } else if (hadToBrake(W) && W.brakesFor === P) W.forced.t = TR.time;
  }
}

export const hadToBrake = (W) => TR.time - (W.forced?.t ?? NEVER) < REMEMBERED;

const WHO = {
  car: ['Ein Auto', 'a car'],
  bus: ['Ein Bus', 'a bus'],
  bike: ['Ein Radfahrer', 'a cyclist'],
};
const FROM = {
  right: ['von rechts', 'from the right'],
  left: ['von links', 'from the left'],
  oncoming: ['aus dem Gegenverkehr', 'coming towards you'],
  same: ['in deiner Richtung', 'going your way'],
  ring: ['im Kreisverkehr', 'in the roundabout'],
};

function sideOf(its, own) {
  if (own.node.type === 'roundabout') return 'ring';
  const [a, b] = [own, its].map((c) => c.poly.at(0));
  const along = a.dx * b.dx + a.dz * b.dz;
  if (Math.abs(along) > 0.7) return along > 0 ? 'same' : 'oncoming';
  return a.dx * b.dz - a.dz * b.dx > 0 ? 'left' : 'right';
}

export function whoAndWhere(W, its, own) {
  const from = FROM[sideOf(its, own)];
  const street = its.in.street ? ` (${its.in.street})` : '';
  return WHO[W.type].map((who, k) => `${who} ${from[k]}${street}`);
}
