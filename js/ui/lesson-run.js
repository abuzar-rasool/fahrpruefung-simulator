import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { ACTIONS, INPUT } from '../input/controls.js';
import { SCENE } from '../sim/junction-scene.js';
import { discoverSpots } from '../sim/spots.js';
import { runInit, runStep } from '../sim/topic-run.js';
import { uiSfx } from '../audio/uisfx.js';
import { junctionLesson } from './junction-practice.js';
import { keyLabel } from './settings.js';

export const LESSON_RUN = {
  lesson: null,
  place: null,
  runId: 0,
  timer: null,
  phase: 'start',
  dist0: 0,
  moved: false,
  steerL: false,
  steerR: false,
  steerT: 0,
  indL: false,
  indR: false,
  brakeEntered: false,
  stopHold: 0,
  stopped: false,
  sawInd: false,
  sawLook: false,
  done: false,
};

let bound = false;

function actKeyList(act) {
  const seen = new Set();
  const out = [];
  for (const code of INPUT.map[act] || ACTIONS.find((a) => a.id === act)?.keys || []) {
    if (/^(Pad|Touch):/.test(code)) continue;
    const lbl = keyLabel(code);
    if (lbl && !seen.has(lbl)) {
      seen.add(lbl);
      out.push(lbl);
    }
  }
  return out.slice(0, 2);
}

const actKeys = (act) => actKeyList(act).join(' / ');

export const withKeys = (text) => String(text || '').replace(/\{(\w+)\}/g, (m, act) => actKeys(act) || m);

export function lessonSpotFor(lesson, map = MAP, start = START) {
  if (lesson.again)
    return {
      ...lesson.spot,
      de: `${lesson.de}: ${lesson.aboutDe}`,
      en: `${lesson.en}: ${lesson.aboutEn}`,
      introDe: lesson.goalDe,
      introEn: lesson.goalEn,
      icon: lesson.icon,
      task: lesson.task,
    };
  if (lesson.junction) {
    const { goalDe, goalEn, icon, spot } = lesson;
    return { ...spot, de: goalDe, en: goalEn, introDe: goalDe, introEn: goalEn, icon };
  }
  const spots = discoverSpots(map, start);
  if (!spots.length) return null;
  const pick =
    spots.find((s) => s.id === lesson.spot) ||
    spots.find((s) => s.id === lesson.fallbackSpot) ||
    spots.find((s) => s.id === 'straight') ||
    spots.find((s) => s.id === 'zone30') ||
    spots[0];
  if (!pick) return null;
  const parked = lesson.id === 'pull-out';
  return {
    ...pick,
    parked,
    hold: lesson.id === 'first-drive',
    introDe: lesson.goalDe,
    introEn: lesson.goalEn,
    icon: lesson.icon,
  };
}

export function lessonStart(lesson, exDist = 0) {
  if (!bound && typeof window !== 'undefined') {
    bound = true;
    window.addEventListener('fahrsim:look', (ev) => {
      const detail = ev instanceof CustomEvent ? ev.detail : null;
      if (!LESSON_RUN.lesson || !detail || detail.src === 'auto') return;
      if (detail.kind === 'shoulder' || detail.kind === 'mirror') LESSON_RUN.sawLook = true;
    });
  }
  if (LESSON_RUN.timer) {
    clearTimeout(LESSON_RUN.timer);
    LESSON_RUN.timer = null;
  }
  LESSON_RUN.runId += 1;
  LESSON_RUN.lesson = lesson || null;
  LESSON_RUN.place = lesson?.place ? runInit(lesson.place) : null;
  LESSON_RUN.phase = 'start';
  LESSON_RUN.dist0 = exDist;
  LESSON_RUN.moved = false;
  LESSON_RUN.steerL = false;
  LESSON_RUN.steerR = false;
  LESSON_RUN.steerT = 0;
  LESSON_RUN.indL = false;
  LESSON_RUN.indR = false;
  LESSON_RUN.brakeEntered = false;
  LESSON_RUN.stopHold = 0;
  LESSON_RUN.stopped = false;
  LESSON_RUN.sawInd = false;
  LESSON_RUN.sawLook = false;
  LESSON_RUN.done = false;
  SIM.lesson = lesson || null;
}

