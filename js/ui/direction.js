import { instructionArrow, shortInstruction } from './instrshort.js';

const KEPT_NOTES = 6;
const NOTE_S = 10;
const REPEAT_S = 6;
const URGENT_S = 4;
const START_M = 4;
const TASKS = ['park', 'gb', 'turn'];
const LANE = {
  left: ['Links einordnen', 'Get in the left lane'],
  right: ['Rechts einordnen', 'Get in the right lane'],
  late: ['In dieser Spur bleiben', 'Stay in this lane'],
};

const BACK = { stop: 0.3, go: 1, near: 14 };
const AWAY_YAW = 0.5;

export function makeNote({ de, en, icon = '', said = null, t = 0, dist = 0, repeated = false, short = null }) {
  return { de, en, icon, said, t, dist, repeated, short: short || shortInstruction(de, en, icon) };
}

export const addNote = (notes, note) => [...notes, note].slice(-KEPT_NOTES);

export function noteActive(note, s) {
  const age = s.t - note.t;
  const { k, urgent } = note.short;
  if (note.repeated && age < REPEAT_S) return true;
  if (note.said?.lane) return s.plan.includes(note.said.until) && (!!s.lane || age < URGENT_S);
  if (note.said?.until) return s.plan.includes(note.said.until);
  if (urgent) return age < URGENT_S;
  if (k === 'pull') return s.dist - note.dist < START_M;
  if (k === 'exit' && s.zone) return true;
  if (TASKS.includes(k) && s.task) return true;
  return age < NOTE_S;
}

function currentNote(notes, s) {
  for (let i = notes.length - 1; i >= 0; i--) if (noteActive(notes[i], s)) return notes[i];
  return null;
}

export function roundDistance(metres) {
  if (metres == null || !(metres >= 3)) return null;
  const step = metres >= 200 ? 50 : metres >= 50 ? 10 : 5;
  return Math.max(5, Math.round(metres / step) * step);
}

function noteDistance(note, s) {
  const { k } = note.short;
  if (k === 'exit' && s.zone) return s.exitIn;
  if (k === 'park' && s.task) return s.parkIn;
  const until = note.said?.until;
  if (!until || s.junctionIn == null) return null;
  const { at = until, preview } = note.said;
  if (at === s.plan[0]) return s.junctionIn;
  return preview && at === s.plan[preview.k || 1] ? s.junctionIn + preview.distance : null;
}

const laneCard = (arrow, words) => ({
  arrow,
  n: 0,
  icon: '',
  urgent: false,
  wide: false,
  metres: null,
  de: words[0],
  en: words[1],
  subDe: '',
  subEn: '',
});

const inLaneNow = (q, s) => (q.later && !s.lane ? { ...q, ...q.later, subDe: '', subEn: '', practice: null } : q);

function noteCard(note, s) {
  const q = inLaneNow(note.short, s);
  const line = s.practice && q.practice ? q.practice : q;
  const arrow = instructionArrow(q, note.icon);
  const card = {
    arrow,
    n: q.n,
    icon: arrow ? '' : TASKS.includes(q.k) || q.k === 'pull' ? 'dir-' + (q.k === 'gb' ? 'brake' : q.k) : '',
    urgent: q.urgent || q.k === 'gb',
    wide: q.kind === 'info' || q.kind === 'full',
    de: line.de,
    en: line.en,
    subDe: line.subDe,
    subEn: line.subEn,
  };
  if (!card.arrow && !card.icon) card.icon = q.kind === 'info' ? 'info' : 'examiner';
  if (!s.practice && !card.subDe) [card.subDe, card.subEn] = ['Prüfer', 'Examiner'];
  return card;
}

export function cardNow(notes, s) {
  const lane = s.practice ? s.lane : null;
  if (lane?.late) return laneCard('straight', LANE.late);
  const side = lane && (lane.side < 0 ? 'left' : 'right');
  const note = currentNote(notes, s);
  if (note) {
    const card = noteCard(note, s);
    if (side && note.said?.until && !note.said.lane) [card.subDe, card.subEn] = LANE[side];
    const metres = s.practice && !note.said?.lane ? roundDistance(noteDistance(note, s)) : null;
    return { ...card, metres, say: note, start: note.short.k === 'pull' };
  }
  if (side) return laneCard(side === 'left' ? 'laneL' : 'laneR', LANE[side]);
  return s.lesson ? { arrow: null, n: 0, icon: 'info', urgent: false, wide: false, metres: null, ...s.lesson } : null;
}

export function cardBack(back, s) {
  const stopped = !s.fresh && s.v < (back ? BACK.go : BACK.stop);
  const near = s.junction || (s.junctionIn != null && s.junctionIn < BACK.near);
  return stopped || near;
}

export const cardAway = (back, yaw) => back && Math.abs(yaw) > AWAY_YAW;
