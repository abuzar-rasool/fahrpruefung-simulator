import { clamp, ms } from '../core/util.js';
import {
  CHANGE,
  bends,
  laneAfter,
  laneChange,
  laneCount,
  permits,
  pullAwaySeconds,
  unhurriedSeconds,
} from '../core/lane-choice.js';
import { onRing, ringPart } from '../core/roundabouts.js';

export const CALL = {
  after: 7.5,
  fast: ms(50),
  perFast: 0.1,
  floor: 40,
  autobahn: 260,
  settle: 1,
  urgent: 5,
  longest: 60,
};
export const LANE_CALL = { near: 15, help: 4.5, easy: 6.5, withTurn: 5, afterTurn: 2, together: 130, fair: 5 };
const PACE = { top: 0.93, gain: 1.5, smooth: 0.7, jump: 1, least: 0.6 };

export function paceStep(pace, v, dt) {
  const change = v - (pace?.v ?? v);
  if (Math.abs(change) > PACE.jump) return { v, gain: 0 };
  const gain = pace?.gain || 0;
  return { v, gain: gain + (change / dt - gain) * Math.min(1, dt / PACE.smooth) };
}

export function metresIn(seconds, { v, gain }, limit) {
  const speedUp = clamp(gain, 0, PACE.gain);
  const top = Math.max(v, ms(limit) * PACE.top);
  const rise = speedUp > 0 ? Math.min(seconds, (top - v) / speedUp) : 0;
  return v * seconds + speedUp * rise * (seconds - rise / 2);
}

export function secondsTo(metres, pace, limit) {
  let soon = 0;
  let late = CALL.longest;
  if (metresIn(late, pace, limit) < metres) return Infinity;
  while (late - soon > 0.05) {
    const middle = (soon + late) / 2;
    if (metresIn(middle, pace, limit) < metres) soon = middle;
    else late = middle;
  }
  return late;
}

const SPEECH = { de: { start: -0.3, letter: 0.056 }, en: { start: 0.5, letter: 0.062 } };
export const spokenSeconds = (words) =>
  Math.max(SPEECH.de.start + SPEECH.de.letter * words[0].length, SPEECH.en.start + SPEECH.en.letter * words[1].length);

export const usualMetres = (edge, seconds) => ms(edge.limit) * PACE.top * seconds;

export function callDistance(edge, dir, step, words, pace = { v: usualMetres(edge, 1), gain: 0 }) {
  const seconds = spokenSeconds(words) + CALL.after + Math.max(0, pace.v - CALL.fast) * CALL.perFast;
  const pocket = edge.tl?.[dir];
  return Math.max(
    step.out === 'r1' ? CALL.autobahn : CALL.floor,
    metresIn(seconds, pace, edge.limit) + (pocket ? pocket.len + pocket.taper : 0),
  );
}

export const urgentAfterJunction = (metres, limit, words) =>
  pullAwaySeconds(metres, limit) < CALL.settle + spokenSeconds(words) + CALL.urgent;

const SHORTEST = CHANGE.least + CHANGE.finish;
export function laneNeed(car, way) {
  let { lane } = car;
  let turn = -1;
  let wide = way[0] ? way[0].metres - way[0].c.in.core.len : 0;
  const passed = [];
  for (let k = 0; k < way.length; k++) {
    const { c, metres } = way[k];
    const { in: e, inIdx: dir, node } = c;
    const free = node.type === 'pass' || node.type === 'roundabout' || onRing(e) || e.tl?.[dir];
    if (laneCount(e, dir) < 2) wide = metres + c.poly.len;
    const wanted = free ? null : laneChange(e, dir, lane, c, Math.max(car.v, ms(Math.min(e.limit, 50)) * PACE.least));
    const change = wanted && (turn >= 0 || metres - wide > SHORTEST * wanted.changes) ? wanted : null;
    if (change) {
      const shifted = (from, q) => clamp(from - change.side * change.changes, 0, laneCount(q.in, q.inIdx) - 1);
      if (passed.some(({ q, from }) => !permits(q.in, q.inIdx, shifted(from, q), q))) return null;
      const since = turn < 0 ? 0 : way[turn].metres + way[turn].c.poly.len;
      return { ...change, k, c, metres, turn, runUp: metres - since, room: metres - since - change.line };
    }
    if (bends(c) || node.type === 'roundabout') {
      if (turn >= 0 || ringPart(c) === 'enter' || node.type === 'roundabout') return null;
      turn = k;
      passed.length = 0;
    } else if (!free) passed.push({ q: c, from: lane });
    lane = laneAfter(c, lane);
  }
  return null;
}

export const hurriedAfterTurn = (need) =>
  pullAwaySeconds(need.room, need.c.in.limit) < unhurriedSeconds(need.changes) + LANE_CALL.afterTurn;

const SIDE = { '-1': ['links', 'left'], 1: ['rechts', 'right'] };
const ARROW = { '-1': '⇖', 1: '⇗' };

function laneWords({ side, outer }, soon = '') {
  const [de, en] = SIDE[side];
  const gleich = soon ? 'gleich ' : '';
  if (outer) return ['ordnen Sie sich ' + gleich + de + ' ein', 'move into the ' + en + ' lane' + soon];
  return ['wechseln Sie ' + gleich + 'einen Fahrstreifen nach ' + de, 'move one lane to the ' + en + soon];
}

export function laneSentence(need, straight) {
  const [de, en] = laneWords(need);
  return [
    'Bitte ' + de + (straight ? ', wir fahren geradeaus weiter.' : '.'),
    'Please ' + en + (straight ? '; we are going straight on.' : '.'),
    ARROW[need.side],
  ];
}

const TURN = /^Bitte biegen Sie (.+)$/;
export function laneAfterTurn(need, direction, straight) {
  const [de, en] = laneWords(need, ' straight away');
  const turn = direction?.[0].match(TURN);
  const [thenDe, thenEn] = turn
    ? [' und biegen ' + turn[1], '; ' + direction[1][0].toLowerCase() + direction[1].slice(1)]
    : straight
      ? [' und fahren geradeaus weiter.', ' and go straight on.']
      : ['.', '.'];
  return ['Danach ' + de + thenDe, 'Then ' + en + thenEn, ARROW[need.side]];
}