export function lessonClear() {
  if (LESSON_RUN.timer) {
    clearTimeout(LESSON_RUN.timer);
    LESSON_RUN.timer = null;
  }
  LESSON_RUN.runId += 1;
  LESSON_RUN.lesson = null;
  LESSON_RUN.place = null;
  LESSON_RUN.done = false;
  SIM.lesson = null;
}

export function lessonById(id) {
  return LESSON_BY_ID[id] || junctionLesson(id);
}

const STEPS = ['start', 'steer', 'ind', 'look', 'brake'];
const PULL_STEPS = 3;
const GOALS = {
  'pull-out': ['Sicher anfahren', 'Pull out safely'],
  zone30: ['Ruhig Tempo 30 fahren', 'Hold a calm 30 km/h'],
  rvl: ['Rechts vor links beachten', 'Give way to the right'],
  lights: ['Ampel beachten', 'Obey the traffic lights'],
  'city-flow': ['Ruhig durch die Stadt fahren', 'Drive calmly through town'],
};
const PHASE_GOALS = {
  start: ['Langsam losfahren', 'Move off slowly'],
  steer: ['Lenkung ausprobieren', 'Try the steering'],
  ind: ['Blinker ausprobieren', 'Try the indicators'],
  look: ['Schulterblick üben', 'Practise the shoulder check'],
  brake: ['Bis zum Stillstand bremsen', 'Brake to a full stop'],
  drive: ['Geradeaus fahren', 'Drive straight on'],
  done: ['Geschafft', 'Done'],
};

const action = (id, keys, icon, de, en) => ({ id: 'lesson-' + id, keys, icon, de, en, lesson: true });
const ACTIONS_FOR = {
  start: action('gas', ['gas'], 'speed', 'Gas geben', 'Press the gas'),
  left: action('left', ['left'], 'dir-left', 'Links lenken', 'Steer left'),
  right: action('right', ['right'], 'dir-right', 'Rechts lenken', 'Steer right'),
  indL: action('indL', ['indL'], 'ind-l', 'Links blinken', 'Signal left'),
  indR: action('indR', ['indR'], 'ind-r', 'Rechts blinken', 'Signal right'),
  look: action('look', ['shL'], 'shoulder-l', 'Schulterblick links', 'Look left'),
  brake: action('brake', ['brake'], 'stop', 'Sanft bremsen', 'Brake gently'),
};

const stepText = (n, of) => ({ subDe: 'Schritt ' + n + ' von ' + of, subEn: 'Step ' + n + ' of ' + of });

function metresLeft(l, dist) {
  const left = Math.ceil(Math.max(0, l.minDist - dist) / 10) * 10;
  if (!left) return { subDe: '', subEn: '' };
  const km = (left / 1000).toFixed(1);
  const [de, en] = left < 1000 ? [left + ' m', left + ' m'] : [km.replace('.', ',') + ' km', km + ' km'];
  return { subDe: 'Noch ' + de, subEn: en + ' to go' };
}

function placeCard({ de, en, task, ...l }, dist) {
  const { subDe, subEn } = metresLeft(l, dist);
  const line = (count, left) => [count, left].filter(Boolean).join(' · ');
  return { de: task.taskDe, en: task.taskEn, subDe: line(de, subDe), subEn: line(en, subEn) };
}

export function lessonCard(run = LESSON_RUN, dist = 0) {
  const l = run.lesson;
  if (!l) return null;
  if (l.junction) return { de: l.shortDe, en: l.shortEn, subDe: l.goalDe, subEn: l.goalEn };
  const phase = run.done ? 'done' : run.phase;
  if (l.onboarding || l.needStop) {
    const [de, en] = PHASE_GOALS[phase];
    const at = STEPS.indexOf(phase);
    return { de, en, ...(l.onboarding ? stepText(at < 0 ? STEPS.length : at + 1, STEPS.length) : metresLeft(l, dist)) };
  }
  if (l.task && !run.done) return placeCard(l, dist);
  const [de, en] = run.done ? PHASE_GOALS.done : GOALS[l.id] || [l.shortDe, l.shortEn];
  if (l.needInd && !(run.sawInd && run.sawLook && run.moved))
    return { de, en, ...stepText(run.sawInd && run.sawLook ? PULL_STEPS : run.sawInd ? 2 : 1, PULL_STEPS) };
  return { de, en, ...metresLeft(l, dist) };
}

