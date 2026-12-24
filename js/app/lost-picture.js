import { busOn } from '../core/events.js';
import { loadProgress, recordDrive, saveProgress } from '../core/learning.js';
import { MAP } from '../core/map.js';
import { SIM } from '../core/state.js';
import { jumpToSpot } from '../sim/drive.js';
import { EX } from '../sim/examiner.js';
import { P } from '../sim/player.js';
import { RUN } from '../sim/situation-plan.js';
import { INPUT } from '../input/controls.js';
import { speakStop } from '../audio/sound.js';
import { openDialog } from '../ui/dialog.js';
import { $, bi } from '../ui/dom.js';
import { lessonById } from '../ui/lesson-run.js';
import { MODES } from '../ui/modes.js';

const ON_THE_ROAD = ['drive', 'pause', 'tip', 'accident', 'crash', 'look'];
const TOWN_KEYS = ['seed', 'town', 'city', 'cityOnly', 'styleChoice'];
const BEFORE_JUNCTION_M = 5;
const RESUME_KEY = 'fahrsimResume';
const AFTER = {
  lesson: ['Nach dem Neuladen beginnt die Übung von vorn.', 'After reloading, the exercise starts again.'],
  exam: [
    'Nach dem Neuladen fährst du an derselben Stelle weiter, aber als Übung. Diese Probeprüfung zählt nicht.',
    'After reloading, you go on from the same place, but as practice. This mock test does not count.',
  ],
  free: ['Nach dem Neuladen fährst du an derselben Stelle weiter.', 'After reloading, you go on from the same place.'],
};

const picture = { lost: false, point: null };

export function stepsLeft(plan, route) {
  const same = (a, b) => a.node === b.node && a.out === b.out;
  let left = 0;
  while (left < plan.length && left < route.length && same(plan.at(-1 - left), route.at(-1 - left))) left++;
  return left;
}

export function placeOnRoad(car = P) {
  const { jx } = car;
  const e = jx ? jx.inEdge : car.e || car.lastEdge;
  if (!e) return null;
  const towardsEnd = jx ? e.nb === jx.node : !car.dir;
  const dir = e.oneway || towardsEnd ? 0 : 1;
  const lane = e.lane[dir] || e.lane[0];
  const mouth = lane.len - ((dir ? e.trimA : e.trimB) || 0) - BEFORE_JUNCTION_M;
  const s = jx ? mouth : Math.min(lane.project(car.x, car.z).s, mouth);
  return { edgeId: e.id, dir, s, hold: true };
}

export function resumePoint() {
  const town = Object.fromEntries(TOWN_KEYS.map((key) => [key, MAP[key]]));
  return {
    town,
    cond: { ...SIM.cond },
    mode: SIM.mode,
    lesson: lessonById(SIM.lesson?.id)?.id || '',
    place: placeOnRoad(),
    left: stepsLeft(EX.plan, MAP.route),
  };
}

function savedPoint() {
  try {
    const point = JSON.parse(sessionStorage.getItem(RESUME_KEY) || 'null');
    return point && point.mode in MODES && point.town?.seed > 0 && /^[a-z0-9-]+$/.test(point.town.town) ? point : null;
  } catch (e) {
    return null;
  }
}

export function resumeTown() {
  picture.point = savedPoint();
  if (picture.point) for (const key of TOWN_KEYS) MAP[key] = picture.point.town[key];
}

export function resumeDrive(startDrive) {
  const { point } = picture;
  if (!point) return false;
  sessionStorage.removeItem(RESUME_KEY);
  Object.assign(SIM.cond, point.cond);
  const lesson = lessonById(point.lesson);
  if (lesson) {
    startDrive(lesson.mode || 'free', true, lesson);
    return true;
  }
  startDrive(point.mode === 'exam' ? 'train' : point.mode, true);
  if (jumpToSpot(point.place) && EX.mode === 'exam')
    EX.plan = MAP.route.slice(-Math.max(1, point.left)).map((step) => ({ ...step }));
  return true;
}

function reload(point) {
  if (point) {
    saveProgress(recordDrive(loadProgress(), EX.dist, RUN.done));
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify(point));
    } catch (e) {}
  }
  location.reload();
}

function show() {
  const driving = ON_THE_ROAD.includes(SIM.state);
  if (!picture.lost || SIM.state === 'lost' || SIM.state === 'report' || (driving && EX.phase === 'done')) return;
  const point = driving && SIM.mode !== 'demo' ? resumePoint() : null;
  const after = point && AFTER[point.lesson ? 'lesson' : point.mode === 'exam' ? 'exam' : 'free'];
  SIM.state = 'lost';
  INPUT.held.clear();
  speakStop();
  $('lostAfter').hidden = !after;
  $('lostAfter').innerHTML = after ? bi(after[0], after[1]) : '';
  $('bLost').onclick = () => reload(point);
  openDialog($('lost'), $('lostT'));
}

export function bindLostPicture() {
  busOn('webglLost', () => {
    picture.lost = true;
    show();
  });
  busOn('menu', show);
  busOn('driveStart', show);
}
