import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { ACTIONS, INPUT, keyWorks } from '../input/controls.js';
import { INTRO, INTRO_STEPS, closeIntro } from '../sim/intro-run.js';
import { SCENE } from '../sim/junction-scene.js';
import { roamFromStart } from '../sim/roam.js';
import { discoverSpots } from '../sim/spots.js';
import { runInit, runStep } from '../sim/topic-run.js';
import { uiSfx } from '../audio/uisfx.js';
import { introAction, introCard } from './intro-text.js';
import { junctionLesson } from './junction-practice.js';
import { keyLabel } from './settings.js';

export const LESSON_RUN = {
  lesson: null,
  place: null,
  runId: 0,
  timer: null,
  dist0: 0,
  moved: false,
  task: 0,
  sawInd: false,
  sawLook: false,
  done: false,
};

const INTRO_CONDITIONS = { time: 'tag', weather: 'klar' };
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

const withoutIdleKeys = (text) => text.replace(/ \(\{(\w+)\}\)/g, (m, act) => (keyWorks(act) ? m : ''));

export const withKeys = (text) =>
  withoutIdleKeys(String(text || '')).replace(/\{(\w+)\}/g, (m, act) => actKeys(act) || m);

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
  const own = spots.find((s) => s.id === lesson.spot);
  if (lesson.onboarding && !own) return roamFromStart(map, start);
  const pick =
    own ||
    spots.find((s) => s.id === lesson.fallbackSpot) ||
    spots.find((s) => s.id === 'straight') ||
    spots.find((s) => s.id === 'zone30') ||
    spots[0];
  if (!pick) return null;
  const parked = lesson.id === 'pull-out';
  return {
    ...pick,
    ...(lesson.onboarding && { intro: true, hold: true, typical: INTRO_CONDITIONS }),
    parked,
    introDe: lesson.goalDe,
    introEn: lesson.goalEn,
    icon: lesson.icon,
  };
}

const asDriven = (lesson) =>
  lesson?.onboarding && INTRO.now?.steps < INTRO_STEPS ? { ...lesson, ...lesson.withoutTurn } : lesson || null;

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
  SIM.lesson = asDriven(lesson);
  LESSON_RUN.lesson = SIM.lesson;
  LESSON_RUN.place = lesson?.place ? runInit(lesson.place) : null;
  LESSON_RUN.dist0 = exDist;
  LESSON_RUN.moved = false;
  LESSON_RUN.task = 0;
  LESSON_RUN.sawInd = false;
  LESSON_RUN.sawLook = false;
  LESSON_RUN.done = false;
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
  closeIntro();
}

export function lessonById(id) {
  return LESSON_BY_ID[id] || junctionLesson(id);
}

const PULL_STEPS = 3;
const GOALS = {
  'pull-out': ['Sicher anfahren', 'Pull out safely'],
  zone30: ['Ruhig Tempo 30 fahren', 'Hold a calm 30 km/h'],
  rvl: ['Rechts vor links beachten', 'Give way to the right'],
  lights: ['Ampel beachten', 'Obey the traffic lights'],
  'city-flow': ['Ruhig durch die Stadt fahren', 'Drive calmly through town'],
};
const DONE = ['Geschafft', 'Done'];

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
  if (l.onboarding) return INTRO.now && introCard(INTRO.now);
  if (l.task && !run.done) return placeCard(l, dist);
  const [de, en] = run.done ? DONE : GOALS[l.id] || [l.shortDe, l.shortEn];
  if (l.needInd && !(run.sawInd && run.sawLook && run.moved))
    return { de, en, ...stepText(run.sawInd && run.sawLook ? PULL_STEPS : run.sawInd ? 2 : 1, PULL_STEPS) };
  return { de, en, ...metresLeft(l, dist) };
}

export function lessonAction(run = LESSON_RUN) {
  return run.lesson?.onboarding && INTRO.now ? introAction(INTRO.now) : null;
}

function introTick() {
  const I = INTRO.now;
  if (!I) return false;
  if (I.k > LESSON_RUN.task && !I.done) uiSfx('toggle');
  LESSON_RUN.task = I.k;
  return I.done;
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

export function lessonTick(P, EX, onComplete) {
  const l = LESSON_RUN.lesson;
  if (!l || LESSON_RUN.done || SIM.state !== 'drive') return;
  const dist = Math.max(0, (EX.dist || 0) - LESSON_RUN.dist0);
  if ((P.throttle > 0.08 || !P.hand) && P.v > 0.6) LESSON_RUN.moved = true;
  if (P.ind < 0) LESSON_RUN.sawInd = true;

  let ready;
  if (LESSON_RUN.place) ready = runStep(LESSON_RUN.place, P);
  else if (l.onboarding) ready = introTick();
  else if (l.junction) ready = !!SCENE.now?.result;
  else ready = dist >= l.minDist && (!l.needInd || LESSON_RUN.sawInd) && (!l.needLook || LESSON_RUN.sawLook);
  if (ready) {
    LESSON_RUN.done = true;
    uiSfx('reveal');
    if (onComplete) completeSoon(l, LESSON_RUN.runId, onComplete);
  }
}
