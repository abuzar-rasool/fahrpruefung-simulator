import { MAP, START } from '../core/map.js';
import { SIM } from '../core/state.js';
import { LESSON_BY_ID } from '../data/lessons.js';
import { ACTIONS, INPUT } from '../input/controls.js';
import { discoverSpots } from '../sim/spots.js';
import { uiSfx } from '../audio/uisfx.js';
import { $, bi } from './dom.js';
import { keyLabel } from './settings.js';

export const LESSON_RUN = {
  lesson: null,
  runId: 0,
  timer: null,
  phase: 'start',
  dist0: 0,
  moved: false,
  brakeEntered: false,
  stopHold: 0,
  stopped: false,
  sawInd: false,
  sawLook: false,
  done: false,
  pct: 0,
};

let bound = false;

function actKeys(act) {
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
  return out.slice(0, 2).join(' / ');
}

export const withKeys = (text) => String(text || '').replace(/\{(\w+)\}/g, (m, act) => actKeys(act) || m);

export function lessonSpotFor(lesson, map = MAP, start = START) {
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
  LESSON_RUN.phase = 'start';
  LESSON_RUN.dist0 = exDist;
  LESSON_RUN.moved = false;
  LESSON_RUN.brakeEntered = false;
  LESSON_RUN.stopHold = 0;
  LESSON_RUN.stopped = false;
  LESSON_RUN.sawInd = false;
  LESSON_RUN.sawLook = false;
  LESSON_RUN.done = false;
  LESSON_RUN.pct = 0;
  SIM.lesson = lesson || null;
  renderLessonBar();
}

export function lessonClear() {
  if (LESSON_RUN.timer) {
    clearTimeout(LESSON_RUN.timer);
    LESSON_RUN.timer = null;
  }
  LESSON_RUN.runId += 1;
  LESSON_RUN.lesson = null;
  LESSON_RUN.done = false;
  LESSON_RUN.pct = 0;
  SIM.lesson = null;
  const bar = typeof document !== 'undefined' ? $('lessonBar') : null;
  if (bar) bar.hidden = true;
}

export function lessonById(id) {
  return LESSON_BY_ID[id] || null;
}

function goalLine(l) {
  const gas = actKeys('gas') || '↑ / W';
  const brake = actKeys('brake') || '↓ / S';
  const indL = actKeys('indL') || 'Q';
  const shL = actKeys('shL') || 'Z';
  if (l.needStop) {
    if (LESSON_RUN.phase === 'start') return ['Sanft Gas geben (' + gas + ')', 'Press gas gently (' + gas + ')'];
    if (LESSON_RUN.phase === 'drive') {
      if (LESSON_RUN.stopHold > 0.3)
        return ['Noch ein kleines Stück fahren (' + gas + ')', 'Drive a little further (' + gas + ')'];
      return ['Kurz geradeaus fahren', 'Drive straight for a moment'];
    }
    if (LESSON_RUN.phase === 'brake')
      return ['Jetzt sanft bis zum Stillstand bremsen (' + brake + ')', 'Now brake smoothly to a stop (' + brake + ')'];
    return ['Geschafft!', 'Well done!'];
  }
  if (l.needInd && !LESSON_RUN.sawInd) return ['Erst links blinken (' + indL + ')', 'First signal left (' + indL + ')'];
  if (l.needLook && !LESSON_RUN.sawLook)
    return ['Schulterblick links (' + shL + ')', 'Left shoulder check (' + shL + ')'];
  return [l.goalDe, l.goalEn];
}

function renderLessonBar() {
  const bar = typeof document !== 'undefined' ? $('lessonBar') : null;
  if (!bar) return;
  const l = LESSON_RUN.lesson;
  if (!l || SIM.state !== 'drive') {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const line = goalLine(l);
  const title = $('lessonBarTitle');
  const goal = $('lessonBarGoal');
  const fill = $('lessonBarFill');
  if (title) title.innerHTML = bi(l.shortDe, l.shortEn);
  if (goal) goal.innerHTML = bi(line[0], line[1]);
  if (fill) fill.style.transform = 'scaleX(' + Math.max(0.05, Math.min(1, LESSON_RUN.pct)).toFixed(3) + ')';
}

export function lessonTick(P, EX, dt, onComplete) {
  const l = LESSON_RUN.lesson;
  if (!l || LESSON_RUN.done || SIM.state !== 'drive') return;
  const dist = Math.max(0, (EX.dist || 0) - LESSON_RUN.dist0);
  if ((P.throttle > 0.08 || !P.hand) && P.v > 0.6) LESSON_RUN.moved = true;
  if (P.ind < 0) LESSON_RUN.sawInd = true;
  if (P.v < 0.25) LESSON_RUN.stopHold += dt || 1 / 60;
  else LESSON_RUN.stopHold = 0;

  let pct = Math.min(1, dist / Math.max(1, l.minDist));
  let ready;
  if (l.needStop) {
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
    pct = LESSON_RUN.stopped ? 1 : LESSON_RUN.brakeEntered ? 0.85 : Math.min(0.8, (dist / Math.max(1, brakeAt)) * 0.8);
    ready = LESSON_RUN.stopped;
  } else {
    if (l.needInd || l.needLook) {
      const checks = (LESSON_RUN.sawInd ? 0.2 : 0) + (LESSON_RUN.sawLook ? 0.2 : 0);
      pct = Math.min(1, checks + Math.min(1, dist / Math.max(1, l.minDist)) * 0.6);
    }
    ready = dist >= l.minDist && (!l.needInd || LESSON_RUN.sawInd) && (!l.needLook || LESSON_RUN.sawLook);
  }
  LESSON_RUN.pct = pct;
  renderLessonBar();
  if (ready) {
    LESSON_RUN.done = true;
    LESSON_RUN.pct = 1;
    renderLessonBar();
    uiSfx('reveal');
    const id = LESSON_RUN.runId;
    if (onComplete) {
      LESSON_RUN.timer = setTimeout(() => {
        LESSON_RUN.timer = null;
        if (SIM.state !== 'drive' || LESSON_RUN.runId !== id || LESSON_RUN.lesson !== l) return;
        onComplete(l);
      }, 900);
    }
  }
}
