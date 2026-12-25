import { wrapPi } from './util.js';

export const BEND = { car: 2.4, careful: 1.8 };
const AROUND = 5;
const LEAST_TURN = 0.025;
const BRAKE = 1.5;
const EARLY = 6;
const SPEED_UP = 1.2;
const STEP = 4;

const bendsByLine = new WeakMap();
const profilesByLine = new WeakMap();

function findBends({ p, cum, len }) {
  const marks = [];
  const heading = (i) => Math.atan2(p[i + 1].z - p[i].z, p[i + 1].x - p[i].x);
  for (let i = 1; i < p.length - 1; i++) {
    const turn = wrapPi(heading(i) - heading(i - 1));
    if (turn) marks.push({ at: cum[i] - AROUND, turn }, { at: cum[i] + AROUND, turn: -turn });
  }
  marks.sort((a, b) => a.at - b.at);
  const bends = [];
  let sum = 0;
  for (const [k, mark] of marks.entries()) {
    sum += mark.turn;
    const from = Math.max(0, mark.at);
    const to = Math.min(len, marks[k + 1]?.at ?? len);
    const turn = Math.abs(sum);
    if (to > from && turn >= LEAST_TURN) bends.push({ from, to, turn });
  }
  return bends;
}

export function bendsOf(line) {
  let bends = bendsByLine.get(line);
  if (!bends) bendsByLine.set(line, (bends = findBends(line)));
  return bends;
}

const squareIn = ({ turn }, cross) => (cross * 2 * AROUND) / turn;

export function paceBeforeBends(line, s, cross, before = 0) {
  let square = Infinity;
  for (const bend of bendsOf(line)) {
    if (bend.to <= s) continue;
    const room = 2 * BRAKE * Math.max(0, Math.max(0, bend.from - s) + before - EARLY);
    if (room >= square) break;
    square = Math.min(square, squareIn(bend, cross) + room);
  }
  return Math.sqrt(square);
}

function drive(line, top, cross) {
  const slow = bendsOf(line).filter((bend) => squareIn(bend, cross) < top * top);
  if (!slow.length) return null;
  const count = Math.ceil(line.len / STEP);
  const step = line.len / count;
  const squares = new Float64Array(count + 1).fill(top * top);
  for (const bend of slow)
    for (let i = Math.floor(bend.from / step); i <= Math.min(count, Math.ceil(bend.to / step)); i++)
      squares[i] = Math.min(squares[i], squareIn(bend, cross));
  for (let i = count - 1; i >= 0; i--) squares[i] = Math.min(squares[i], squares[i + 1] + 2 * BRAKE * step);
  for (let i = 1; i <= count; i++) squares[i] = Math.min(squares[i], squares[i - 1] + 2 * SPEED_UP * step);
  const seconds = new Float64Array(count + 1);
  for (let i = 1; i <= count; i++)
    seconds[i] = seconds[i - 1] + (2 * step) / (Math.sqrt(squares[i - 1]) + Math.sqrt(squares[i]));
  return { step, squares, seconds };
}

function profileOf(line, top, cross) {
  let known = profilesByLine.get(line);
  if (!known) profilesByLine.set(line, (known = []));
  let profile = known.find((q) => q.top === top && q.cross === cross);
  if (!profile) known.push((profile = { top, cross, drive: drive(line, top, cross) }));
  return profile.drive;
}

function between(list, at) {
  const i = Math.min(list.length - 2, Math.max(0, Math.floor(at)));
  return list[i] + (list[i + 1] - list[i]) * (at - i);
}

export function secondsOver(line, top, cross, from = 0, to = line.len) {
  const profile = profileOf(line, top, cross);
  if (!profile) return (to - from) / top;
  return between(profile.seconds, to / profile.step) - between(profile.seconds, from / profile.step);
}

export function paceAt(line, s, top, cross) {
  const profile = profileOf(line, top, cross);
  return profile ? Math.sqrt(between(profile.squares, s / profile.step)) : top;
}