export function lessonAction(run = LESSON_RUN) {
  const l = run.lesson;
  if (!l || run.done || !(l.onboarding || l.needStop)) return null;
  if (run.phase === 'steer') return run.steerL ? ACTIONS_FOR.right : ACTIONS_FOR.left;
  if (run.phase === 'ind') return run.indL ? ACTIONS_FOR.indR : ACTIONS_FOR.indL;
  return ACTIONS_FOR[run.phase] || null;
}

const COMPLETE_MS = 900;
function completeSoon(lesson, runId, onComplete) {
  LESSON_RUN.timer = setTimeout(() => {
    LESSON_RUN.timer = null;
    if (LESSON_RUN.runId !== runId || LESSON_RUN.lesson !== lesson) return;
    if (SIM.state === 'drive') onComplete(lesson);
    else completeSoon(lesson, runId, onComplete);
  }, COMPLETE_MS);
}

export function lessonTick(P, EX, dt, onComplete) {
  const l = LESSON_RUN.lesson;
  if (!l || LESSON_RUN.done || SIM.state !== 'drive') return;
  const stepDt = dt || 1 / 60;
  const dist = Math.max(0, (EX.dist || 0) - LESSON_RUN.dist0);
  if ((P.throttle > 0.08 || !P.hand) && P.v > 0.6) LESSON_RUN.moved = true;
  if (P.ind < 0) {
    LESSON_RUN.sawInd = true;
    LESSON_RUN.indL = true;
  }
  if (P.ind > 0) LESSON_RUN.indR = true;
  if (P.v < 0.25) LESSON_RUN.stopHold += stepDt;
  else LESSON_RUN.stopHold = 0;

  let ready;
  const prevPhase = LESSON_RUN.phase;
  if (LESSON_RUN.place) ready = runStep(LESSON_RUN.place, P);
  else if (l.onboarding) {
    const wheel = P.wheel || 0;
    if (LESSON_RUN.phase === 'start' && P.v > 1.2) LESSON_RUN.phase = 'steer';
    if (LESSON_RUN.phase === 'steer') {
      if (wheel < -0.15) LESSON_RUN.steerL = true;
      if (wheel > 0.15) LESSON_RUN.steerR = true;
      if (Math.abs(wheel) > 0.12 && P.v > 0.8) LESSON_RUN.steerT += stepDt;
      if ((LESSON_RUN.steerL && LESSON_RUN.steerR) || LESSON_RUN.steerT >= 1.2) LESSON_RUN.phase = 'ind';
    }
    if (LESSON_RUN.phase === 'ind' && LESSON_RUN.indL && LESSON_RUN.indR) LESSON_RUN.phase = 'look';
    if (LESSON_RUN.phase === 'look' && LESSON_RUN.sawLook) {
      LESSON_RUN.phase = 'brake';
      LESSON_RUN.brakeEntered = true;
    }
    if (LESSON_RUN.phase === 'brake' && P.v < 0.28 && (P.brakeIn > 0.05 || LESSON_RUN.stopHold >= 0.45)) {
      LESSON_RUN.stopped = true;
      LESSON_RUN.phase = 'done';
    }
    if (LESSON_RUN.phase !== prevPhase && LESSON_RUN.phase !== 'done') uiSfx('toggle');
    ready = LESSON_RUN.stopped;
  } else if (l.junction) {
    ready = !!SCENE.now?.result;
  } else if (l.needStop) {
    const brakeAt = l.brakeAt || l.minDist;
    if (LESSON_RUN.phase === 'start' && LESSON_RUN.moved) LESSON_RUN.phase = 'drive';
    if (LESSON_RUN.phase === 'drive' && dist >= brakeAt) {
      LESSON_RUN.phase = 'brake';
      LESSON_RUN.brakeEntered = true;
    }
    if (LESSON_RUN.phase === 'brake' && P.v < 0.28 && (P.brakeIn > 0.05 || LESSON_RUN.stopHold >= 0.45)) {
      LESSON_RUN.stopped = true;
      LESSON_RUN.phase = 'done';
    }
    ready = LESSON_RUN.stopped;
  } else {
    ready = dist >= l.minDist && (!l.needInd || LESSON_RUN.sawInd) && (!l.needLook || LESSON_RUN.sawLook);
  }
  if (ready) {
    LESSON_RUN.done = true;
    uiSfx('reveal');
    if (onComplete) completeSoon(l, LESSON_RUN.runId, onComplete);
  }
}
